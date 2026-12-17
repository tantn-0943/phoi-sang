// Realistic photo models (Microsoft Rocketbox avatars, MIT licence) driven by the procedural skeleton:
// the hidden Character does posing, walking, breathing and head-turns; every frame its bone
// directions are retargeted onto the avatar's 3ds Max Biped rig. Its simple meshes stay on layer 1
// as an invisible raycast proxy for autofocus.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Character } from './character.js';
import { measureBody, PoseSolver, skinLabel, limbAlign } from './posesolve.js';
import { captureRest } from './outfits.js';

export const PROXY_LAYER = 1;
export const REAL_MODELS = [
  { id: 'rb-lan', real: true, name: 'Lan', file: 'models/rocketbox/Female_Adult_03.glb', gender: 'f', height: 1.63, desc: 'Tả thực · trang phục thường ngày', swatch: ['#e7c3a3', '#1b1513', '#c9b7a1', '#3c4a63'] },
  { id: 'rb-huy', real: true, name: 'Huy', file: 'models/rocketbox/Male_Adult_09.glb', gender: 'm', height: 1.74, desc: 'Tả thực · áo thun, quần jean', swatch: ['#d6aa86', '#141010', '#e8e4da', '#34445e'] },
  { id: 'rb-quan', real: true, name: 'Quân', file: 'models/rocketbox/Business_Male_02.glb', gender: 'm', height: 1.76, desc: 'Tả thực · com-lê', swatch: ['#d8ad8a', '#141010', '#2b2f38', '#2b2f38'] },
];

const cache = {};
// The avatars ship as base64 JSON next to the .glb (the artifact host serves .json, not .glb).
function loadGLB(url) {
  if (!cache[url]) {
    cache[url] = (async () => {
      const res = await fetch(url + '.json');
      if (!res.ok) throw new Error('không tải được ' + url);
      const { b64 } = await res.json();
      const s = atob(b64); const u = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
      const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
      return await new Promise((ok, fail) => l.parse(u.buffer, '', ok, fail));
    })();
    cache[url].catch(() => { delete cache[url]; });
  }
  return cache[url];
}
export function preloadReal(def) { return loadGLB(def.file); }

const LIMBS = [ // avatar bone, driver joint from → to
  ['Bip01 L UpperArm', 'upperArmL', 'foreArmL'], ['Bip01 L Forearm', 'foreArmL', 'handL'],
  ['Bip01 R UpperArm', 'upperArmR', 'foreArmR'], ['Bip01 R Forearm', 'foreArmR', 'handR'],
  ['Bip01 L Thigh', 'thighL', 'shinL'], ['Bip01 L Calf', 'shinL', 'footL'],
  ['Bip01 R Thigh', 'thighR', 'shinR'], ['Bip01 R Calf', 'shinR', 'footR'],
];
const CHILD = { 'Bip01 L UpperArm': 'Bip01 L Forearm', 'Bip01 L Forearm': 'Bip01 L Hand', 'Bip01 R UpperArm': 'Bip01 R Forearm', 'Bip01 R Forearm': 'Bip01 R Hand', 'Bip01 L Thigh': 'Bip01 L Calf', 'Bip01 L Calf': 'Bip01 L Foot', 'Bip01 R Thigh': 'Bip01 R Calf', 'Bip01 R Calf': 'Bip01 R Foot' };
// avatar bone ← driver joint whose rotation-from-rest is copied. Hands, feet and clavicles keep their
// rest orientation relative to their parent, which follows the aimed limbs naturally.
const TORSO = [['Bip01 Pelvis', 'hips'], ['Bip01 Spine', 'spine'], ['Bip01 Spine1', 'spine'], ['Bip01 Spine2', 'chest'], ['Bip01 Neck', 'neck'], ['Bip01 Head', 'head']];

// Biped bones standing in for the canonical body parts of the pose solver
const RB_BONES = { hips: 'Bip01 Pelvis', spine: 'Bip01 Spine', chest: 'Bip01 Spine2', neck: 'Bip01 Neck', head: 'Bip01 Head', shoulderL: 'Bip01 L Clavicle', shoulderR: 'Bip01 R Clavicle' };
for (const S of ['L', 'R']) Object.assign(RB_BONES, { ['upperArm' + S]: `Bip01 ${S} UpperArm`, ['foreArm' + S]: `Bip01 ${S} Forearm`, ['hand' + S]: `Bip01 ${S} Hand`, ['thigh' + S]: `Bip01 ${S} Thigh`, ['shin' + S]: `Bip01 ${S} Calf`, ['foot' + S]: `Bip01 ${S} Foot` });
function rbPart(name) {
  const n = (name || '').replace(/_/g, ' ');
  if (!n.startsWith('Bip01')) return null;
  const side = / L /.test(n) ? 'L' : / R /.test(n) ? 'R' : '';
  if (/Pelvis/.test(n) || n === 'Bip01') return 'hips';
  if (/Spine[12]/.test(n)) return 'chest';
  if (/Spine/.test(n)) return 'spine';
  if (/Neck/.test(n)) return 'neck';
  if (/Head|Face|Jaw|Eye|Lid|Lip|Brow|Cheek|Tongue|Teeth|Nose|Caninus|Masseter|Ear|Mouth|Chin|Forehead/i.test(n) && !side) return 'head';
  if (!side) return null;
  if (/Clavicle/.test(n)) return 'shoulder' + side;
  if (/UpperArm|UpArmTwist/.test(n)) return 'upperArm' + side;
  if (/Forearm|ForeTwist/.test(n)) return 'foreArm' + side;
  if (/Hand|Finger/.test(n)) return 'hand' + side;
  if (/Thigh/.test(n)) return 'thigh' + side;
  if (/Calf/.test(n)) return 'shin' + side;
  if (/Foot|Toe/.test(n)) return 'foot' + side;
  return null;
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4();

export class RealCharacter {
  constructor(def, gltf) {
    this.def = def;
    this.params = { name: def.name, gender: def.gender, height: def.height, build: 1, real: true, id: def.id, skin: def.swatch[0], hair: { style: 'real', color: def.swatch[1] }, top: { type: 'real', color: def.swatch[2] }, bottom: { type: 'real', color: def.swatch[3] } };
    this.root = new THREE.Group(); this.root.name = 'model';
    // driver skeleton with procedural meshes kept only as an invisible autofocus proxy
    this.driver = new Character({ ...this.params, skin: '#c9a080', hair: { style: 'short', color: '#111' }, top: { type: 'tshirt', color: '#888' }, bottom: { type: 'pants', color: '#555' }, shoes: '#333', eyes: '#222', lips: '#a55' });
    this.driver.root.traverse(o => { if (o.isMesh) { o.layers.set(PROXY_LAYER); o.castShadow = false; } });
    this.root.add(this.driver.root);
    // the avatar, turned to face +Z and scaled to the stated height
    this.wrap = new THREE.Group(); this.root.add(this.wrap);
    this.avatar = SkeletonUtils.clone(gltf.scene);
    this.wrap.add(this.avatar);
    this.bones = {};
    this.morphMeshes = [];
    this.avatar.traverse(o => {
      // GLTFLoader sanitises node names (spaces become underscores); keep the Biped spelling as the key
      if (o.isBone || o.type === 'Bone' || (o.name && o.name.startsWith('Bip01'))) this.bones[o.name.replace(/_/g, ' ')] = o;
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        o.raycast = () => {};
        if (o.morphTargetDictionary) this.morphMeshes.push(o);
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.map) m.map.anisotropy = 4; m.envMapIntensity = 0.9; }
      }
    });
    this.wrap.updateMatrixWorld(true);
    const foot = this.bonePos('Bip01 L Foot'), toe = this.bonePos('Bip01 L Toe0');
    const fwd = toe.clone().sub(foot).setY(0).normalize();
    this.wrap.rotation.y = Math.atan2(-fwd.x, fwd.z) || 0; // toes forward → +Z
    this.wrap.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.avatar);
    const h = box.max.y - box.min.y;
    this.wrap.scale.setScalar(def.height / Math.max(h, 0.1));
    this.wrap.position.y = -box.min.y * this.wrap.scale.x;
    this.root.updateMatrixWorld(true);
    // rest pose, expressed relative to this.root
    const invRoot = this.root.matrixWorld.clone().invert();
    this.rest = { hipY: this.driver.rest.hipY, footH: this.driver.rest.footH, q: {}, dir: {} };
    for (const [n, b] of Object.entries(this.bones)) {
      const mw = _m.multiplyMatrices(invRoot, b.matrixWorld);
      const q = new THREE.Quaternion(); mw.decompose(_v, q, _v2);
      this.rest.q[n] = q;
    }
    for (const [n, c] of Object.entries(CHILD)) if (this.bones[n] && this.bones[c]) this.rest.dir[n] = this.bonePos(c, invRoot).sub(this.bonePos(n, invRoot)).normalize();
    const pel = this.bones['Bip01 Pelvis'];
    this.pelvisRest = pel ? this.bonePos('Bip01 Pelvis', invRoot) : null;
    this.avatarHipY = this.pelvisRest ? this.pelvisRest.y : this.driver.rest.hipY;
    const head = this.bonePos('Bip01 Head', invRoot);
    this.topOffset = box.max.y * this.wrap.scale.x + this.wrap.position.y - head.y;
    this.driverRestQ = {};
    this.driver.root.updateMatrixWorld(true);
    for (const n of ['hips', 'spine', 'chest', 'neck', 'head']) {
      const mw = _m.multiplyMatrices(invRoot, this.driver.j[n].matrixWorld); const q = new THREE.Quaternion(); mw.decompose(_v, q, _v2); this.driverRestQ[n] = q;
    }
    // limbs carry the driver's whole rotation (twist included) from a rest alignment with the driver
    this.driverLimbQ = {}; this.limbQ0 = {};
    for (const [bn, from, to] of LIMBS) {
      if (!this.bones[bn] || !this.rest.dir[bn]) continue;
      const a = this.driver.j[from].getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot), c = this.driver.j[to].getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
      const q = new THREE.Quaternion(); _m.multiplyMatrices(invRoot, this.driver.j[from].matrixWorld).decompose(_v, q, _v2);
      this.driverLimbQ[from] = q;
      this.limbQ0[bn] = limbAlign(this.rest.dir[bn], c.sub(a), this.rest.q[bn]);
    }
    // the avatar's own body measurements for floor, seat and hand contacts
    const bones = {}; for (const [k, n] of Object.entries(RB_BONES)) if (this.bones[n]) bones[k] = this.bones[n];
    const meshes = []; this.avatar.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const rig = {
      root: this.root, bones, meshes, resetHands: true,
      fingerChains: (S) => [0, 1, 2, 3, 4].map(f => ({ thumb: f === 0, bones: ['', '1', '2'].map(k => this.bones[`Bip01 ${S} Finger${f}${k}`]).filter(Boolean) })).filter(c => c.bones.length),
      knuckles: (S) => { const k = [this.bones[`Bip01 ${S} Finger11`], this.bones[`Bip01 ${S} Finger21`]].filter(Boolean); return k.length ? k : null; },
      fingers: (S) => { const i = this.bones[`Bip01 ${S} Finger1`], l = this.bones[`Bip01 ${S} Finger4`]; return i && l ? { index: i, little: l } : null; }, label: skinLabel(b => rbPart(b.name)),
      eyeY: this.bones['Bip01 LEye'] ? this.bonePos('Bip01 LEye', invRoot).y : undefined,
      moveHips: (dy) => { const p = this.bones['Bip01 Pelvis']; if (!p) return; const w = p.getWorldPosition(new THREE.Vector3()); w.y += dy; p.position.copy(p.parent.worldToLocal(w)); p.updateMatrixWorld(true); },
    };
    this.solver = new PoseSolver(rig, measureBody(rig));
    this.wardrobe(); // measured now, in the rest pose
    this.morph = (name, v) => { for (const m of this.morphMeshes) { const i = m.morphTargetDictionary[name]; if (i !== undefined) m.morphTargetInfluences[i] = v; } };
    this.s = this.driver.s;
  }
  bonePos(name, inv) { const b = this.bones[name]; const p = new THREE.Vector3(); if (!b) return p; b.getWorldPosition(p); if (inv) p.applyMatrix4(inv); return p; }

  // ---- same surface as Character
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
    const setWorld = (bone, qWorld) => {
      bone.parent.getWorldQuaternion(_q2);
      bone.quaternion.copy(_q2.invert().multiply(qWorld));
      bone.updateMatrixWorld(true);
    };
    // pelvis height follows the driver's hips (sitting, walking bob)
    const pel = this.bones['Bip01 Pelvis'];
    if (pel && this.pelvisRest) {
      const dp = this.driver.j.hips.position, ratio = this.avatarHipY / this.driver.rest.hipY;
      const drop = (this.driver.rest.hipY - dp.y) * ratio;
      const target = this.pelvisRest.clone(); target.y -= drop; target.x += dp.x * ratio; target.z += dp.z * ratio;
      target.applyMatrix4(this.root.matrixWorld);
      pel.parent.updateMatrixWorld(true);
      pel.position.copy(pel.parent.worldToLocal(target));
    }
    for (const [bn, dj] of TORSO) {
      const b = this.bones[bn]; if (!b) continue;
      this.driver.j[dj].getWorldQuaternion(_q);
      const delta = _q.multiply(_q2.copy(rootQ).multiply(this.driverRestQ[dj]).invert());
      const want = delta.multiply(_q2.copy(rootQ).multiply(this.rest.q[bn]));
      setWorld(b, want.clone());
    }
    this.limbs(rootQ, setWorld, true);
    this.limbs(rootQ, setWorld, false);
    this.solver.solve(this.driver.pose, this.driver.k ?? 1, { seatH: this.driver.seatH, walking: this.driver.walking });
    for (const p of this.props || []) this.solver.placeProp(p);
    // face: blink, smile and gaze through the ARKit shapes
    const ex = this.driver.pose?.expr;
    const blink = ex?.eyes === 'closed' || (t % 4.3) < 0.12 ? 1 : 0;
    this.morph('AK_09_EyeBlinkLeft', blink); this.morph('AK_10_EyeBlinkRight', blink);
    const sm = ex?.smile ?? (this.driver.smile ? 0.4 : 0);
    this.morph('AK_44_MouthSmileLeft', sm); this.morph('AK_45_MouthSmileRight', sm);
    let lx = 0, ly = this.driver.gaze === 'down' ? -0.6 : 0;
    const head = this.bones['Bip01 Head'];
    if (head && camPos && this.driver.gaze === 'camera') {
      const inv = head.matrixWorld.clone().invert();
      const lp = camPos.clone().applyMatrix4(inv);
      const hq = head.getWorldQuaternion(new THREE.Quaternion());
      const fwdW = new THREE.Vector3(0, 0, 1).applyQuaternion(rootQ);
      const toCam = camPos.clone().sub(this.bonePos('Bip01 Head')).normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(hq.clone().multiply(this.rest.q['Bip01 Head'].clone().invert()).multiply(rootQ));
      lx = THREE.MathUtils.clamp(toCam.dot(right) * 1.6, -0.7, 0.7);
      ly = THREE.MathUtils.clamp(toCam.y * 1.4, -0.5, 0.5);
      void lp; void fwdW;
    } else if (this.driver.gaze === 'away') lx = 0.5;
    // ARKit: EyeLookOut on the side being looked toward, EyeLookIn on the other eye
    this.morph('AK_15_EyeLookOutLeft', Math.max(0, lx)); this.morph('AK_14_EyeLookInRight', Math.max(0, lx));
    this.morph('AK_16_EyeLookOutRight', Math.max(0, -lx)); this.morph('AK_13_EyeLookInLeft', Math.max(0, -lx));
    this.morph('AK_17_EyeLookUpLeft', Math.max(0, ly)); this.morph('AK_18_EyeLookUpRight', Math.max(0, ly));
    this.morph('AK_11_EyeLookDownLeft', Math.max(0, -ly)); this.morph('AK_12_EyeLookDownRight', Math.max(0, -ly));
  }
  // want = driverWorld × driverRest⁻¹ × alignedAvatarRest: same direction as the driver's limb, and the same twist
  limbs(rootQ, setWorld, armsOnly) {
    for (const [bn, from] of LIMBS) {
      const arm = bn.includes('Arm') || bn.includes('Forearm');
      if (armsOnly !== arm) continue;
      const b = this.bones[bn]; if (!b || !this.limbQ0[bn]) continue;
      this.driver.j[from].getWorldQuaternion(_q);
      setWorld(b, _q.multiply(_q2.copy(this.driverLimbQ[from]).invert()).multiply(this.limbQ0[bn]).clone());
    }
  }

  keypoints() {
    const P = (n) => this.bonePos(n);
    const eyeL = P('Bip01 LEye'), eyeR = P('Bip01 REye'), nose = P('Bip01 MNose'), head = P('Bip01 Head');
    const mid = eyeL.clone().add(eyeR).multiplyScalar(0.5);
    const up = mid.clone().sub(P('Bip01 Neck')).normalize();
    const fwd = nose.clone().sub(mid).normalize();
    return {
      eyeL, eyeR, nose: nose.clone().addScaledVector(fwd, 0.01), face: mid.clone().addScaledVector(up, -0.02),
      headTop: head.clone().addScaledVector(up, this.topOffset), chin: P('Bip01 MBottomLip').addScaledVector(up, -0.045 * this.s),
      neck: P('Bip01 Neck'), shoulderL: P('Bip01 L UpperArm'), shoulderR: P('Bip01 R UpperArm'),
      elbowL: P('Bip01 L Forearm'), elbowR: P('Bip01 R Forearm'), wristL: P('Bip01 L Hand'), wristR: P('Bip01 R Hand'),
      hipL: P('Bip01 L Thigh'), hipR: P('Bip01 R Thigh'), kneeL: P('Bip01 L Calf'), kneeR: P('Bip01 R Calf'),
      ankleL: P('Bip01 L Foot'), ankleR: P('Bip01 R Foot'), toeL: P('Bip01 L Toe0'), toeR: P('Bip01 R Toe0'),
      center: P('Bip01 Spine2'),
    };
  }
  meshes() { const out = []; this.avatar.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
  // the tailor works over the clothed body mesh (outfits.js); nothing can be hidden, garments go on top
  wardrobe() {
    if (this._W) return this._W;
    this.root.updateMatrixWorld(true);
    const meshes = []; this.avatar.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const skin = meshes.find(o => /_body/i.test(o.material?.name || '')) || meshes[0];
    return (this._W = { skin, hide: [], label: this.solver.rig.label, body: this.solver.body, rest: captureRest(skin, this.root), skinBone: (n) => this.bones[RB_BONES[n]], toon: null });
  }
  dispose() {
    this.driver.dispose();
    // geometry and textures are shared with the cached glTF; only clones' skeletons are per instance
    this.avatar.traverse(o => { if (o.isSkinnedMesh) o.skeleton?.dispose?.(); });
  }
}

export async function createRealCharacter(def) {
  const gltf = await loadGLB(def.file);
  return new RealCharacter(def, gltf);
}
