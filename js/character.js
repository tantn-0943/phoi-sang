// Parametric 3D model (người mẫu): skeleton of joints, tapered limbs, face, hair and clothing.
import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { measureBody, PoseSolver } from './posesolve.js';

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

// ------------------------------------------------------------------ sculpted head & hair
const gauss3 = (x, y, z, cx, cy, cz, sx, sy, sz) => Math.exp(-((x - cx) ** 2 / (sx * sx) + (y - cy) ** 2 / (sy * sy) + (z - cz) ** 2 / (sz * sz)));
function headGeometry(r, fem, skinHex, lipHex) {
  const g = new THREE.SphereGeometry(r, 80, 64);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const sk = new THREE.Color(skinHex), lp = new THREE.Color(lipHex);
  const lipRatio = [lp.r / Math.max(sk.r, 0.02), lp.g / Math.max(sk.g, 0.02), lp.b / Math.max(sk.b, 0.02)];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).divideScalar(r);
    const { x, y, z } = v;
    let X = x * 0.86, Y = y * 1.12, Z = z * 0.98;
    // jaw narrows below the cheekbones; the face plane is a little flatter than a ball
    if (y < 0.12) { const t = (0.12 - y) / 1.12; X *= 1 - (fem ? 0.4 : 0.3) * t * t; if (z < 0.2) Z *= 1 - 0.25 * t * t; }
    if (z > 0.55) Z -= (z - 0.55) * 0.14;
    if (z < -0.1) Z *= 1.07;
    let d = 0;
    const B = (cx, cy, cz, sx, sy, sz) => gauss3(x, y, z, cx, cy, cz, sx, sy, sz);
    d -= 0.075 * (B(0.33, 0.15, 0.92, 0.15, 0.1, 0.25) + B(-0.33, 0.15, 0.92, 0.15, 0.1, 0.25));
    d += (fem ? 0.018 : 0.032) * B(0, 0.29, 0.95, 0.42, 0.07, 0.25);
    d += 0.14 * B(0, 0.0, 1, 0.07, 0.19, 0.3) + 0.075 * B(0, -0.15, 1, 0.1, 0.075, 0.3);
    d += 0.04 * (B(0.085, -0.18, 0.96, 0.06, 0.05, 0.25) + B(-0.085, -0.18, 0.96, 0.06, 0.05, 0.25));
    d += 0.045 * (B(0.55, -0.02, 0.78, 0.17, 0.12, 0.25) + B(-0.55, -0.02, 0.78, 0.17, 0.12, 0.25));
    const upper = B(0, -0.39, 0.95, 0.15, 0.045, 0.25), lower = B(0, -0.48, 0.93, 0.13, 0.05, 0.25);
    d += 0.04 * upper + 0.035 * lower - 0.014 * B(0, -0.435, 0.95, 0.15, 0.014, 0.25);
    d += 0.045 * B(0, -0.72, 0.75, 0.17, 0.12, 0.3);
    const n = new THREE.Vector3(X, Y, Z); const len = n.length();
    n.multiplyScalar((len + d) / len * r);
    p.setXYZ(i, n.x, n.y, n.z);
    // paint lips, a little blush and soft socket shadow
    const lipM = Math.min(1, (upper + lower) * 1.25);
    const blush = 0.06 * (B(0.5, -0.12, 0.8, 0.16, 0.12, 0.3) + B(-0.5, -0.12, 0.8, 0.16, 0.12, 0.3));
    const sock = 0.1 * (B(0.33, 0.17, 0.9, 0.17, 0.13, 0.3) + B(-0.33, 0.17, 0.9, 0.17, 0.13, 0.3));
    col[i * 3] = lerp(1, lipRatio[0], lipM) * (1 + blush * 0.6) * (1 - sock);
    col[i * 3 + 1] = lerp(1, lipRatio[1], lipM) * (1 - blush * 0.4) * (1 - sock);
    col[i * 3 + 2] = lerp(1, lipRatio[2], lipM) * (1 - blush * 0.4) * (1 - sock * 0.8);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
function headSurface(r, x, y) {
  const zz = 1 - (x / (0.86 * r)) ** 2 - (y / (1.12 * r)) ** 2;
  return Math.sqrt(Math.max(0, zz)) * 0.98 * r - Math.max(0, Math.sqrt(Math.max(0, zz)) - 0.55) * 0.14 * r;
}
function browGeometry(r, side, fem) {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const x = side * (0.12 + 0.36 * t) * r;
    const y = (0.335 + 0.07 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.05 * t) * r;
    pts.push(new THREE.Vector3(x, y, headSurface(r, x, y) + 0.035 * r));
  }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, (fem ? 0.014 : 0.022) * r, 5, false);
  g.scale(1, 0.75, 0.6);
  return g;
}
const texCache = {};
function irisTexture(hex) {
  if (texCache['iris' + hex]) return texCache['iris' + hex];
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const base = new THREE.Color(hex);
  const rgb = (k) => `rgb(${Math.round(base.r * 255 * k)},${Math.round(base.g * 255 * k)},${Math.round(base.b * 255 * k)})`;
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  grd.addColorStop(0, rgb(0.55)); grd.addColorStop(0.55, rgb(1.25)); grd.addColorStop(0.92, rgb(0.7)); grd.addColorStop(1, '#0b0807');
  g.fillStyle = grd; g.beginPath(); g.arc(64, 64, 64, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2; g.beginPath(); g.moveTo(64 + Math.cos(a) * 20, 64 + Math.sin(a) * 20); g.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); g.stroke(); }
  g.fillStyle = '#050404'; g.beginPath(); g.arc(64, 64, 21, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (texCache['iris' + hex] = t);
}
function strandTexture() {
  if (texCache.strand) return texCache.strand;
  const c = document.createElement('canvas'); c.width = 128; c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 512);
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * 128, w = 0.6 + Math.random() * 1.6, end = 380 + Math.random() * 132;
    const k = 0.55 + Math.random() * 0.45;
    const grd = g.createLinearGradient(0, 0, 0, end);
    grd.addColorStop(0, `rgba(${255 * k},${255 * k},${255 * k},1)`); grd.addColorStop(0.85, `rgba(${255 * k},${255 * k},${255 * k},0.9)`); grd.addColorStop(1, `rgba(${255 * k},${255 * k},${255 * k},0)`);
    g.strokeStyle = grd; g.lineWidth = w; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + Math.random() * 6 - 3, end * 0.4, x + Math.random() * 8 - 4, end * 0.7, x + Math.random() * 10 - 5, end); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return (texCache.strand = t);
}
// Strand cards: ribbons that follow the scalp, then fall under gravity.
function hairCards(style, s, fem) {
  const R = 0.104 * s;
  const pos = [], nor = [], uv = [], idx = [];
  const rnd = mulberryLite(style.length * 7 + (fem ? 3 : 1));
  const scalp = (th, az, k) => new THREE.Vector3(Math.sin(th) * Math.sin(az) * 0.9 * R * k, Math.cos(th) * 1.1 * R * k + 0.012 * s, Math.sin(th) * Math.cos(az) * 1.0 * R * k - 0.012 * s);
  const strip = (pts, width) => {
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], t = (pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)])).normalize();
      const n = new THREE.Vector3(p.x, i < pts.length * 0.35 ? p.y : 0, p.z + 0.012 * s).normalize();
      const side = new THREE.Vector3().crossVectors(t, n).normalize().multiplyScalar(width * (1 - 0.35 * i / pts.length) / 2);
      pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
      nor.push(n.x, n.y, n.z, n.x, n.y, n.z);
      const u0 = rnd() * 0.7;
      uv.push(u0, i / (pts.length - 1), u0 + 0.3, i / (pts.length - 1));
      if (i < pts.length - 1) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
  };
  const fall = (az, L, layer, curl = 0) => {
    const pts = []; const k = 1.03 + layer * 0.045;
    for (let i = 0; i <= 6; i++) pts.push(scalp(0.12 * Math.PI + i / 6 * 0.4 * Math.PI, az, k));
    const last = pts[pts.length - 1];
    const out = new THREE.Vector3(last.x, 0, last.z).normalize();
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const spread = 1 + t * 0.22 + (Math.abs(Math.sin(az)) > 0.8 ? t * 0.25 : 0);
      const p = new THREE.Vector3(last.x * spread, last.y - L * t, last.z * spread);
      if (curl) p.addScaledVector(out, -curl * t * t);
      pts.push(p);
    }
    return pts;
  };
  if (style === 'long' || style === 'bob') {
    const L = style === 'long' ? 0.42 * s : 0.15 * s;
    for (let layer = 0; layer < 2; layer++) {
      const N = 46;
      for (let i = 0; i < N; i++) {
        const az = Math.PI * (0.4 + 1.2 * (i + rnd() * 0.5) / N);
        strip(fall(az, L * (0.88 + rnd() * 0.18), layer, style === 'bob' ? 0.03 * s : 0), 0.05 * s);
      }
    }
    // side-swept fringe
    for (let i = 0; i < (fem ? 9 : 4); i++) {
      const pts = [];
      const az0 = -0.15 + i * 0.07;
      for (let j = 0; j <= 7; j++) { const t = j / 7; pts.push(scalp(0.06 * Math.PI + t * 0.3 * Math.PI, az0 + t * (0.45 + i * 0.04), 1.05)); }
      strip(pts, 0.04 * s);
    }
  } else if (style === 'short') {
    for (let layer = 0; layer < 2; layer++) for (let i = 0; i < 44; i++) {
      const az = (i / 44) * Math.PI * 2 + rnd() * 0.1;
      const front = Math.cos(az) > 0.55;
      const pts = [];
      const th1 = front ? 0.3 * Math.PI : 0.5 * Math.PI + (Math.cos(az) < -0.3 ? 0.08 * Math.PI : 0);
      for (let j = 0; j <= 6; j++) { const t = j / 6; pts.push(scalp(0.04 * Math.PI + t * (th1 - 0.04 * Math.PI), az + (front ? t * 0.3 : 0), 1.02 + layer * 0.03 + 0.03 * Math.sin(t * Math.PI))); }
      strip(pts, 0.045 * s);
    }
  } else if (style === 'ponytail' || style === 'bun') {
    const tie = style === 'bun' ? new THREE.Vector3(0, 0.085 * s, -0.085 * s) : new THREE.Vector3(0, -0.01 * s, -0.115 * s);
    for (let i = 0; i < 52; i++) {
      const az = (i / 52) * Math.PI * 2;
      const pts = [];
      const th0 = Math.cos(az) > 0.3 ? 0.28 * Math.PI : 0.5 * Math.PI;
      const start = scalp(th0, az, 1.03);
      for (let j = 0; j <= 7; j++) { const t = j / 7; const p = start.clone().lerp(tie, t); const lift = Math.sin(t * Math.PI) * 0.02 * s; p.add(p.clone().normalize().multiplyScalar(lift)); pts.push(p); }
      strip(pts, 0.04 * s);
    }
    if (style === 'ponytail') for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2; const pts = [];
      for (let j = 0; j <= 8; j++) { const t = j / 8; pts.push(new THREE.Vector3(tie.x + Math.cos(a) * 0.02 * s * (1 - t * 0.5), tie.y - t * 0.3 * s, tie.z - 0.03 * s * Math.sin(t * 1.4) + Math.sin(a) * 0.02 * s)); }
      strip(pts, 0.035 * s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function mulberryLite(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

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
    // sheen stands in for the soft forward-scatter of skin and fabric fibres
    const skin = new THREE.MeshPhysicalMaterial({ color: P.skin, roughness: 0.5, sheen: 0.55, sheenRoughness: 0.55, sheenColor: new THREE.Color(0.95, 0.5, 0.4), clearcoat: 0.06, clearcoatRoughness: 0.6 });
    const cloth = clothTexture();
    const fabric = (hex, rough) => new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, map: cloth, sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(hex).lerp(new THREE.Color(1, 1, 1), 0.45) });
    const top = fabric(P.top.color, 0.82);
    const bottomColor = P.top.type === 'aodai' ? (P.bottom.color || '#f2f0ea') : P.bottom.color;
    const bot = fabric(bottomColor, 0.86);
    const hair = new THREE.MeshStandardMaterial({ color: P.hair.color, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.4 }); hair.name = 'hair';
    const shoe = new THREE.MeshStandardMaterial({ color: P.shoes, roughness: 0.6 });
    const eyeW = new THREE.MeshStandardMaterial({ color: 0xe6dfd5, roughness: 0.35 });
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
      const palm = M(new THREE.SphereGeometry(1, 16, 12), skin, hd, 0, -0.045 * s, 0.004 * s); palm.scale.set(0.037 * s, 0.05 * s, 0.016 * s);
      // relaxed fingers curl slightly toward the palm
      for (let f = 0; f < 4; f++) {
        const len = [0.04, 0.046, 0.043, 0.034][f] * s;
        const fg = new THREE.Group(); fg.position.set(sx * (-0.022 + f * 0.0145) * s * -1, -0.088 * s, 0.004 * s); fg.rotation.x = -0.35 - f * 0.05; hd.add(fg);
        M(new THREE.CapsuleGeometry(0.0072 * s, len, 3, 8), skin, fg, 0, -len / 2, 0);
      }
      const th = new THREE.Group(); th.position.set(sx * 0.03 * s, -0.035 * s, 0.012 * s); th.rotation.set(-0.5, 0, sx * 0.55); hd.add(th);
      M(new THREE.CapsuleGeometry(0.0085 * s, 0.035 * s, 3, 8), skin, th, 0, -0.022 * s, 0);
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
      sk.userData.acc = true; // loose garment: hands may rest on it
    }
    if (P.top.type === 'aodai') {
      const panelMat = top.clone(); panelMat.side = THREE.DoubleSide; this.mats.push(panelMat);
      for (const z of [1, -1]) {
        const g = new THREE.CylinderGeometry(0.15 * s, 0.24 * s, 0.82 * s, 18, 1, true, z > 0 ? -0.9 : Math.PI - 0.9, 1.8);
        const pnl = M(g, panelMat, hips, 0, -0.43 * s, 0); pnl.scale.z = 0.75; pnl.userData.acc = true;
      }
    }
    this.restQ = {}; for (const n of JOINTS) this.restQ[n] = this.j[n].quaternion.clone();
    this.root.traverse(o => { if (o.isMesh) o.userData.model = true; });
    // measure this body for the contact solver (floor, seat, hand contacts, arm clearance)
    const rev = new Map(Object.entries(this.j).map(([k, v]) => [v, k]));
    const partOf = new Map();
    // hair counts as an accessory: it neither carries weight nor blocks a hand
    this.headCenter.traverse(o => { if (o.isMesh && (o.material?.name === 'hair' || o.material?.alphaTest > 0)) o.userData.acc = true; });
    this.root.traverse(o => { if (!o.isMesh) return; for (let p = o.parent; p; p = p.parent) if (rev.has(p)) { partOf.set(o, { part: rev.get(p), acc: !!o.userData.acc }); break; } });
    this.root.updateMatrixWorld(true);
    const rig = { root: this.root, bones: this.j, palm: new THREE.Vector3(0, 0, 1), meshes: [...partOf.keys()], label: (m) => partOf.get(m), moveHips: (dy) => { this.j.hips.position.y += dy; this.j.hips.updateMatrixWorld(true); } };
    this.body = measureBody(rig);
    this.solver = new PoseSolver(rig, this.body);
  }

  buildHead(head, s, { skin, hair, eyeW, iris, lip, fem }) {
    const P = this.params;
    const M = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    const hc = new THREE.Group(); hc.position.y = 0.11 * s; head.add(hc); this.headCenter = hc;
    const r = 0.104 * s;
    // one sculpted, vertex-painted head: sockets, nose, cheekbones, lips and chin come from the geometry
    const faceMat = skin.clone(); faceMat.vertexColors = true; this.mats.push(faceMat);
    M(headGeometry(r, fem, P.skin, P.lips || '#b0605a'), faceMat, hc);
    for (const x of [-1, 1]) {
      const ear = M(new THREE.SphereGeometry(0.022 * s, 12, 10), skin, hc, x * 0.088 * s, 0.004 * s, -0.008 * s); ear.scale.set(0.38, 1, 0.72);
    }
    const er = 0.0128 * s;
    const corneaMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, transparent: true, opacity: 0.18, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.5, depthWrite: false });
    const irisMat = new THREE.MeshStandardMaterial({ map: irisTexture(P.eyes || '#2b1d14'), roughness: 0.35 });
    const lashMat = new THREE.MeshStandardMaterial({ color: 0x0d0a09, roughness: 0.6 });
    this.mats.push(corneaMat, irisMat, lashMat);
    this.eyes = [];
    for (const x of [-1, 1]) {
      const sock = new THREE.Group(); sock.position.set(x * 0.284 * r, 0.16 * r, 0.7 * r); hc.add(sock);
      const g = new THREE.Group(); sock.add(g);
      M(new THREE.SphereGeometry(er, 20, 16), eyeW, g);
      const ir = M(new THREE.CircleGeometry(er * 0.56, 24), irisMat, g, 0, 0, er * 0.93); ir.castShadow = false;
      const co = M(new THREE.SphereGeometry(er * 1.03, 20, 16), corneaMat, g); co.castShadow = false;
      // upper lid shell rests over the top of the eyeball and drops for a blink
      const lid = M(new THREE.SphereGeometry(er * 1.1, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), skin, sock); lid.rotation.x = -0.25;
      const low = M(new THREE.SphereGeometry(er * 1.07, 22, 8, 0, Math.PI * 2, Math.PI * 0.72, Math.PI * 0.28), skin, sock); low.rotation.x = -0.2;
      const lash = M(new THREE.TorusGeometry(er * 1.08, er * 0.1, 5, 18, Math.PI * 0.82), lashMat, sock); lash.rotation.set(-1.82, 0, Math.PI * 1.09); lash.position.set(0, er * 0.27, -er * 0.07); lash.castShadow = false;
      this.eyes.push({ g, lid, lash });
      const brow = M(browGeometry(r, x, fem), hair, hc); brow.castShadow = false;
    }
    this.mouth = new THREE.Group(); this.mouth.position.set(0, -0.475 * r, 0.9 * r); hc.add(this.mouth);
    const lineMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(P.lips || '#b0605a').multiplyScalar(0.45), roughness: 0.5 }); this.mats.push(lineMat);
    this.mouthSmile = M(new THREE.TorusGeometry(0.15 * r, 0.012 * r, 5, 20, Math.PI * 0.8), lineMat, this.mouth, 0, 0.1 * r, 0); this.mouthSmile.rotation.z = Math.PI + Math.PI * 0.1; this.mouthSmile.castShadow = false;
    this.mouthFlat = M(new THREE.CapsuleGeometry(0.011 * r, 0.25 * r, 3, 8), lineMat, this.mouth); this.mouthFlat.rotation.z = Math.PI / 2; this.mouthFlat.castShadow = false;
    // hair: a dark base shell plus strand cards that give a real silhouette and light-catching edges
    const st = P.hair.style;
    if (st !== 'bald') {
      const base = hair.clone(); base.map = strandTexture(); base.map.repeat.set(3, 1); base.side = THREE.FrontSide; this.mats.push(base);
      const cap = M(new THREE.SphereGeometry(0.111 * s, 36, 22, 0, Math.PI * 2, 0, Math.PI * (st === 'buzz' ? 0.5 : 0.58)), base, hc, 0, 0.012 * s, -0.012 * s);
      cap.scale.set(st === 'buzz' ? 0.9 : 0.94, 1.08, st === 'buzz' ? 1.0 : 1.05); cap.rotation.x = st === 'buzz' ? -0.7 : st === 'short' ? -0.6 : -0.78;
      const back = M(new THREE.SphereGeometry(0.106 * s, 28, 18), base, hc, 0, -0.008 * s, -0.02 * s); back.scale.set(0.92, 1.02, 0.94);
      if (st !== 'buzz') {
        const cardMat = new THREE.MeshStandardMaterial({ color: P.hair.color, map: strandTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55, envMapIntensity: 0.35 });
        this.mats.push(cardMat);
        const cards = new THREE.Mesh(hairCards(st, s, fem), cardMat);
        cards.castShadow = false; cards.receiveShadow = true; hc.add(cards);
      }
      if (st === 'ponytail') { const t = M(new THREE.SphereGeometry(1, 16, 12), base, hc, 0, -0.03 * s, -0.135 * s); t.scale.set(0.04 * s, 0.13 * s, 0.04 * s); t.rotation.x = 0.4; }
      if (st === 'bun') M(new THREE.SphereGeometry(0.048 * s, 16, 12), base, hc, 0, 0.085 * s, -0.085 * s);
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
    // hipShift [x, z]: pelvis moved over the standing leg (metres for a 1.65 m model)
    this.fromShift = (this.hipsShift || [0, 0]).slice();
    this.targetShift = (pose?.hipShift || [0, 0]).map(v => v * this.s / (1 / 1.745 * 1.65));
    this.blend = instant ? 1 : 0;
  }

  update(t, dt, camPos) {
    const j = this.j;
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / 0.45);
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    for (const n of JOINTS) j[n].quaternion.slerpQuaternions(this.fromQ[n] || this.restQ[n], this.poseQ[n] || this.restQ[n], k);
    this.hipsDrop = lerp(this.fromDrop || 0, this.targetDrop || 0, k);
    j.hips.position.y = this.rest.hipY - this.hipsDrop;
    this.hipsShift = [0, 1].map(i => lerp(this.fromShift?.[i] || 0, this.targetShift?.[i] || 0, k));
    j.hips.position.x = this.hipsShift[0]; j.hips.position.z = this.hipsShift[1];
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
    this.k = k;
    if (this.solver && this.solve !== false) { this.solver.solve(this.pose, k, { seatH: this.seatH, walking: this.walking, props: this.props, ground: this.groundAt }); for (const p of this.props || []) this.solver.placeProp(p); if (this.drape) this.drape(this); }
    // eyes
    for (const e of this.eyes) {
      if (this.gaze === 'camera' && camPos) {
        const inv = tmpM.copy(this.headCenter.matrixWorld).invert();
        const lp = tmpV.copy(camPos).applyMatrix4(inv);
        e.g.rotation.set(clamp(-Math.atan2(lp.y - e.g.position.y, lp.z), -0.35, 0.35), clamp(Math.atan2(lp.x - e.g.position.x, lp.z), -0.5, 0.5), 0);
      } else e.g.rotation.set(0.1, this.gaze === 'away' ? 0.45 : 0, 0);
      const mode = this.eyesMode || 'auto', blink = mode === 'closed' || (mode === 'auto' && this.pose?.expr?.eyes === 'closed') || (t % 4.3) < 0.12;
      e.lid.rotation.x = blink ? 1.25 : -0.25;
      e.lash.visible = !blink;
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
