// Anime photo models in the VRM format (VRoid Studio exports, the pixiv sample), loaded with @pixiv/three-vrm (MIT).
// Like the realistic avatars, the hidden procedural Character does the posing; its bone directions are
// retargeted onto the VRM's normalized humanoid rig every frame. VRM expressions give blinks and smiles,
// the VRM look-at turns the eyes toward the camera, and spring bones move hair and skirts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Character } from './character.js';
import { PROXY_LAYER } from './realmodel.js';
import { measureBody, PoseSolver, skinLabel, limbAlign } from './posesolve.js';
import { captureRest } from './outfits.js';

const VRM_URL = 'https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.5.1/lib/three-vrm.module.min.js';
let libP = null;
const lib = () => { if (!libP) { libP = import(VRM_URL); libP.catch(() => { libP = null; }); } return libP; };

export const ANIME_MODELS = [
  { id: 'vrm-hina', anime: true, name: 'Hina', file: 'models/vrm/pixiv_vrm1_sample.vrm', gender: 'f', height: 1.55, desc: 'Anime · mẫu VRM chính thức của pixiv', swatch: ['#f6dccb', '#3b2a2a', '#f1f1f4', '#2d3146'] },
];

// ---------------------------------------------------------------- loading
const bufCache = {};
function fetchPacked(url) {
  return (bufCache[url] ||= (async () => {
    const res = await fetch(url + '.json'); if (!res.ok) throw new Error('không tải được ' + url);
    const { b64 } = await res.json();
    const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  })());
}
export async function parseVRM(buffer) {
  const { VRMLoaderPlugin, VRMUtils } = await lib();
  const loader = new GLTFLoader();
  loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await new Promise((ok, fail) => loader.parse(buffer.slice(0), '', ok, fail));
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('File này không phải mẫu VRM hợp lệ.');
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // VRM 0.x models face −Z; turn them to face +Z like VRM 1.0
  return vrm;
}
export function vrmMetaText(vrm) {
  const m = vrm.meta || {};
  const name = m.name || m.title || 'Mẫu VRM';
  const who = (m.authors || [m.author]).filter(Boolean).join(', ');
  return { name, who, licence: m.licenseUrl || m.licenseName || m.otherLicenseUrl || '' };
}

// ---------------------------------------------------------------- character
const LIMBS = [['leftUpperArm', 'upperArmL', 'foreArmL', 'leftLowerArm'], ['leftLowerArm', 'foreArmL', 'handL', 'leftHand'],
  ['rightUpperArm', 'upperArmR', 'foreArmR', 'rightLowerArm'], ['rightLowerArm', 'foreArmR', 'handR', 'rightHand'],
  ['leftUpperLeg', 'thighL', 'shinL', 'leftLowerLeg'], ['leftLowerLeg', 'shinL', 'footL', 'leftFoot'],
  ['rightUpperLeg', 'thighR', 'shinR', 'rightLowerLeg'], ['rightLowerLeg', 'shinR', 'footR', 'rightFoot']];
const TORSO = [['hips', 'hips'], ['spine', 'spine'], ['chest', 'chest'], ['upperChest', 'chest'], ['neck', 'neck'], ['head', 'head']];
// VRM humanoid bones for the solver's canonical body parts
const VRM_PART = { hips: 'hips', spine: 'spine', chest: 'chest', upperChest: 'chest', neck: 'neck', head: 'head', jaw: 'head', leftEye: 'head', rightEye: 'head' };
const SOLVER_BONES = { hips: 'hips', spine: 'spine', chest: 'chest', neck: 'neck', head: 'head', shoulderL: 'leftShoulder', shoulderR: 'rightShoulder' };
for (const [s, S] of [['left', 'L'], ['right', 'R']]) {
  Object.assign(VRM_PART, { [s + 'Shoulder']: 'shoulder' + S, [s + 'UpperArm']: 'upperArm' + S, [s + 'LowerArm']: 'foreArm' + S, [s + 'Hand']: 'hand' + S, [s + 'UpperLeg']: 'thigh' + S, [s + 'LowerLeg']: 'shin' + S, [s + 'Foot']: 'foot' + S, [s + 'Toes']: 'foot' + S });
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) for (const k of ['Metacarpal', 'Proximal', 'Intermediate', 'Distal']) VRM_PART[s + f + k] = 'hand' + S;
  Object.assign(SOLVER_BONES, { ['upperArm' + S]: s + 'UpperArm', ['foreArm' + S]: s + 'LowerArm', ['hand' + S]: s + 'Hand', ['thigh' + S]: s + 'UpperLeg', ['shin' + S]: s + 'LowerLeg', ['foot' + S]: s + 'Foot' });
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4();

export class VRMCharacter {
  constructor(def, vrm) {
    this.def = def; this.vrm = vrm;
    this.root = new THREE.Group(); this.root.name = 'model';
    vrm.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(vrm.scene);
    const H = box.max.y - box.min.y;
    this.params = { name: def.name, gender: def.gender, height: H, build: 1, anime: true, id: def.id, skin: def.swatch[0], hair: { style: 'vrm', color: def.swatch[1] }, top: { type: 'vrm', color: def.swatch[2] }, bottom: { type: 'vrm', color: def.swatch[3] } };
    this.driver = new Character({ ...this.params, skin: '#d8b090', hair: { style: 'short', color: '#111' }, top: { type: 'tshirt', color: '#888' }, bottom: { type: 'pants', color: '#555' }, shoes: '#333', eyes: '#222', lips: '#a55' });
    this.driver.root.traverse(o => { if (o.isMesh) { o.layers.set(PROXY_LAYER); o.castShadow = false; } });
    this.root.add(this.driver.root);
    this.root.add(vrm.scene);
    vrm.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; o.raycast = () => {}; } });
    this.nb = (n) => vrm.humanoid.getNormalizedBoneNode(n);
    this.rb = (n) => vrm.humanoid.getRawBoneNode(n);
    this.root.updateMatrixWorld(true);
    const inv = this.root.matrixWorld.clone().invert();
    const pos = (n) => { const b = this.nb(n); return b ? b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv) : null; };
    this.rest = { hipY: this.driver.rest.hipY, footH: this.driver.rest.footH, q: {}, dir: {} };
    for (const [n] of [...TORSO, ...LIMBS]) { const b = this.nb(n); if (!b) continue; const q = new THREE.Quaternion(); _m.multiplyMatrices(inv, b.matrixWorld).decompose(_v, q, _v2); this.rest.q[n] = q; }
    for (const [n, , , child] of LIMBS) { const a = pos(n), c = pos(child); if (a && c) this.rest.dir[n] = c.sub(a).normalize(); }
    this.hipsRest = pos('hips');
    this.avatarHipY = this.hipsRest ? this.hipsRest.y : this.driver.rest.hipY;
    const head = pos('head');
    this.topOffset = box.max.y - (head ? head.y : H * 0.9);
    // the raw head bone's axes are arbitrary: remember which of its local directions is the face's forward
    const hb = this.rb('head');
    this.headFwd = hb ? new THREE.Vector3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(hb.getWorldQuaternion(new THREE.Quaternion()).invert()) : new THREE.Vector3(0, 0, 1);
    this.driverRestQ = {};
    this.driver.root.updateMatrixWorld(true);
    for (const n of ['hips', 'spine', 'chest', 'neck', 'head']) { const q = new THREE.Quaternion(); _m.multiplyMatrices(inv, this.driver.j[n].matrixWorld).decompose(_v, q, _v2); this.driverRestQ[n] = q; }
    // limbs carry the driver's whole rotation (twist included) from a rest alignment with the driver
    this.driverLimbQ = {}; this.limbQ0 = {};
    for (const [bn, from, to] of LIMBS) {
      if (!this.rest.dir[bn]) continue;
      const a = this.driver.j[from].getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), c = this.driver.j[to].getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const q = new THREE.Quaternion(); _m.multiplyMatrices(inv, this.driver.j[from].matrixWorld).decompose(_v, q, _v2);
      this.driverLimbQ[from] = q;
      this.limbQ0[bn] = limbAlign(this.rest.dir[bn], c.sub(a), this.rest.q[bn]);
    }
    // the avatar's own body measurements for floor, seat and hand contacts
    const rawPart = new Map();
    for (const [name, b] of Object.entries(vrm.humanoid.humanBones)) if (b?.node && VRM_PART[name]) rawPart.set(b.node, VRM_PART[name]);
    const bones = {}; for (const [k, n] of Object.entries(SOLVER_BONES)) { const b = this.nb(n); if (b) bones[k] = b; }
    const meshes = []; vrm.scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const eye = this.rb('leftEye');
    const rig = {
      root: this.root, bones, meshes, resetHands: true,
      fingerChains: (S) => { const sd = S === 'L' ? 'left' : 'right'; return [['Thumb', ['Metacarpal', 'Proximal', 'Distal']], ...['Index', 'Middle', 'Ring', 'Little'].map(f => [f, ['Proximal', 'Intermediate', 'Distal']])].map(([f, ks]) => ({ thumb: f === 'Thumb', bones: ks.map(k => this.nb(sd + f + k)).filter(Boolean) })).filter(c => c.bones.length); },
      knuckles: (S) => { const sd = S === 'L' ? 'left' : 'right'; const k = [this.nb(sd + 'IndexIntermediate'), this.nb(sd + 'MiddleIntermediate')].filter(Boolean); return k.length ? k : null; },
      fingers: (S) => { const sd = S === 'L' ? 'left' : 'right'; const i = this.nb(sd + 'IndexProximal'), l = this.nb(sd + 'LittleProximal'); return i && l ? { index: i, little: l } : null; }, label: skinLabel(b => rawPart.get(b)),
      eyeY: eye ? eye.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv).y : undefined,
      moveHips: (dy) => { const h = this.nb('hips'); const w = h.getWorldPosition(new THREE.Vector3()); w.y += dy; h.position.copy(h.parent.worldToLocal(w)); h.updateMatrixWorld(true); },
    };
    this.solver = new PoseSolver(rig, measureBody(rig));
    this.wardrobe(); // measured now, in the rest pose
    this.lookTarget = new THREE.Object3D();
    if (vrm.lookAt) vrm.lookAt.target = this.lookTarget;
    this.s = this.driver.s;
  }
  // same surface as Character
  get pose() { return this.driver.pose; }
  setPose(p, instant) { this.driver.setPose(p, instant); }
  get targetDrop() { return this.driver.targetDrop; } set targetDrop(v) { this.driver.targetDrop = v; }
  get lookAtCam() { return this.driver.lookAtCam; } set lookAtCam(v) { this.driver.lookAtCam = v; }
  get gaze() { return this.driver.gaze; } set gaze(v) { this.driver.gaze = v; }
  get smile() { return this.driver.smile; } set smile(v) { this.driver.smile = v; }
  get walking() { return this.driver.walking; } set walking(v) { this.driver.walking = v; }
  get seatH() { return this.driver.seatH; } set seatH(v) { this.driver.seatH = v; }
  get j() { return this.driver.j; }

  update(t, dt, camPos) {
    this.driver.update(t, dt, camPos);
    this.root.updateMatrixWorld(true);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    const setWorld = (bone, qWorld) => { bone.parent.getWorldQuaternion(_q2); bone.quaternion.copy(_q2.invert().multiply(qWorld)); bone.updateMatrixWorld(true); };
    const hips = this.nb('hips');
    if (hips && this.hipsRest) {
      const dp = this.driver.j.hips.position, ratio = this.avatarHipY / this.driver.rest.hipY;
      const drop = (this.driver.rest.hipY - dp.y) * ratio;
      const target = this.hipsRest.clone(); target.y -= drop; target.x += dp.x * ratio; target.z += dp.z * ratio; target.applyMatrix4(this.root.matrixWorld);
      hips.parent.updateMatrixWorld(true); hips.position.copy(hips.parent.worldToLocal(target));
    }
    for (const [bn, dj] of TORSO) {
      const b = this.nb(bn); if (!b || !this.rest.q[bn]) continue;
      this.driver.j[dj].getWorldQuaternion(_q);
      const delta = _q.multiply(_q2.copy(rootQ).multiply(this.driverRestQ[dj]).invert());
      setWorld(b, delta.multiply(_q2.copy(rootQ).multiply(this.rest.q[bn])).clone());
    }
    // driverWorld × driverRest⁻¹ × alignedAvatarRest: the driver's limb direction and its twist
    for (const [bn, from] of LIMBS) {
      const b = this.nb(bn); if (!b || !this.limbQ0[bn]) continue;
      this.driver.j[from].getWorldQuaternion(_q);
      setWorld(b, _q.multiply(_q2.copy(this.driverLimbQ[from]).invert()).multiply(this.limbQ0[bn]).clone());
    }
    this.solver.solve(this.driver.pose, this.driver.k ?? 1, { seatH: this.driver.seatH, walking: this.driver.walking, props: this.props, ground: this.groundAt });
    for (const p of this.props || []) this.solver.placeProp(p);
    if (this.drape) this.drape(this);
    // expressions and gaze
    const em = this.vrm.expressionManager;
    if (em) {
      const ex = this.driver.pose?.expr;
      const mode = this.eyesMode || 'auto';
      em.setValue('blink', mode === 'closed' || (mode === 'auto' && ex?.eyes === 'closed') ? 1 : (t % 4.3) < 0.12 ? 1 : 0);
      em.setValue('happy', ex?.smile ?? (this.driver.smile ? 0.35 : 0));
      em.setValue('relaxed', this.driver.smile ? 0 : 0.15);
    }
    if (this.vrm.lookAt) {
      const head = this.rb('head');
      if (this.driver.gaze === 'camera' && camPos) this.lookTarget.position.copy(camPos);
      else if (head) {
        const f = this.headFwd.clone().applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
        if (this.driver.gaze === 'down') f.y -= 0.6;
        if (this.driver.gaze === 'away') f.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.6);
        this.lookTarget.position.copy(head.getWorldPosition(new THREE.Vector3())).addScaledVector(f, 3);
      }
      this.lookTarget.updateMatrixWorld();
    }
    this.vrm.update(Math.min(dt || 0, 0.05));
  }

  keypoints() {
    const P = (n, fb) => { const b = this.rb(n); return b ? b.getWorldPosition(new THREE.Vector3()) : fb; };
    const head = P('head', new THREE.Vector3());
    const neck = P('neck', head.clone());
    const up = head.clone().sub(neck).normalize();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    const hq = this.rb('head')?.getWorldQuaternion(new THREE.Quaternion());
    if (hq) fwd.copy(this.headFwd).applyQuaternion(hq);
    const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const s = this.params.height / 1.6;
    const eyeMid = head.clone().addScaledVector(up, 0.06 * s).addScaledVector(fwd, 0.07 * s);
    const eyeL = P('leftEye', eyeMid.clone().addScaledVector(side, 0.03 * s)), eyeR = P('rightEye', eyeMid.clone().addScaledVector(side, -0.03 * s));
    const mid = eyeL.clone().add(eyeR).multiplyScalar(0.5);
    return {
      eyeL, eyeR, nose: mid.clone().addScaledVector(fwd, 0.04 * s).addScaledVector(up, -0.02 * s), face: mid.clone().addScaledVector(up, -0.02 * s),
      headTop: head.clone().addScaledVector(up, this.topOffset), chin: mid.clone().addScaledVector(up, -0.1 * s).addScaledVector(fwd, 0.01 * s),
      neck, shoulderL: P('leftUpperArm'), shoulderR: P('rightUpperArm'), elbowL: P('leftLowerArm'), elbowR: P('rightLowerArm'),
      wristL: P('leftHand'), wristR: P('rightHand'), hipL: P('leftUpperLeg'), hipR: P('rightUpperLeg'), kneeL: P('leftLowerLeg'), kneeR: P('rightLowerLeg'),
      ankleL: P('leftFoot'), ankleR: P('rightFoot'), toeL: P('leftToes', P('leftFoot')), toeR: P('rightToes', P('rightFoot')),
      center: P('chest', P('spine')),
    };
  }
  meshes() { const out = []; this.vrm.scene.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
  // what the tailor needs (outfits.js): the body skin to grow garments from, the original clothes to hide,
  // the cloth material to imitate, and the raw bones garments are skinned to
  wardrobe() {
    if (this._W) return this._W;
    this.root.updateMatrixWorld(true);
    const lab = this.solver.rig.label;
    const meshes = []; this.vrm.scene.traverse(o => { if (o.isSkinnedMesh && !o.userData.garment) meshes.push(o); });
    const mname = (o) => (Array.isArray(o.material) ? o.material[0] : o.material)?.name || '';
    const count = (o) => { let c = 0; const n = o.geometry.attributes.position.count; for (let i = 0; i < n; i += 3) { const l = lab(o, i); if (l && !l.acc && /chest|spine|thigh|shin|upperArm/.test(l.part)) c++; } return c; };
    const skin = meshes.find(o => /Body/i.test(mname(o)) && /SKIN/i.test(mname(o))) || meshes.slice().sort((a, b) => count(b) - count(a))[0];
    const hide = [];
    for (const o of meshes) { const n = mname(o); if (/Tops|Onepiece/i.test(n)) { o.userData.slot = 'top'; hide.push(o); } else if (/Bottoms/i.test(n)) { o.userData.slot = 'bottom'; hide.push(o); } }
    const tops = meshes.find(o => /Tops|Onepiece/i.test(mname(o)));
    const mats = tops ? (Array.isArray(tops.material) ? tops.material : [tops.material]) : null;
    return (this._W = {
      skin, hide, label: lab, body: this.solver.body, rest: captureRest(skin, this.root),
      skinBone: (n) => this.rb(SOLVER_BONES[n]), toon: mats?.[0] || null, toonOutline: mats?.find(m => m.isOutline || /Outline/.test(m.name)) || null,
    });
  }
  dispose() { this.driver.dispose(); lib().then(({ VRMUtils }) => VRMUtils.deepDispose(this.vrm.scene)).catch(() => {}); }
}

export async function createVRMCharacter(def) {
  const buf = def.buffer || await fetchPacked(def.file);
  const vrm = await parseVRM(buf);
  return new VRMCharacter(def, vrm);
}
export function preloadVRM(def) { lib().catch(() => {}); return def.file ? fetchPacked(def.file) : Promise.resolve(); }

// ---------------------------------------------------------------- user imports (kept in this browser)
const DB = 'phoisang-vrm', STORE = 'models';
function idb() {
  return new Promise((ok, fail) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); } catch (e) { fail(e); } });
}
export async function saveImportedVRM(rec) { try { const db = await idb(); await new Promise((ok, fail) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(rec); tx.oncomplete = ok; tx.onerror = () => fail(tx.error); }); return true; } catch { return false; } }
export async function listImportedVRM() { try { const db = await idb(); return await new Promise((ok, fail) => { const r = db.transaction(STORE).objectStore(STORE).getAll(); r.onsuccess = () => ok(r.result.map(x => ({ id: x.id, anime: true, name: x.name, gender: x.gender || 'f', height: 1.6, desc: 'Anime · nhập từ file VRM', swatch: ['#f2d6c4', '#2c2222', '#e8e8ee', '#2a2e3d'], buffer: x.buffer, custom: true }))); r.onerror = () => fail(r.error); }); } catch { return []; } }
export async function deleteImportedVRM(id) { try { const db = await idb(); db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id); } catch { /* ignore */ } }
