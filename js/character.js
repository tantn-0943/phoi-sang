// Parametric 3D model (người mẫu): skeleton of joints, tapered limbs, face, hair and clothing.
import * as THREE from 'three';
import { clamp, lerp } from './util.js';

export const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'foreArmL', 'handL', 'shoulderR', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

export const DEFAULT_PARAMS = {
  name: 'Mẫu', gender: 'f', height: 1.65, build: 1, skin: '#e2b593',
  hair: { style: 'long', color: '#1b1412' }, eyes: '#2b1d14',
  top: { type: 'tshirt', color: '#f1ede4' }, bottom: { type: 'skirt', color: '#3a4a6b' }, shoes: '#2a2522', lips: '#b5615a',
};

export const PRESET_MODELS = [
  { id: 'linh', name: 'Linh', gender: 'f', height: 1.64, build: 0.95, skin: '#e8bd9b', hair: { style: 'long', color: '#1a1210' }, eyes: '#2a1a12', top: { type: 'aodai', color: '#a9c6dd' }, bottom: { type: 'pants', color: '#efebe2' }, shoes: '#c9b9a6', lips: '#b8545a' },
  { id: 'minh', name: 'Minh', gender: 'm', height: 1.75, build: 1.05, skin: '#c99a76', hair: { style: 'short', color: '#18120f' }, eyes: '#24170f', top: { type: 'jacket', color: '#3b5677' }, bottom: { type: 'pants', color: '#2b2b30' }, shoes: '#1d1d1f', lips: '#9a5f55' },
  { id: 'hana', name: 'Hà', gender: 'f', height: 1.6, build: 0.92, skin: '#f0cdb0', hair: { style: 'bob', color: '#3b2418' }, eyes: '#3a2416', top: { type: 'dress', color: '#b8322f' }, bottom: { type: 'skirt', color: '#b8322f' }, shoes: '#2b1b16', lips: '#c0504f' },
  { id: 'khoa', name: 'Khoa', gender: 'm', height: 1.72, build: 1.0, skin: '#b9875f', hair: { style: 'buzz', color: '#100c0a' }, eyes: '#1d130d', top: { type: 'tshirt', color: '#e7e1d2' }, bottom: { type: 'pants', color: '#55604a' }, shoes: '#ece7dc', lips: '#8f5a4c' },
  { id: 'mai', name: 'Mai', gender: 'f', height: 1.67, build: 1.0, skin: '#d9a57f', hair: { style: 'ponytail', color: '#2a1a12' }, eyes: '#2a1a12', top: { type: 'shirt', color: '#e9dfc8' }, bottom: { type: 'pants', color: '#2f3d55' }, shoes: '#40302a', lips: '#b05a52' },
];

const REST = (s) => ({ hipY: 0.93 * s, spine: 0.24 * s, chest: 0.24 * s, neck: 0.085 * s, shX: 0.175 * s, upperArm: 0.29 * s, foreArm: 0.255 * s, hipX: 0.09 * s, thigh: 0.44 * s, shin: 0.43 * s, footH: 0.06 * s });
export const BONE_LEN = { torso: 0.5, upperArm: 0.29, foreArm: 0.255, thigh: 0.44, shin: 0.43, shoulderW: 0.36, hipW: 0.18 };

function limbGeo(len, r1, r2, seg = 12) {
  const pts = [];
  const n = 10;
  pts.push(new THREE.Vector2(0, r1 * 0.6));
  for (let i = 0; i <= n; i++) { const t = i / n; const a = Math.sin(t * Math.PI) * 0.06; pts.push(new THREE.Vector2(lerp(r1, r2, t) * (1 + a), -t * len)); }
  pts.push(new THREE.Vector2(r2 * 0.55, -len - r2 * 0.6));
  pts.push(new THREE.Vector2(0, -len - r2 * 0.85));
  pts.reverse();
  const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p.x, 0.0001), p.y)), seg);
  return g;
}
function latheProfile(prof, zScale, seg = 24) {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
  g.scale(1, 1, zScale);
  return g;
}

let clothTex = null;
function clothTexture() {
  if (clothTex) return clothTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const img = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const v = 226 + ((x + y) % 4 < 2 ? 10 : -6) + (Math.random() * 14 - 7);
    const i = (y * 64 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  clothTex = new THREE.CanvasTexture(c); clothTex.wrapS = clothTex.wrapT = THREE.RepeatWrapping; clothTex.repeat.set(6, 6); clothTex.colorSpace = THREE.SRGBColorSpace;
  return clothTex;
}
const euler = new THREE.Euler();
export function qFromDeg(d) { euler.set(d[0] * Math.PI / 180, d[1] * Math.PI / 180, d[2] * Math.PI / 180, 'ZXY'); return new THREE.Quaternion().setFromEuler(euler); }

export class Character {
  constructor(params = DEFAULT_PARAMS) {
    this.root = new THREE.Group();
    this.root.name = 'model';
    this.params = JSON.parse(JSON.stringify(params));
    this.j = {};
    this.poseQ = {}; this.fromQ = {}; this.blend = 1;
    this.pose = null;
    this.lookAtCam = true; this.gaze = 'camera'; this.smile = true;
    this.walking = false;
    this.lookW = 1;
    this.build();
  }

  build() {
    const P = this.params, s = P.height / 1.745, b = P.build, fem = P.gender === 'f';
    this.s = s;
    const R = this.rest = REST(s);
    const skin = new THREE.MeshStandardMaterial({ color: P.skin, roughness: 0.55 });
    const cloth = clothTexture();
    const top = new THREE.MeshStandardMaterial({ color: P.top.color, roughness: 0.85, map: cloth });
    const bottomColor = P.top.type === 'aodai' ? (P.bottom.color || '#f2f0ea') : P.bottom.color;
    const bot = new THREE.MeshStandardMaterial({ color: bottomColor, roughness: 0.88, map: cloth });
    const hair = new THREE.MeshStandardMaterial({ color: P.hair.color, roughness: 0.45, side: THREE.DoubleSide });
    const shoe = new THREE.MeshStandardMaterial({ color: P.shoes, roughness: 0.6 });
    const eyeW = new THREE.MeshStandardMaterial({ color: 0xcfc8bd, roughness: 0.3 });
    const iris = new THREE.MeshStandardMaterial({ color: P.eyes, roughness: 0.2 });
    const lip = new THREE.MeshStandardMaterial({ color: P.lips || '#b0605a', roughness: 0.45 });
    this.mats = [skin, top, bot, hair, shoe, eyeW, iris, lip];
    const J = (name, parent, x, y, z) => { const o = new THREE.Group(); o.name = name; o.position.set(x, y, z); parent.add(o); this.j[name] = o; return o; };
    const M = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

    const hips = J('hips', this.root, 0, R.hipY, 0);
    const spine = J('spine', hips, 0, 0.02 * s, 0);
    const chest = J('chest', spine, 0, R.spine, 0);
    const neck = J('neck', chest, 0, R.chest, 0);
    const head = J('head', neck, 0, R.neck, 0);
    const k = (f, m) => (fem ? f : m) * s;
    const wB = (v) => v * b;
    // lower torso (pelvis + belly)
    const longTop = ['dress', 'aodai'].includes(P.top.type);
    // pelvis wears the bottom garment, the belly the top
    M(latheProfile([[0, -0.14 * s], [k(0.1, 0.09), -0.13 * s], [wB(k(0.155, 0.14)), -0.07 * s], [wB(k(0.165, 0.145)), 0], [wB(k(0.152, 0.141)), 0.06 * s], [wB(k(0.146, 0.139)), 0.095 * s]], 0.68), longTop ? top : bot, spine, 0, -0.02 * s, 0);
    M(latheProfile([[wB(k(0.144, 0.137)), 0.075 * s], [wB(k(0.14, 0.138)), 0.095 * s], [wB(k(0.118, 0.132)), 0.17 * s], [wB(k(0.122, 0.136)), 0.26 * s]], 0.68), top, spine, 0, -0.02 * s, 0);
    // upper torso
    const upperMat = top;
    M(latheProfile([[wB(k(0.122, 0.136)), -0.04 * s], [wB(k(0.14, 0.155)), 0.05 * s], [wB(k(0.15, 0.168)), 0.12 * s], [wB(k(0.148, 0.172)), 0.18 * s], [k(0.13, 0.152), 0.225 * s], [0.075 * s, 0.255 * s], [0.045 * s, 0.27 * s]], 0.66), upperMat, chest);
    if (P.top.type === 'jacket') { const sh = M(latheProfile([[wB(0.15 * s), -0.3 * s], [wB(0.16 * s), 0.05 * s], [wB(0.178 * s), 0.15 * s], [0.16 * s, 0.225 * s], [0.08 * s, 0.26 * s]], 0.72), top, chest); sh.scale.setScalar(1.02); }
    // neck & head
    M(new THREE.CylinderGeometry(0.047 * s, 0.054 * s, R.neck + 0.06 * s, 12), P.top.type === 'aodai' ? top : skin, neck, 0, R.neck / 2, 0);
    if (P.top.type === 'aodai') M(new THREE.CylinderGeometry(0.052 * s, 0.056 * s, 0.05 * s, 14), top, neck, 0, 0.01 * s, 0);
    this.buildHead(head, s, { skin, hair, eyeW, iris, lip, fem });

    // arms
    const sleeves = { tank: 0, tshirt: 0.5, dress: 0.4, shirt: 1, jacket: 1, aodai: 1 }[P.top.type] ?? 0.5;
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const sh = J('shoulder' + side, chest, sx * R.shX, R.chest - 0.045 * s, -0.005 * s);
      const ua = J('upperArm' + side, sh, sx * 0.01 * s, 0, 0);
      const fa = J('foreArm' + side, ua, 0, -R.upperArm, 0);
      const hd = J('hand' + side, fa, 0, -R.foreArm, 0);
      M(new THREE.SphereGeometry(0.052 * s * b, 12, 10), sleeves > 0 ? top : skin, ua);
      if (sleeves >= 1) M(limbGeo(R.upperArm, 0.05 * s * b, 0.04 * s * b), top, ua);
      else if (sleeves > 0) {
        M(limbGeo(R.upperArm, 0.046 * s * b, 0.036 * s * b), skin, ua);
        M(limbGeo(R.upperArm * sleeves, 0.054 * s * b, 0.05 * s * b), top, ua);
      } else M(limbGeo(R.upperArm, 0.046 * s * b, 0.036 * s * b), skin, ua);
      M(limbGeo(R.foreArm, sleeves >= 1 ? 0.042 * s * b : 0.037 * s * b, sleeves >= 1 ? 0.034 * s : 0.027 * s), sleeves >= 1 ? top : skin, fa);
      if (sleeves >= 1) M(limbGeo(0.04 * s, 0.028 * s, 0.026 * s), skin, fa, 0, -R.foreArm + 0.02 * s, 0);
      const handM = M(new THREE.SphereGeometry(1, 12, 10), skin, hd, 0, -0.07 * s, 0.005 * s); handM.scale.set(0.034 * s, 0.08 * s, 0.017 * s);
      const thumb = M(new THREE.SphereGeometry(1, 8, 6), skin, hd, sx * -0.022 * s, -0.04 * s, 0.018 * s); thumb.scale.set(0.012 * s, 0.035 * s, 0.012 * s); thumb.rotation.z = sx * 0.4;
    }
    // legs
    const legCloth = P.bottom.type === 'pants' || P.top.type === 'aodai';
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const th = J('thigh' + side, hips, sx * R.hipX, -0.03 * s, 0);
      const sn = J('shin' + side, th, 0, -R.thigh, 0);
      const ft = J('foot' + side, sn, 0, -R.shin, 0);
      const thighMat = legCloth || P.bottom.type === 'shorts' ? bot : skin;
      M(limbGeo(R.thigh, 0.078 * s * b, 0.052 * s * b), thighMat, th);
      M(limbGeo(R.shin, 0.052 * s * b, 0.034 * s), legCloth ? bot : skin, sn);
      const sm = M(new THREE.SphereGeometry(1, 14, 10), shoe, ft, 0, -0.035 * s, 0.045 * s); sm.scale.set(0.045 * s, 0.038 * s, 0.125 * s);
      const sole = M(new THREE.BoxGeometry(0.085 * s, 0.018 * s, 0.25 * s), shoe, ft, 0, -0.065 * s, 0.045 * s);
    }
    // skirts, dresses and the ao dai's long panels hang from the hips
    if (P.top.type === 'dress' || (P.bottom.type === 'skirt' && P.top.type !== 'aodai')) {
      const mat = P.top.type === 'dress' ? top : bot;
      const len = P.top.type === 'dress' ? 0.5 * s : 0.4 * s;
      const sk = M(new THREE.CylinderGeometry(0.15 * s * b, 0.25 * s * b, len, 28, 1, true), mat, hips, 0, -len / 2 - 0.02 * s, 0);
      sk.scale.z = 0.8; sk.material = mat.clone(); sk.material.side = THREE.DoubleSide; this.mats.push(sk.material);
    }
    if (P.top.type === 'aodai') {
      const panelMat = top.clone(); panelMat.side = THREE.DoubleSide; this.mats.push(panelMat);
      for (const z of [1, -1]) {
        const g = new THREE.CylinderGeometry(0.15 * s, 0.24 * s, 0.82 * s, 18, 1, true, z > 0 ? -0.9 : Math.PI - 0.9, 1.8);
        const pnl = M(g, panelMat, hips, 0, -0.43 * s, 0); pnl.scale.z = 0.75;
      }
    }
    this.restQ = {}; for (const n of JOINTS) this.restQ[n] = this.j[n].quaternion.clone();
    this.root.traverse(o => { if (o.isMesh) o.userData.model = true; });
  }

  buildHead(head, s, { skin, hair, eyeW, iris, lip, fem }) {
    const P = this.params;
    const M = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    const hc = new THREE.Group(); hc.position.y = 0.11 * s; head.add(hc); this.headCenter = hc;
    const skull = M(new THREE.SphereGeometry(0.104 * s, 32, 24), skin, hc); skull.scale.set(0.9, 1.06, 1.0);
    const jaw = M(new THREE.SphereGeometry(0.07 * s, 24, 16), skin, hc, 0, -0.05 * s, 0.028 * s); jaw.scale.set(fem ? 1.02 : 1.12, 0.92, 1.0);
    const nose = M(new THREE.ConeGeometry(0.014 * s, 0.038 * s, 10), skin, hc, 0, -0.008 * s, 0.104 * s); nose.rotation.x = Math.PI / 2 + 0.35;
    for (const x of [-1, 1]) {
      const ear = M(new THREE.SphereGeometry(0.022 * s, 10, 8), skin, hc, x * 0.093 * s, 0.0, -0.004 * s); ear.scale.set(0.4, 1, 0.7);
    }
    this.eyes = [];
    for (const x of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(x * 0.033 * s, 0.017 * s, 0.082 * s); hc.add(g);
      const scl = M(new THREE.SphereGeometry(0.0125 * s, 14, 10), eyeW, g); scl.scale.set(1.15, 0.8, 1);
      const ir = M(new THREE.SphereGeometry(0.0072 * s, 12, 8), iris, g, 0, 0, 0.009 * s); ir.scale.z = 0.45;
      const lid = M(new THREE.SphereGeometry(0.0138 * s, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), skin, g); lid.rotation.x = 0.35; lid.scale.set(1.18, 1.0, 1.05); lid.visible = false;
      const lash = M(new THREE.BoxGeometry(0.027 * s, 0.0026 * s, 0.004 * s), hair, g, 0, 0.0085 * s, 0.009 * s); lash.rotation.x = -0.3;
      this.eyes.push({ g, lid });
      const brow = M(new THREE.BoxGeometry(0.03 * s, 0.0055 * s, 0.008 * s), hair, hc, x * 0.035 * s, 0.045 * s, 0.093 * s); brow.rotation.z = -x * 0.12;
    }
    this.mouth = new THREE.Group(); this.mouth.position.set(0, -0.046 * s, 0.093 * s); hc.add(this.mouth);
    this.mouthSmile = M(new THREE.TorusGeometry(0.0135 * s, 0.003 * s, 6, 16, Math.PI), lip, this.mouth); this.mouthSmile.rotation.z = Math.PI;
    this.mouthFlat = M(new THREE.CapsuleGeometry(0.003 * s, 0.022 * s, 3, 8), lip, this.mouth); this.mouthFlat.rotation.z = Math.PI / 2;
    // hair
    const st = P.hair.style;
    if (st !== 'bald') {
      const cap = M(new THREE.SphereGeometry(0.112 * s, 28, 18, 0, Math.PI * 2, 0, Math.PI * (st === 'buzz' ? 0.5 : 0.56)), hair, hc, 0, 0.008 * s, -0.01 * s);
      cap.scale.set(st === 'buzz' ? 0.92 : 0.98, 1.05, st === 'buzz' ? 1.0 : 1.04); cap.rotation.x = st === 'buzz' ? -0.7 : st === 'short' ? -0.62 : -0.82;
      const back = M(new THREE.SphereGeometry(0.108 * s, 24, 16), hair, hc, 0, -0.005 * s, -0.016 * s); back.scale.set(0.93, 1.0, 0.95);
      if (st === 'long' || st === 'bob') {
        const L = st === 'long' ? 0.4 * s : 0.16 * s;
        const g = new THREE.CylinderGeometry(0.108 * s, st === 'long' ? 0.135 * s : 0.12 * s, L, 26, 1, true, Math.PI / 2 + 0.12, Math.PI - 0.24);
        const m = M(g, hair, hc, 0, -L / 2 + 0.03 * s, -0.018 * s); m.scale.z = 0.9;
      }
      if (st === 'ponytail') { const t = M(new THREE.SphereGeometry(1, 14, 10), hair, hc, 0, -0.02 * s, -0.14 * s); t.scale.set(0.045 * s, 0.13 * s, 0.045 * s); t.rotation.x = 0.35; }
      if (st === 'bun') M(new THREE.SphereGeometry(0.05 * s, 14, 10), hair, hc, 0, 0.09 * s, -0.08 * s);
      if (st === 'short') { const fr = M(new THREE.SphereGeometry(0.112 * s, 20, 10, -0.9, 1.8, 0.2, 0.45), hair, hc, 0, 0.02 * s, 0.0); fr.scale.set(1, 1, 1.03); }
    }
  }

  setParams(params) {
    const old = this.root;
    const parent = old.parent;
    const pos = old.position.clone(), rot = old.rotation.y;
    this.dispose();
    this.params = JSON.parse(JSON.stringify(params));
    this.root = new THREE.Group(); this.root.name = 'model';
    this.j = {};
    this.build();
    this.root.position.copy(pos); this.root.rotation.y = rot;
    if (parent) { parent.remove(old); parent.add(this.root); }
    if (this.pose) this.setPose(this.pose, true);
  }

  // pose: { joints: { name: [deg x,y,z] | {q:[x,y,z,w]} }, hipsDrop }
  setPose(pose, instant = false) {
    this.pose = pose;
    for (const n of JOINTS) {
      this.fromQ[n] = this.j[n].quaternion.clone();
      const v = pose?.joints?.[n];
      let q = this.restQ[n].clone();
      if (Array.isArray(v)) q = qFromDeg(v);
      else if (v && v.q) q = new THREE.Quaternion(...v.q);
      this.poseQ[n] = q;
    }
    this.fromDrop = this.hipsDrop ?? 0;
    this.targetDrop = (pose?.hipsDrop || 0) * this.s / (1 / 1.745 * 1.65) ;
    this.blend = instant ? 1 : 0;
  }

  update(t, dt, camPos) {
    const j = this.j;
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / 0.45);
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    for (const n of JOINTS) j[n].quaternion.slerpQuaternions(this.fromQ[n] || this.restQ[n], this.poseQ[n] || this.restQ[n], k);
    this.hipsDrop = lerp(this.fromDrop || 0, this.targetDrop || 0, k);
    j.hips.position.y = this.rest.hipY - this.hipsDrop;
    // breathing and a little weight shift keep the model alive
    const br = Math.sin(t * 1.65) * 0.012;
    j.chest.quaternion.multiply(tmpQ.setFromAxisAngle(AX, br));
    j.spine.quaternion.multiply(tmpQ.setFromAxisAngle(AZ, Math.sin(t * 0.55) * 0.006));
    if (this.walking) this.walkCycle(t);
    // head turns toward the camera within neck limits
    const want = this.lookAtCam && camPos ? 1 : 0;
    this.lookW += (want - this.lookW) * Math.min(1, dt * 4);
    this.root.updateMatrixWorld(true);
    if (camPos && this.lookW > 0.01) {
      const inv = tmpM.copy(j.neck.matrixWorld).invert();
      const lp = tmpV.copy(camPos).applyMatrix4(inv);
      const yaw = clamp(Math.atan2(lp.x, lp.z), -1.15, 1.15);
      const pitch = clamp(Math.atan2(lp.y - 0.1 * this.s, Math.hypot(lp.x, lp.z)), -0.45, 0.4);
      const w = this.lookW * (Math.abs(Math.atan2(lp.x, lp.z)) > 2.2 ? 0 : 1);
      j.neck.quaternion.multiply(tmpQ.setFromEuler(tmpE.set(-pitch * 0.35 * w, yaw * 0.4 * w, 0, 'YXZ')));
      j.head.quaternion.multiply(tmpQ.setFromEuler(tmpE.set(-pitch * 0.55 * w, yaw * 0.55 * w, 0, 'YXZ')));
      this.root.updateMatrixWorld(true);
    }
    // eyes
    for (const e of this.eyes) {
      if (this.gaze === 'camera' && camPos) {
        const inv = tmpM.copy(this.headCenter.matrixWorld).invert();
        const lp = tmpV.copy(camPos).applyMatrix4(inv);
        e.g.rotation.set(clamp(-Math.atan2(lp.y - e.g.position.y, lp.z), -0.35, 0.35), clamp(Math.atan2(lp.x - e.g.position.x, lp.z), -0.5, 0.5), 0);
      } else e.g.rotation.set(0.1, this.gaze === 'away' ? 0.45 : 0, 0);
      const blink = (t % 4.3) < 0.11;
      e.lid.visible = blink;
    }
    this.mouthSmile.visible = this.smile; this.mouthFlat.visible = !this.smile;
  }

  walkCycle(t) {
    const j = this.j; const ph = t * 2 * Math.PI * 0.92;
    const sw = Math.sin(ph);
    const set = (n, d) => j[n].quaternion.copy(qFromDeg(d));
    set('thighL', [-24 * sw - 4, 0, 2]); set('thighR', [24 * sw - 4, 0, -2]);
    set('shinL', [10 + 38 * Math.max(0, Math.sin(ph + 1.3)), 0, 0]); set('shinR', [10 + 38 * Math.max(0, Math.sin(ph + Math.PI + 1.3)), 0, 0]);
    set('footL', [-6 * sw, 0, 0]); set('footR', [6 * sw, 0, 0]);
    set('upperArmL', [18 * sw, 0, 8]); set('upperArmR', [-18 * sw, 0, -8]);
    set('foreArmL', [-18 - 10 * Math.max(0, -sw), 0, 0]); set('foreArmR', [-18 - 10 * Math.max(0, sw), 0, 0]);
    j.hips.position.y = this.rest.hipY - 0.012 + Math.abs(Math.cos(ph)) * 0.022;
    j.hips.quaternion.copy(qFromDeg([0, 6 * sw, 0]));
  }

  // World-space landmarks used for focus and composition scoring.
  keypoints() {
    const j = this.j; const w = (o, x = 0, y = 0, z = 0) => o.localToWorld(new THREE.Vector3(x, y, z));
    const s = this.s;
    return {
      eyeL: w(this.eyes[1].g), eyeR: w(this.eyes[0].g), nose: w(this.headCenter, 0, -0.01 * s, 0.12 * s),
      headTop: w(this.headCenter, 0, 0.125 * s, 0), chin: w(this.headCenter, 0, -0.105 * s, 0.05 * s), face: w(this.headCenter, 0, -0.01 * s, 0.08 * s),
      neck: w(j.neck), shoulderL: w(j.upperArmL), shoulderR: w(j.upperArmR), elbowL: w(j.foreArmL), elbowR: w(j.foreArmR),
      wristL: w(j.handL), wristR: w(j.handR), hipL: w(j.thighL), hipR: w(j.thighR), kneeL: w(j.shinL), kneeR: w(j.shinR),
      ankleL: w(j.footL), ankleR: w(j.footR), toeL: w(j.footL, 0, -0.06 * s, 0.17 * s), toeR: w(j.footR, 0, -0.06 * s, 0.17 * s),
      center: w(j.chest, 0, 0.05 * s, 0),
    };
  }

  meshes() { const out = []; this.root.traverse(o => { if (o.isMesh) out.push(o); }); return out; }

  dispose() { this.root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); for (const m of this.mats) m.dispose(); this.mats = []; }
}
const tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3(), tmpE = new THREE.Euler();
const AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1);

// --------------------------------------------------------------------------- retargeting
// Converts 3D landmarks (model space: Y up, model faces +Z, its left = +X) into joint rotations.
const REST_DIR = { spine: [0, 1, 0], chest: [0, 1, 0], neck: [0, 1, 0], upperArmL: [0, -1, 0], foreArmL: [0, -1, 0], upperArmR: [0, -1, 0], foreArmR: [0, -1, 0], thighL: [0, -1, 0], shinL: [0, -1, 0], thighR: [0, -1, 0], shinR: [0, -1, 0] };
function basisQuat(xAxis, upHint) {
  const x = xAxis.clone().normalize();
  const y = upHint.clone().addScaledVector(x, -upHint.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
export function retarget(kp, template = new Character(DEFAULT_PARAMS)) {
  const c = template, j = c.j;
  for (const n of JOINTS) j[n].quaternion.copy(c.restQ[n]);
  c.root.position.set(0, 0, 0); c.root.rotation.set(0, 0, 0); c.root.updateMatrixWorld(true);
  const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
  const mid = (a, b) => V(a).add(V(b)).multiplyScalar(0.5);
  const midHip = mid(kp.hipL, kp.hipR), midSh = mid(kp.shoulderL, kp.shoulderR);
  const up = midSh.clone().sub(midHip).normalize();
  const hipsW = basisQuat(V(kp.hipL).sub(V(kp.hipR)), up.clone().lerp(new THREE.Vector3(0, 1, 0), 0.5));
  const chestW = basisQuat(V(kp.shoulderL).sub(V(kp.shoulderR)), up);
  const spineW = hipsW.clone().slerp(chestW, 0.5);
  j.hips.quaternion.copy(hipsW);
  j.spine.quaternion.copy(hipsW.clone().invert().multiply(spineW));
  j.chest.quaternion.copy(spineW.clone().invert().multiply(chestW));
  c.root.updateMatrixWorld(true);
  const aim = (name, from, to) => {
    if (!from || !to) return;
    const dir = V(to).sub(V(from)); if (dir.lengthSq() < 1e-8) return;
    const pq = j[name].parent.getWorldQuaternion(new THREE.Quaternion());
    const local = dir.normalize().applyQuaternion(pq.invert());
    j[name].quaternion.setFromUnitVectors(V(REST_DIR[name]), local.normalize());
    j[name].updateMatrixWorld(true);
  };
  if (kp.head) aim('neck', midSh.toArray(), kp.head);
  aim('upperArmL', kp.shoulderL, kp.elbowL); aim('foreArmL', kp.elbowL, kp.wristL);
  aim('upperArmR', kp.shoulderR, kp.elbowR); aim('foreArmR', kp.elbowR, kp.wristR);
  aim('thighL', kp.hipL, kp.kneeL); aim('shinL', kp.kneeL, kp.ankleL);
  aim('thighR', kp.hipR, kp.kneeR); aim('shinR', kp.kneeR, kp.ankleR);
  // keep feet roughly flat on the ground
  for (const s of ['L', 'R']) {
    const pq = j['foot' + s].parent.getWorldQuaternion(new THREE.Quaternion());
    const yawOnly = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(hipsW, 'YXZ').y, 0));
    j['foot' + s].quaternion.copy(pq.invert().multiply(yawOnly));
  }
  const ankleY = Math.min(kp.ankleL?.[1] ?? 0, kp.ankleR?.[1] ?? 0);
  const hipH = midHip.y - ankleY + c.rest.footH;
  const joints = {};
  for (const n of JOINTS) { const q = j[n].quaternion; joints[n] = { q: [q.x, q.y, q.z, q.w].map(v => Math.round(v * 1e4) / 1e4) }; }
  // hipsDrop is stored for the 1.65 m reference model
  return { joints, hipsDrop: clamp((c.rest.hipY - hipH) * (1.65 / 1.745) / c.s, 0, 0.65) };
}
