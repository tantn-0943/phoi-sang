// Realistic photo models driven by the procedural skeleton: Microsoft Rocketbox avatars (MIT, 3ds Max Biped
// rig) and Grab3D base meshes (CC0, Mixamo-style rig). The hidden Character does posing, walking, breathing
// and head-turns; every frame its bone directions are retargeted onto the avatar's rig. Its simple meshes
// stay on layer 1 as an invisible raycast proxy for autofocus.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Character } from './character.js';
import { measureBody, PoseSolver, skinLabel, limbAlign } from './posesolve.js';
import { captureRest } from './outfits.js';

export const PROXY_LAYER = 1;
export const REAL_MODELS = [
  { id: 'g3-mai', real: true, name: 'Mai', file: 'models/grab3d/woman-base.glb', rig: 'mixamo', gender: 'f', height: 1.66, desc: 'Tả thực, chi tiết cao · tóc búi', swatch: ['#e9c6ae', '#3a2418', '#bdb6ae', '#2c2c30'] },
  { id: 'g3-minh', real: true, name: 'Minh', file: 'models/grab3d/man-base.glb', rig: 'mixamo', gender: 'm', height: 1.74, desc: 'Tả thực, chi tiết cao · áo thun', swatch: ['#d9ad8c', '#2a1d15', '#a9a49c', '#2e3036'] },
  { id: 'rb-lan', real: true, name: 'Lan', file: 'models/rocketbox/Female_Adult_03.glb', gender: 'f', height: 1.63, desc: 'Tả thực · trang phục thường ngày', swatch: ['#e7c3a3', '#1b1513', '#c9b7a1', '#3c4a63'] },
  { id: 'rb-huy', real: true, name: 'Huy', file: 'models/rocketbox/Male_Adult_09.glb', gender: 'm', height: 1.74, desc: 'Tả thực · áo thun, quần jean', swatch: ['#d6aa86', '#141010', '#e8e4da', '#34445e'] },
  { id: 'rb-quan', real: true, name: 'Quân', file: 'models/rocketbox/Business_Male_02.glb', gender: 'm', height: 1.76, desc: 'Tả thực · com-lê', swatch: ['#d8ad8a', '#141010', '#2b2f38', '#2b2f38'] },
];

const cache = {};
let draco = null;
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
      if (!draco) { draco = new DRACOLoader(); draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/'); }
      l.setDRACOLoader(draco);
      return await new Promise((ok, fail) => l.parse(u.buffer, '', ok, fail));
    })();
    cache[url].catch(() => { delete cache[url]; });
  }
  return cache[url];
}
export function preloadReal(def) { return loadGLB(def.file); }

// ------------------------------------------------------------------ rig profiles
// Each profile names the bones that stand in for the procedural skeleton's joints, the torso chain that copies
// the driver's rotations, and how skinned bones map to the solver's body parts.
const SOLVER_KEYS = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'upperArmL', 'foreArmL', 'handL', 'thighL', 'shinL', 'footL', 'upperArmR', 'foreArmR', 'handR', 'thighR', 'shinR', 'footR'];
function bipedPart(name) {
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
const BIPED = {
  bones: { hips: 'Bip01 Pelvis', spine: 'Bip01 Spine', chest: 'Bip01 Spine2', neck: 'Bip01 Neck', head: 'Bip01 Head', shoulderL: 'Bip01 L Clavicle', shoulderR: 'Bip01 R Clavicle' },
  torso: [['Bip01 Pelvis', 'hips'], ['Bip01 Spine', 'spine'], ['Bip01 Spine1', 'spine'], ['Bip01 Spine2', 'chest'], ['Bip01 Neck', 'neck'], ['Bip01 Head', 'head']],
  face: { eyeL: 'Bip01 LEye', eyeR: 'Bip01 REye', nose: 'Bip01 MNose', lip: 'Bip01 MBottomLip' },
  part: bipedPart,
  fingerChains: (B, S) => [0, 1, 2, 3, 4].map(f => ({ thumb: f === 0, bones: ['', '1', '2'].map(k => B[`Bip01 ${S} Finger${f}${k}`]).filter(Boolean) })).filter(c => c.bones.length),
  knuckles: (B, S) => { const k = [B[`Bip01 ${S} Finger11`], B[`Bip01 ${S} Finger21`]].filter(Boolean); return k.length ? k : null; },
  fingers: (B, S) => { const i = B[`Bip01 ${S} Finger1`], l = B[`Bip01 ${S} Finger4`]; return i && l ? { index: i, little: l } : null; },
};
for (const S of ['L', 'R']) Object.assign(BIPED.bones, { ['upperArm' + S]: `Bip01 ${S} UpperArm`, ['foreArm' + S]: `Bip01 ${S} Forearm`, ['hand' + S]: `Bip01 ${S} Hand`, ['thigh' + S]: `Bip01 ${S} Thigh`, ['shin' + S]: `Bip01 ${S} Calf`, ['foot' + S]: `Bip01 ${S} Foot`, ['toe' + S]: `Bip01 ${S} Toe0` });
// Mixamo-style names as exported by Meshy/Grab3D (Spine02 → Spine01 → Spine from the hips up), with or without
// the "mixamorig" prefix. No finger, eye or face bones: the face is placed from the head's proportions.
const MIXAMO = {
  bones: { hips: 'Hips', spine: 'Spine02', chest: 'Spine', neck: 'neck', head: 'Head', headEnd: 'head_end', shoulderL: 'LeftShoulder', shoulderR: 'RightShoulder' },
  torso: [['Hips', 'hips'], ['Spine02', 'spine'], ['Spine01', 'spine'], ['Spine', 'chest'], ['neck', 'neck'], ['Head', 'head']],
  face: null,
  part: (name) => {
    const n = (name || '').replace(/^mixamorig[:_]?/i, '');
    if (/^Hips$/i.test(n)) return 'hips';
    if (/^Spine0?2$/i.test(n) || /^Spine0?1$/i.test(n)) return 'spine';
    if (/^Spine$/i.test(n)) return 'chest';
    if (/^neck$/i.test(n)) return 'neck';
    if (/^head/i.test(n)) return 'head';
    const S = /^Left/i.test(n) ? 'L' : /^Right/i.test(n) ? 'R' : '';
    if (!S) return null;
    if (/Shoulder$/i.test(n)) return 'shoulder' + S;
    if (/ForeArm$/i.test(n)) return 'foreArm' + S;
    if (/Arm$/i.test(n)) return 'upperArm' + S;
    if (/Hand/i.test(n)) return 'hand' + S;
    if (/UpLeg$/i.test(n)) return 'thigh' + S;
    if (/Leg$/i.test(n)) return 'shin' + S;
    if (/Foot|Toe/i.test(n)) return 'foot' + S;
    return null;
  },
  // relaxed hands hang with the palms toward the thighs
  palm: (S) => new THREE.Vector3(S === 'L' ? -1 : 1, 0, 0),
};
for (const [S, W] of [['L', 'Left'], ['R', 'Right']]) Object.assign(MIXAMO.bones, { ['upperArm' + S]: W + 'Arm', ['foreArm' + S]: W + 'ForeArm', ['hand' + S]: W + 'Hand', ['thigh' + S]: W + 'UpLeg', ['shin' + S]: W + 'Leg', ['foot' + S]: W + 'Foot', ['toe' + S]: W + 'ToeBase' });
const RIGS = { biped: BIPED, mixamo: MIXAMO };
const LIMB_KEYS = [['upperArm', 'foreArm'], ['foreArm', 'hand'], ['thigh', 'shin'], ['shin', 'foot']];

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
    const R = this.R = RIGS[def.rig || 'biped'];
    this.bones = {};
    this.morphMeshes = [];
    this.avatar.traverse(o => {
      // GLTFLoader sanitises node names (spaces become underscores); keep the Biped spelling as the key,
      // and drop a "mixamorig" prefix so both naming styles share one table
      if (o.isBone || o.type === 'Bone' || (o.name && o.name.startsWith('Bip01'))) this.bones[o.name.startsWith('Bip01') ? o.name.replace(/_/g, ' ') : o.name.replace(/^mixamorig[:_]?/i, '')] = o;
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        o.raycast = () => {};
        if (o.morphTargetDictionary) this.morphMeshes.push(o);
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.map) m.map.anisotropy = 4; m.envMapIntensity = 0.9; }
      }
    });
    this.wrap.updateMatrixWorld(true);
    const B = (k) => R.bones[k];
    this.B = B;
    const foot = this.bonePos(B('footL')), toe = this.bonePos(B('toeL'));
    const fwd = toe.clone().sub(foot).setY(0).normalize();
    this.wrap.rotation.y = Math.atan2(-fwd.x, fwd.z) || 0; // toes forward → +Z
    this.wrap.updateMatrixWorld(true);
    // skinned bounds: the bind-pose box of a mesh exported with a scaled armature can be far off
    const box = new THREE.Box3().setFromObject(this.avatar, def.rig === 'mixamo');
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
    this.limbsMap = [];
    for (const S of ['L', 'R']) for (const [a, b] of LIMB_KEYS) {
      const n = B(a + S), c = B(b + S);
      if (this.bones[n] && this.bones[c]) { this.rest.dir[n] = this.bonePos(c, invRoot).sub(this.bonePos(n, invRoot)).normalize(); this.limbsMap.push([n, a + S, b + S]); }
    }
    const pel = this.bones[B('hips')];
    this.pelvisRest = pel ? this.bonePos(B('hips'), invRoot) : null;
    this.avatarHipY = this.pelvisRest ? this.pelvisRest.y : this.driver.rest.hipY;
    const head = this.bonePos(B('head'), invRoot);
    // no eye or face bones: eyes, nose and chin sit at fixed fractions of the head bone's length, kept in its frame
    if (!R.face && this.bones[B('head')] && this.bones[B('headEnd')]) {
      const hb = this.bones[B('head')], hl = this.bonePos(B('headEnd'), invRoot).distanceTo(head);
      const at = (x, y, z) => hb.worldToLocal(head.clone().add(new THREE.Vector3(x * hl, y * hl, z * hl)).applyMatrix4(this.root.matrixWorld));
      this.faceLocal = { eyeL: at(0.134, 0.51, 0.45), eyeR: at(-0.134, 0.51, 0.45), nose: at(0, 0.34, 0.51), chin: at(0, 0.02, 0.36) };
    }
    this.topOffset = box.max.y * this.wrap.scale.x + this.wrap.position.y - head.y;
    this.driverRestQ = {};
    this.driver.root.updateMatrixWorld(true);
    for (const n of ['hips', 'spine', 'chest', 'neck', 'head']) {
      const mw = _m.multiplyMatrices(invRoot, this.driver.j[n].matrixWorld); const q = new THREE.Quaternion(); mw.decompose(_v, q, _v2); this.driverRestQ[n] = q;
    }
    // limbs carry the driver's whole rotation (twist included) from a rest alignment with the driver
    this.driverLimbQ = {}; this.limbQ0 = {};
    for (const [bn, from, to] of this.limbsMap) {
      if (!this.bones[bn] || !this.rest.dir[bn]) continue;
      const a = this.driver.j[from].getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot), c = this.driver.j[to].getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
      const q = new THREE.Quaternion(); _m.multiplyMatrices(invRoot, this.driver.j[from].matrixWorld).decompose(_v, q, _v2);
      this.driverLimbQ[from] = q;
      this.limbQ0[bn] = limbAlign(this.rest.dir[bn], c.sub(a), this.rest.q[bn]);
    }
    // the avatar's own body measurements for floor, seat and hand contacts
    const bones = {}; for (const k of SOLVER_KEYS) if (this.bones[B(k)]) bones[k] = this.bones[B(k)];
    const meshes = []; this.avatar.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const rig = {
      root: this.root, bones, meshes, resetHands: true,
      fingerChains: (S) => R.fingerChains?.(this.bones, S) || [],
      knuckles: (S) => R.knuckles?.(this.bones, S) || null,
      fingers: (S) => R.fingers?.(this.bones, S) || null, label: skinLabel(b => R.part(b.name)), palm: R.palm,
      eyeY: R.face && this.bones[R.face.eyeL] ? this.bonePos(R.face.eyeL, invRoot).y : this.faceLocal ? this.bones[B('head')].localToWorld(this.faceLocal.eyeL.clone()).applyMatrix4(invRoot).y : undefined,
      moveHips: (dy) => { const p = this.bones[B('hips')]; if (!p) return; const w = p.getWorldPosition(new THREE.Vector3()); w.y += dy; p.position.copy(p.parent.worldToLocal(w)); p.updateMatrixWorld(true); },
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
    const pel = this.bones[this.B('hips')];
    if (pel && this.pelvisRest) {
      const dp = this.driver.j.hips.position, ratio = this.avatarHipY / this.driver.rest.hipY;
      const drop = (this.driver.rest.hipY - dp.y) * ratio;
      const target = this.pelvisRest.clone(); target.y -= drop; target.x += dp.x * ratio; target.z += dp.z * ratio;
      target.applyMatrix4(this.root.matrixWorld);
      pel.parent.updateMatrixWorld(true);
      pel.position.copy(pel.parent.worldToLocal(target));
    }
    for (const [bn, dj] of this.R.torso) {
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
    const head = this.morphMeshes.length ? this.bones[this.B('head')] : null;
    if (head && camPos && this.driver.gaze === 'camera') {
      const inv = head.matrixWorld.clone().invert();
      const lp = camPos.clone().applyMatrix4(inv);
      const hq = head.getWorldQuaternion(new THREE.Quaternion());
      const fwdW = new THREE.Vector3(0, 0, 1).applyQuaternion(rootQ);
      const toCam = camPos.clone().sub(this.bonePos(this.B('head'))).normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(hq.clone().multiply(this.rest.q[this.B('head')].clone().invert()).multiply(rootQ));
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
    for (const [bn, from] of this.limbsMap) {
      const arm = from.startsWith('upperArm') || from.startsWith('foreArm');
      if (armsOnly !== arm) continue;
      const b = this.bones[bn]; if (!b || !this.limbQ0[bn]) continue;
      this.driver.j[from].getWorldQuaternion(_q);
      setWorld(b, _q.multiply(_q2.copy(this.driverLimbQ[from]).invert()).multiply(this.limbQ0[bn]).clone());
    }
  }

  keypoints() {
    const B = this.B, P = (k) => this.bonePos(B(k)), F = this.R.face;
    const hb = this.bones[B('head')];
    const face = (k) => F ? this.bonePos(F[k]) : hb.localToWorld(this.faceLocal[k].clone());
    const eyeL = face('eyeL'), eyeR = face('eyeR'), nose = face('nose'), head = P('head');
    const mid = eyeL.clone().add(eyeR).multiplyScalar(0.5);
    const up = mid.clone().sub(P('neck')).normalize();
    const fwd = nose.clone().sub(mid).normalize();
    return {
      eyeL, eyeR, nose: nose.clone().addScaledVector(fwd, 0.01), face: mid.clone().addScaledVector(up, -0.02),
      headTop: head.clone().addScaledVector(up, this.topOffset), chin: F ? face('lip').addScaledVector(up, -0.045 * this.s) : face('chin'),
      neck: P('neck'), shoulderL: P('upperArmL'), shoulderR: P('upperArmR'),
      elbowL: P('foreArmL'), elbowR: P('foreArmR'), wristL: P('handL'), wristR: P('handR'),
      hipL: P('thighL'), hipR: P('thighR'), kneeL: P('shinL'), kneeR: P('shinR'),
      ankleL: P('footL'), ankleR: P('footR'), toeL: P('toeL'), toeR: P('toeR'),
      center: P('chest'),
    };
  }
  meshes() { const out = []; this.avatar.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
  // the tailor works over the clothed body mesh (outfits.js); nothing can be hidden, garments go on top
  wardrobe() {
    if (this._W) return this._W;
    this.root.updateMatrixWorld(true);
    const meshes = []; this.avatar.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const skin = meshes.find(o => /_body/i.test(o.material?.name || '')) || meshes[0];
    return (this._W = { skin, hide: [], label: this.solver.rig.label, body: this.solver.body, rest: captureRest(skin, this.root), skinBone: (n) => this.bones[this.B(n)], toon: null });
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
