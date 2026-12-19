// Wardrobe: the model's own clothes, plus outfits built one reviewed photo at a time (photolib.js). Garments are
// tailored onto the model's own skeleton so they follow every pose: tops, sleeves and trousers are shells grown
// from the body skin, skirts and áo dài panels are tubes skinned to the hips and thighs. Hats and props are rigid.
import * as THREE from 'three';
import { PHOTO_OUTFITS } from './photolib.js';

export const OUTFITS = [
  { id: 'goc', name: 'Đồ gốc của mẫu', desc: 'Trang phục đi kèm mẫu', swatch: [] },
  ...PHOTO_OUTFITS,
];
export const HATS = { none: 'Không đội', khanvan: 'Khăn vấn (mấn)' };

// ------------------------------------------------------------------ fabric textures
const texCache = new Map();
function fabric(kind, c1, c2) {
  const key = kind + c1 + c2; if (texCache.has(key)) return texCache.get(key);
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
  const A = new THREE.Color(c1), B = new THREE.Color(c2 || c1);
  // canvas pixels are sRGB: read the colours back out of three's linear working space
  const css = (c, k = 1) => { const t = {}; c.getRGB(t, THREE.SRGBColorSpace); return `rgb(${Math.round(Math.min(1, t.r * k) * 255)},${Math.round(Math.min(1, t.g * k) * 255)},${Math.round(Math.min(1, t.b * k) * 255)})`; };
  g.fillStyle = css(A); g.fillRect(0, 0, S, S);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (kind === 'denim') {
    for (let i = -S; i < S * 2; i += 3) { g.strokeStyle = `rgba(255,255,255,${0.05 + rnd() * 0.06})`; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + S, S); g.stroke(); }
    for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,30'},${rnd() * 0.12})`; g.fillRect(rnd() * S, rnd() * S, 2, 1); }
  } else if (kind === 'knit') {
    for (let x = 0; x < S; x += 16) { const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, css(A, 0.86)); gr.addColorStop(0.5, css(A, 1.04)); gr.addColorStop(1, css(A, 0.86)); g.fillStyle = gr; g.fillRect(x, 0, 16, S); }
    for (let y = 0; y < S; y += 8) for (let x = 0; x < S; x += 16) { g.strokeStyle = 'rgba(0,0,0,0.07)'; g.beginPath(); g.moveTo(x + 2, y); g.lineTo(x + 8, y + 6); g.lineTo(x + 14, y); g.stroke(); }
  } else if (kind === 'floral') {
    const accents = [B, new THREE.Color('#f3efe6'), new THREE.Color('#d9674f')];
    for (let i = 0; i < 70; i++) {
      const x = rnd() * S, y = rnd() * S, r = 4 + rnd() * 4, c = accents[i % 3];
      g.fillStyle = css(c); for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.5, 0, 7); g.fill(); }
      g.fillStyle = '#f2cf5b'; g.beginPath(); g.arc(x, y, r * 0.28, 0, 7); g.fill();
      g.strokeStyle = 'rgba(90,120,70,0.6)'; g.beginPath(); g.arc(x + r * 1.4, y + r, r * 0.7, 0, 1.6); g.stroke();
    }
  } else if (kind === 'jacquard') {
    // silk with flowers woven in the same colour: a faint sheen and slightly lighter blossoms and leaves
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1); }
    for (let i = 0; i < 16; i++) {
      const x = rnd() * S, y = rnd() * S, r = 7 + rnd() * 6;
      g.fillStyle = css(B, 1); g.globalAlpha = 0.55;
      for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + rnd(); g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.45, r * 0.3, a, 0, 7); g.fill(); }
      g.beginPath(); g.ellipse(x + r * 1.5, y + r * 0.8, r * 0.5, r * 0.2, 0.6, 0, 7); g.fill();
      g.globalAlpha = 1;
    }
  } else {
    // plain weave with a faint thread texture
    for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${rnd() * 0.05})`; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1); }
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  texCache.set(key, t); return t;
}

// ------------------------------------------------------------------ geometry helpers (root space at rest)
// Snapshot of a skin mesh in its rest pose, taken when the model loads: vertex positions in root space, each
// bone's rest skinning matrix (bind space → mesh space) and root → mesh space. Rigs whose rest pose differs from
// their bind pose (Rocketbox: bound in a T-pose, resting in an A-pose) need this to cut and place garments.
export function captureRest(mesh, root) {
  root.updateMatrixWorld(true); mesh.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert(), g = mesh.geometry, n = g.attributes.position.count;
  const P = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { mesh.getVertexPosition(i, v); v.applyMatrix4(mesh.matrixWorld).applyMatrix4(invRoot); P.set([v.x, v.y, v.z], i * 3); }
  const sk = mesh.skeleton;
  const A = sk.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(mesh.bindMatrixInverse, b.matrixWorld).multiply(sk.boneInverses[i]).multiply(mesh.bindMatrix));
  return { P, A, rootToLocal: mesh.matrixWorld.clone().invert().multiply(root.matrixWorld) };
}
// root-space rest point → bind-space position for a vertex with the given skin weights
function toBind(R, p, idx, w) {
  const S = new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), e = S.elements;
  for (let k = 0; k < idx.length; k++) { if (!w[k]) continue; const a = R.rest.A[idx[k]].elements; for (let i = 0; i < 16; i++) e[i] += a[i] * w[k]; }
  return p.clone().applyMatrix4(R.rest.rootToLocal).applyMatrix4(S.invert());
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function restSkin(R) {
  if (R._rest) return R._rest;
  const n = R.skin.geometry.attributes.position.count, part = new Array(n);
  for (let i = 0; i < n; i++) { const l = R.label(R.skin, i); part[i] = l ? l.part : null; }
  return (R._rest = { P: R.rest.P, part, n });
}
// extent of the given body parts in a horizontal band: centre and half sizes
function bandExtent(R, parts, y, h) {
  const { P, part, n } = restSkin(R); const set = new Set(parts);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, c = 0;
  for (let i = 0; i < n; i++) { if (!set.has(part[i])) continue; const py = P[i * 3 + 1]; if (Math.abs(py - y) > h) continue; const px = P[i * 3], pz = P[i * 3 + 2]; x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); c++; }
  return c ? { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2, z0, z1, x0, x1 } : null;
}
function landmarks(R) {
  if (R._lm) return R._lm;
  const B = R.body.B, sc = R.body.height / 1.65, p = (n) => B[n]?.pos.clone();
  const hips = p('hips'), neck = p('neck'), chest = p('chest');
  const thigh = p('thighL') || hips.clone().add(new THREE.Vector3(0.09 * sc, -0.05 * sc, 0));
  return (R._lm = {
    sc, hips, neck, chest, thigh,
    waistY: hips.y + 0.075 * sc, crotchY: thigh.y - 0.06 * sc,
    kneeY: (p('shinL') || thigh.clone().setY(thigh.y - 0.42 * sc)).y,
    ankleY: (p('footL') || thigh.clone().setY(0.08 * sc)).y,
    shoulderY: (p('upperArmL') || chest.clone().setY(chest.y + 0.12 * sc)).y,
    arm: ['L', 'R'].map(s => ({ s, a: p('upperArm' + s), w: p('hand' + s) })),
  });
}
const armT = (L, pt, side) => { const A = L.arm.find(a => a.s === side); if (!A?.a || !A?.w) return 0; const d = A.w.clone().sub(A.a); return pt.clone().sub(A.a).dot(d) / d.lengthSq(); };

// Smooth vertex normals of the rest-pose body in root space, shared across UV seams so shells do not crack there.
function restNormals(R, idx) {
  if (R._restN) return R._restN;
  const { P, n } = restSkin(R), N = new Float32Array(n * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t], j = idx[t + 1], k = idx[t + 2];
    a.fromArray(P, i * 3); b.fromArray(P, j * 3).sub(a); c.fromArray(P, k * 3).sub(a); b.cross(c);
    for (const v of [i, j, k]) { N[v * 3] += b.x; N[v * 3 + 1] += b.y; N[v * 3 + 2] += b.z; }
  }
  const key = (i) => `${Math.round(P[i * 3] * 5000)},${Math.round(P[i * 3 + 1] * 5000)},${Math.round(P[i * 3 + 2] * 5000)}`;
  const weld = new Map();
  for (let i = 0; i < n; i++) { const k = key(i), w = weld.get(k); if (w) { w[0] += N[i * 3]; w[1] += N[i * 3 + 1]; w[2] += N[i * 3 + 2]; } else weld.set(k, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]); }
  for (let i = 0; i < n; i++) { const w = weld.get(key(i)), l = Math.hypot(w[0], w[1], w[2]) || 1; N[i * 3] = w[0] / l; N[i * 3 + 1] = w[1] / l; N[i * 3 + 2] = w[2] / l; }
  return (R._restN = N);
}
// Grow a shell garment from the body skin: vertices whose part is listed and pass keep(), pushed out by thick (+extra)
function shell(R, parts, keep, thick, extra, mat) {
  const src = R.skin, g = src.geometry, { P, part, n } = restSkin(R);
  const set = new Set(parts), map = new Int32Array(n).fill(-1); let m = 0;
  const pt = new THREE.Vector3();
  for (let i = 0; i < n; i++) { if (!set.has(part[i])) continue; pt.fromArray(P, i * 3); if (keep && !keep(pt, part[i])) continue; map[i] = m++; }
  const idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
  const tris = []; for (let t = 0; t < idx.length; t += 3) { const a = map[idx[t]], b = map[idx[t + 1]], c = map[idx[t + 2]]; if (a >= 0 && b >= 0 && c >= 0) tris.push(a, b, c); }
  if (!tris.length) return null;
  const N = restNormals(R, idx);
  const pos = new Float32Array(m * 3), uv = new Float32Array(m * 2), si = new Uint16Array(m * 4), sw = new Float32Array(m * 4);
  const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, v = new THREE.Vector3(), ki = [0, 0, 0, 0], kw = [0, 0, 0, 0];
  const L = landmarks(R);
  for (let i = 0; i < n; i++) {
    const j = map[i]; if (j < 0) continue;
    pt.fromArray(P, i * 3);
    // push out along the rest-pose normal in metres, then back through this vertex's own skinning into bind space:
    // correct whatever units or armature scale the file was exported with
    const off = thick + (extra ? extra(pt, part[i]) : 0);
    for (let k = 0; k < 4; k++) { ki[k] = SI.getComponent(i, k); kw[k] = SW.getComponent(i, k); }
    elbowBlend(R, L, pt, part[i], ki, kw);
    for (let k = 0; k < 4; k++) { si[j * 4 + k] = ki[k]; sw[j * 4 + k] = kw[k]; }
    v.copy(toBind(R, new THREE.Vector3(P[i * 3] + N[i * 3] * off, P[i * 3 + 1] + N[i * 3 + 1] * off, P[i * 3 + 2] + N[i * 3 + 2] * off), ki, kw));
    pos.set([v.x, v.y, v.z], j * 3);
    // fabric coordinates in metres: around and along the arm for sleeves, around the body elsewhere
    const side = /L$/.test(part[i]) ? 'L' : 'R';
    if (/Arm|shoulder/.test(part[i]) && L.arm[0].a) {
      // around and along the arm's own axis (arms rest in a T or an A depending on the rig)
      const A = L.arm.find(a => a.s === side), d = A.w.clone().sub(A.a).normalize(), r = pt.clone().sub(A.a), t = r.dot(d);
      r.addScaledVector(d, -t); const e1 = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize(), e2 = new THREE.Vector3().crossVectors(d, e1);
      uv.set([Math.atan2(r.dot(e2), r.dot(e1)) * 0.045 / 0.12, t / 0.12], j * 2);
    }
    else uv.set([Math.atan2(pt.x - L.hips.x, pt.z - L.hips.z) * 0.14 / 0.12, pt.y / 0.12], j * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(tris); geo.computeVertexNormals();
  return skinned(R, geo, mat);
}
// Inside a bent elbow. The skin hands over from the upper arm to the forearm within a centimetre or two of the
// joint. A shell standing off the skin turns that into a sharp crease that cuts through itself and shows facets.
// On the inner side of the elbow (the front of the arm at rest, where it folds), blend the two bones over a wider
// band so the sleeve bends in a smooth curve. The outer side keeps the skin's weights and stays over the elbow.
function elbowBlend(R, L, pt, part, ki, kw) {
  if (part !== 'upperArmL' && part !== 'upperArmR' && part !== 'foreArmL' && part !== 'foreArmR') return;
  const S = part.slice(-1), A = L.arm.find(a => a.s === S), E = R.body.B['foreArm' + S]?.pos; if (!A?.a || !A?.w || !E) return;
  const bones = R.skin.skeleton.bones, bu = bones.indexOf(R.skinBone('upperArm' + S)), bf = bones.indexOf(R.skinBone('foreArm' + S)); if (bu < 0 || bf < 0) return;
  const W = 0.05 * L.sc, ax = A.w.clone().sub(A.a).normalize(), r = pt.clone().sub(E), d = r.dot(ax); if (Math.abs(d) > W * 1.2) return;
  r.addScaledVector(ax, -d); if (r.lengthSq() < 1e-10) return;
  const fwd = new THREE.Vector3(0, 0, 1).addScaledVector(ax, -ax.z).normalize(), amt = sstep(-0.15, 0.6, r.normalize().dot(fwd)) * (1 - sstep(W, W * 1.2, Math.abs(d)));
  if (amt <= 0) return;
  const w = new Map(); for (let k = 0; k < 4; k++) if (kw[k]) w.set(ki[k], (w.get(ki[k]) || 0) + kw[k]);
  const tot = (w.get(bu) || 0) + (w.get(bf) || 0); if (tot < 0.5) return;
  const cur = (w.get(bf) || 0) / tot, f = cur + (sstep(-W, W, d) - cur) * amt;
  w.set(bu, tot * (1 - f)); w.set(bf, tot * f);
  const top = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, e) => a + e[1], 0);
  for (let k = 0; k < 4; k++) { ki[k] = top[k] ? top[k][0] : 0; kw[k] = top[k] ? top[k][1] / sum : 0; }
}
// A tube skinned to the hips that hands over to the thighs further down: skirts and áo dài panels.
// rows: [{ y, rx, zf, zb }], arc: [a0, a1] range of the ring (full ring = [0, 2π])
function tube(R, rows, { arc = [0, Math.PI * 2], seg = 48, pleats = 0, legFrom = 0.08 } = {}, mat) {
  const src = R.skin, bi = (n) => Math.max(0, src.skeleton.bones.indexOf(R.skinBone(n)));
  const H = bi('hips'), TL = bi('thighL'), TR = bi('thighR');
  const L = landmarks(R);
  const full = Math.abs(arc[1] - arc[0] - Math.PI * 2) < 1e-6, cols = full ? seg : seg + 1;
  const M = rows.length, pos = [], uv = [], si = [], sw = [], v = new THREE.Vector3();
  for (let r = 0; r < M; r++) {
    const R0 = rows[r], j = r / (M - 1), legW = sstep(legFrom, 0.75, j) * 0.92;
    for (let c = 0; c < cols; c++) {
      const a = arc[0] + (arc[1] - arc[0]) * c / seg;
      const pl = pleats ? 1 + 0.045 * Math.sin(a * pleats) * sstep(0.05, 0.4, j) : 1;
      const x = L.hips.x + Math.sin(a) * R0.rx * pl, z = Math.cos(a) > 0 ? R0.cz + Math.cos(a) * R0.zf * pl : R0.cz + Math.cos(a) * R0.zb * pl;
      const left = THREE.MathUtils.clamp(0.5 + 0.5 * Math.sin(a) * 1.7, 0, 1), w = [1 - legW, legW * left, legW * (1 - left)];
      v.copy(toBind(R, new THREE.Vector3(x, R0.y, z), [H, TL, TR], w)); pos.push(v.x, v.y, v.z);
      uv.push(a * 0.16 / 0.12, R0.y / 0.12);
      si.push(H, TL, TR, 0); sw.push(w[0], w[1], w[2], 0);
    }
  }
  const idx = [];
  for (let r = 0; r < M - 1; r++) for (let c = 0; c < seg; c++) { const a = r * cols + c, b = r * cols + (c + 1) % cols, d = (r + 1) * cols + c, e = (r + 1) * cols + (c + 1) % cols; idx.push(a, d, b, b, d, e); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(idx); geo.computeVertexNormals();
  return skinned(R, geo, mat, true);
}
// rows of a skirt from the waist to the hem, always clear of hips and legs
function skirtRows(R, topY, hemY, flare, { hang = false } = {}) {
  const L = landmarks(R), rows = [], M = 14, sc = L.sc;
  const top = bandExtent(R, ['hips', 'spine'], topY, 0.02 * sc) || { cx: L.hips.x, cz: L.hips.z, rx: 0.15 * sc, z0: L.hips.z - 0.1 * sc, z1: L.hips.z + 0.1 * sc };
  let maxF = 0, maxB = 0, maxX = 0;
  for (let r = 0; r < M; r++) {
    const j = r / (M - 1), y = topY + (hemY - topY) * j;
    const e = bandExtent(R, ['hips', 'thighL', 'thighR', 'shinL', 'shinR'], y, 0.03 * sc);
    const want = 1 + flare * sstep(0, 1, j);
    let rx = top.rx * want + 0.008 * sc, zf = (top.z1 - top.cz) * want + 0.01 * sc, zb = (top.cz - top.z0) * want + 0.01 * sc;
    if (e) { rx = Math.max(rx, (Math.max(e.x1 - L.hips.x, L.hips.x - e.x0)) + 0.02 * sc); zf = Math.max(zf, e.z1 - top.cz + 0.025 * sc); zb = Math.max(zb, top.cz - e.z0 + 0.025 * sc); }
    // fabric hangs from the widest point rather than following the legs back in
    if (hang) { maxF = Math.max(maxF, zf); maxB = Math.max(maxB, zb); maxX = Math.max(maxX, rx); zf = Math.max(zf, maxF); zb = Math.max(zb, maxB); rx = Math.max(rx, maxX * 0.97); }
    rows.push({ y, rx, zf, zb, cz: top.cz });
  }
  return rows;
}
function skinned(R, geo, mat, doubleSided) {
  const src = R.skin;
  const m = new THREE.SkinnedMesh(geo, mat(doubleSided));
  if (Array.isArray(m.material)) { const c = geo.index.count; geo.clearGroups(); m.material.forEach((_, i) => geo.addGroup(0, c, i)); }
  m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
  m.bindMode = src.bindMode; m.bind(src.skeleton, src.bindMatrix);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.raycast = () => {};
  m.userData.garment = true;
  src.parent.add(m);
  return m;
}

// Áo dài panels on a seated model, as cloth. Each panel is a grid of particles hanging from its own skinned top
// row at the waist (Verlet integration, gravity, stretch/shear/bend constraints). It collides with the legs and
// hips (capsules from the posed skeleton) and rests on whatever is under it: the scene's groundAt (set on the
// model) plus the seat. A new pose lays the panel out roughly (the front over the lap, down the shins and on down
// the steps; the back spread out back and to the side over the steps) and lets it settle; after that a couple of
// steps a frame keep it hanging as the body breathes.
const UPV = new THREE.Vector3(0, 1, 0);
function drapePanels(model, panels, total, clothes) {
  const COLS = 17, ROWS = 30, N = COLS * ROWS, DY = total / (ROWS - 1);
  const mk = (src) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const uv = new Float32Array(N * 2), idx = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { uv[(r * COLS + c) * 2] = c / (COLS - 1) * 2.5; uv[(r * COLS + c) * 2 + 1] = r / (ROWS - 1) * total / 0.12; }
    for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) { const a = r * COLS + c, b = a + 1, d = a + COLS, e = d + 1; idx.push(a, d, b, b, d, e); }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, src.material); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.raycast = () => {}; m.visible = false; m.userData.garment = true;
    model.root.add(m); return m;
  };
  const front = mk(panels[0]), back = mk(panels[1]);
  const top = (mesh) => { const out = [], v = new THREE.Vector3(); for (let c = 0; c < COLS; c++) { mesh.getVertexPosition(c, v); out.push(v.clone().applyMatrix4(mesh.matrixWorld)); } return out; };
  const len = (path) => { let s = 0; for (let i = 1; i < path.length; i++) s += path[i].distanceTo(path[i - 1]); return s; };
  // carry on from the end of a path along dir: fall onto what is below, climb a riser, else slide along the surface
  const march = (path, dir, ground, st) => {
    let cur = path[path.length - 1].clone(), s = len(path);
    for (let guard = 0; s < total + st && guard < 500; guard++) {
      const here = ground(cur.x, cur.z), ahead = cur.clone().addScaledVector(dir, st), g = ground(ahead.x, ahead.z);
      if (solid && solid(ahead.x, ahead.z)) { dir = dir.clone().addScaledVector(dir, -1).add(new THREE.Vector3(-dir.z, 0, dir.x)).normalize(); continue; }
      // climb a riser in front until on top of it; fall when clear of everything below; else move on, a step
      // past an edge first, then down
      let nxt;
      if (g > cur.y + 0.004) nxt = cur.clone().setY(Math.min(g, cur.y + st));
      else if (cur.y > Math.max(here, g) + st * 0.6) nxt = cur.clone().setY(Math.max(here, g, cur.y - st));
      else nxt = ahead.setY(Math.max(g, Math.min(cur.y, here)));
      s += nxt.distanceTo(cur); path.push(nxt); cur = nxt;
    }
  };
  const sample = (path, t) => { let s = 0; for (let i = 1; i < path.length; i++) { const d = path[i].distanceTo(path[i - 1]); if (s + d >= t || i === path.length - 1) { const k = d > 1e-6 ? Math.min(1, (t - s) / d) : 0; return { p: path[i - 1].clone().lerp(path[i], k), T: path[i].clone().sub(path[i - 1]).normalize() }; } s += d; } return { p: path[0].clone(), T: new THREE.Vector3(0, -1, 0) }; };
  // a first guess of the panel's shape along a path: each row a straight line across, turning with the path
  const layout = (row0, path, across0, widen, ground, turn = true, caps = null) => {
    const P = new Float32Array(N * 3), w0 = row0[0].distanceTo(row0[COLS - 1]); let A = across0.clone();
    for (let r = 0; r < ROWS; r++) {
      const { p, T } = sample(path, r * DY), Th = new THREE.Vector3(T.x, 0, T.z);
      if (turn && Th.lengthSq() > 0.25) { const a = new THREE.Vector3().crossVectors(UPV, Th).normalize(); A = a.dot(A) < 0 ? a.negate() : a; }
      const w = w0 + widen * r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const v = r === 0 ? row0[c] : p.clone().addScaledVector(A, (c / (COLS - 1) * 2 - 1) * w / 2);
        if (r && caps) for (const cp of caps) {
          const t = THREE.MathUtils.clamp(v.clone().sub(cp.a).dot(cp.d) / cp.l2, 0, 1), on = cp.a.clone().addScaledVector(cp.d, t), e = v.clone().sub(on), cr = cp.ra + (cp.rb - cp.ra) * t + 0.004;
          if (e.length() < cr) v.copy(on.addScaledVector(e.lengthSq() > 1e-10 ? e.normalize() : UPV, cr));
        }
        if (r) v.y = Math.max(v.y, ground(v.x, v.z) + 0.006);
        P.set([v.x, v.y, v.z], (r * COLS + c) * 3);
      }
    }
    return P;
  };
  // ---- cloth
  const cloth = (widen, shear) => ({ p: null, q: null, cons: null, widen, shear, key: '' });
  const C = [cloth(0.16, 0.6), cloth(0.26, 0.15)];
  const constraints = (cl, w0, sc) => {
    const cons = [], id = (r, c) => r * COLS + c, wAt = (r) => (w0 + cl.widen * sc * r / (ROWS - 1)) / (COLS - 1);
    const add = (a, b, L, k) => cons.push(a, b, L, k);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const h = wAt(r);
      if (c + 1 < COLS) add(id(r, c), id(r, c + 1), h, 1);
      if (r + 1 < ROWS) add(id(r, c), id(r + 1, c), DY, 1);
      if (r + 1 < ROWS && c + 1 < COLS) { add(id(r, c), id(r + 1, c + 1), Math.hypot(h, DY), cl.shear); add(id(r, c + 1), id(r + 1, c), Math.hypot(h, DY), cl.shear); }
      if (c + 2 < COLS) add(id(r, c), id(r, c + 2), 2 * h, 0.12);
      if (r + 2 < ROWS) add(id(r, c), id(r + 2, c), 2 * DY, 0.12);
    }
    return Float32Array.from(cons);
  };
  const G = 9.8 / 3600, _a = new THREE.Vector3(), _b = new THREE.Vector3();
  let solid = null, boxes = [];
  const rest = { sig: null, calm: 0 };
  const step = (cl, row0, caps, ground, iters) => {
    const p = cl.p, q = cl.q, s0 = p.slice(), touch = cl.touch ||= new Uint8Array(N), capN = cl.capN ||= new Float32Array(N * 3), push = cl.push ||= new Float32Array(N);
    push.fill(0);
    for (let i = COLS; i < N; i++) { const o = i * 3; for (let k = 0; k < 3; k++) { const v = p[o + k], d = (v - q[o + k]) * 0.97; q[o + k] = v; p[o + k] = v + d; } p[o + 1] -= G; }
    for (let it = 0; it < iters; it++) {
      const cs = cl.cons;
      for (let j = 0; j < cs.length; j += 4) {
        const a = cs[j] * 3, b = cs[j + 1] * 3, L = cs[j + 2], k = cs[j + 3];
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const wa = a < COLS * 3 ? 0 : 1, wb = b < COLS * 3 ? 0 : 1, wsum = wa + wb; if (!wsum) continue;
        const f = (d - L) / d * k / wsum;
        p[a] += dx * f * wa; p[a + 1] += dy * f * wa; p[a + 2] += dz * f * wa;
        p[b] -= dx * f * wb; p[b + 1] -= dy * f * wb; p[b + 2] -= dz * f * wb;
      }
      for (let i = COLS; i < N; i++) {
        const o = i * 3; _a.set(p[o], p[o + 1], p[o + 2]);
        // out of the legs and hips
        for (const cp of caps) {
          _b.subVectors(_a, cp.a); const t = THREE.MathUtils.clamp(_b.dot(cp.d) / cp.l2, 0, 1);
          _b.copy(cp.a).addScaledVector(cp.d, t); const ex = _a.x - _b.x, ey = _a.y - _b.y, ez = _a.z - _b.z, dd = Math.sqrt(ex * ex + ey * ey + ez * ez), cr = cp.ra + (cp.rb - cp.ra) * t;
          if (dd < cr && dd > 1e-6) { const s = cr / dd; _a.set(_b.x + ex * s, _b.y + ey * s, _b.z + ez * s); push[i] += cr - dd; capN[o] = ex / dd; capN[o + 1] = ey / dd; capN[o + 2] = ez / dd; }
        }
        // under what she holds on her lap (an open book), never through it: out the underside of its covers
        for (const bx of boxes) {
          _b.copy(_a).applyMatrix4(bx.inv); const ax = Math.abs(_b.x);
          if (ax < bx.W && Math.abs(_b.z) < bx.H) { const lo = bx.lo + ax * bx.t; if (_b.y > lo && _b.y < bx.hi + ax * bx.t) { _b.y = lo; _a.copy(_b).applyMatrix4(bx.M); } }
        }
        // on top of the ground, steps and seat, held there by friction
        let g = ground(_a.x, _a.z) + 0.005;
        // a step's riser is a wall, not a floor: only a particle that comes down onto the ground is held up by it; one
        // carried sideways into ground above where it was at the start of the step goes back instead of being lifted
        // onto the step (lifted, pulled off the edge, falling, lifted again: the back panel over the steps shook)
        if (_a.y < g && s0[o + 1] < g - 0.003) { _a.x = s0[o]; _a.z = s0[o + 2]; g = ground(_a.x, _a.z) + 0.005; }
        if (_a.y <= g) { _a.y = g; touch[i] = 1; } else if (_a.y > g + 0.01) touch[i] = 0;
        if (solid && solid(_a.x, _a.z)) { _a.x = s0[o]; _a.z = s0[o + 2]; }
        p[o] = _a.x; p[o + 1] = _a.y; p[o + 2] = _a.z;
      }
    }
    // silk on the silk trousers over her thighs and shins: Coulomb friction. A particle pressed onto a leg does not
    // move along it while the pull along the surface is less than μ times how hard it was pressed in this step (how
    // far the leg pushed it back out); past that it slides, slowed. Without it the front panel slides off a lap that
    // slopes a little (one knee lower) and its weight, once part hangs beside the thigh, drags the rest after it
    for (let i = COLS; i < N; i++) if (push[i] > 0 && !touch[i]) {
      const o = i * 3, nx = capN[o], ny = capN[o + 1], nz = capN[o + 2];
      const dx = p[o] - s0[o], dy = p[o + 1] - s0[o + 1], dz = p[o + 2] - s0[o + 2], dn = dx * nx + dy * ny + dz * nz;
      const tx = dx - nx * dn, ty = dy - ny * dn, tz = dz - nz * dn, tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const keep = tl <= 0.8 * push[i] ? 0 : 1 - 0.55 * push[i] / tl;
      p[o] = s0[o] + nx * dn + tx * keep; p[o + 1] = s0[o + 1] + ny * dn + ty * keep; p[o + 2] = s0[o + 2] + nz * dn + tz * keep;
    }
    // silk lying on stone does not slide: a particle on the ground keeps most of where it was
    for (let i = COLS; i < N; i++) if (touch[i]) { const o = i * 3; p[o] = s0[o] + (p[o] - s0[o]) * 0.12; p[o + 2] = s0[o + 2] + (p[o + 2] - s0[o + 2]) * 0.12; q[o] = p[o]; q[o + 2] = p[o + 2]; }
    for (let c = 0; c < COLS; c++) { p.set([row0[c].x, row0[c].y, row0[c].z], c * 3); q.set([row0[c].x, row0[c].y, row0[c].z], c * 3); }
  };
  const show = (mesh, P) => {
    const pos = mesh.geometry.attributes.position, inv = mesh.parent.matrixWorld.clone().invert(), v = new THREE.Vector3();
    for (let i = 0; i < N; i++) { v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(inv); pos.setXYZ(i, v.x, v.y, v.z); }
    pos.needsUpdate = true; mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingSphere();
  };
  const update = (m) => {
    // laid out once she is fully seated: while a new pose blends in (0.45 s) the panels stay skinned to her, so the
    // cloth settles on the body it will rest on, not on one still half standing
    const drv = m.driver || m, S = m.solver, seated = !!(drv.pose?.seat && drv.seatH != null && S && (drv.blend ?? 1) >= 1);
    for (const p of panels) p.visible = !seated;
    front.visible = back.visible = seated;
    if (!seated) { C[0].key = C[1].key = ''; return; }
    const sc = S.sc, root = S.rig.root; root.updateMatrixWorld(true);
    const floorY = root.getWorldPosition(new THREE.Vector3()).y, seatY = floorY + drv.seatH;
    const left = S.rootDir(new THREE.Vector3(1, 0, 0)); left.y = 0; left.normalize();
    const fwd = new THREE.Vector3().crossVectors(left, UPV).normalize();
    const W = (n) => S.bone(n).getWorldPosition(new THREE.Vector3());
    const pelvis = W('hips');
    solid = m.solidAt || null;
    // the open book on her lap, in its own frame (outfits.js makeProp: x across the spread, the halves rising in a
    // shallow V, y out of the pages): the panel stays a few millimetres under the covers
    boxes = [];
    for (const pr of m.props || []) {
      const o = pr.obj, bw = o.userData.edge, bh = o.userData.pageH; if (!pr.at || !bw || !bh) continue;
      o.updateMatrixWorld(true);
      boxes.push({ M: o.matrixWorld.clone(), inv: o.matrixWorld.clone().invert(), W: bw + 0.008 * sc, H: bh / 2 + 0.008 * sc, lo: -0.01 * sc, hi: 0.02 * sc, t: Math.tan(0.12) });
    }
    const ground = (x, z) => {
      let g = m.groundAt ? m.groundAt(x, z) : floorY;
      const dx = x - pelvis.x, dz = z - pelvis.z, along = dx * fwd.x + dz * fwd.z, across = dx * left.x + dz * left.z;
      if (along > -0.32 * sc && along < 0.1 * sc && Math.abs(across) < 0.3 * sc) g = Math.max(g, seatY);
      return Math.max(g, floorY);
    };
    // the legs and hips as capsules, fuller than the body by the trousers under the panels: wide silk legs that
    // flare toward the ankle (clothes(part, t): how far they stand off the skin, t from the joint down the bone)
    const P = S.body.parts, caps = [];
    const capBy = {}, cap = (a, b, ra, rb = ra, name) => { const d = b.clone().sub(a), c = { a, d, l2: Math.max(d.lengthSq(), 1e-8), ra, rb }; caps.push(c); if (name) capBy[name] = c; };
    for (const s of ['L', 'R']) {
      const rt = (P['thigh' + s]?.radius || 0.07 * sc) * 1.1, rs = (P['shin' + s]?.radius || 0.045 * sc) * 1.1;
      if (clothes) { cap(W('thigh' + s), W('shin' + s), rt + clothes('thigh', 0), rt + clothes('thigh', 1), 'thigh' + s); cap(W('shin' + s), W('foot' + s), rs + clothes('shin', 0), rs + clothes('shin', 1), 'shin' + s); }
      else { cap(W('thigh' + s), W('shin' + s), rt + 0.018 * sc, undefined, 'thigh' + s); cap(W('shin' + s), W('foot' + s), rs + 0.016 * sc, undefined, 'shin' + s); }
      // the foot (in its clog) from the ankle to just past the toes: the hem falls over the feet, not through them
      const fp = P['foot' + s], fb = S.bone('foot' + s);
      if (fp?.samples && fb) {
        const ank = W('foot' + s); let tip = null, far = -1;
        for (const q of fp.samples) { const w = q.clone().applyMatrix4(fb.matrixWorld), d = w.distanceTo(ank); if (d > far) { far = d; tip = w; } }
        if (tip) { tip.add(tip.clone().sub(ank).setLength(0.01 * sc)); cap(ank, tip, 0.045 * sc, 0.028 * sc); }
      }
    }
    const hl = W('thighL'), hr = W('thighR');
    cap(hl.clone().addScaledVector(fwd, -0.03 * sc), hr.clone().addScaledVector(fwd, -0.03 * sc), 0.12 * sc);
    const rp = root.getWorldPosition(new THREE.Vector3()), key = [drv.pose?.id, drv.seatH, rp.x.toFixed(2), rp.y.toFixed(2), rp.z.toFixed(2), root.rotation.y.toFixed(2)].join();
    const st = 0.02 * sc;
    // front: waist → along the tops of the thighs → over the knees → down the shins → on down the steps
    const tf = top(panels[0]);
    if (C[0].key !== key) {
      const pf = [tf[(COLS - 1) / 2]];
      // the path is laid outside the leg capsules the cloth collides with (they are as full as the trousers), so it
      // starts clear of them: started inside, the capsules throw it out every which way, and some of it into the gap
      // between the legs, where it twists. Over the lap: above the higher thigh's capsule; then over the knees and
      // down in front of the shins by a capsule's radius from both bones
      const axis = (a, b, f) => W(a).lerp(W(b), f), capAt = (n, f) => capBy[n].ra + (capBy[n].rb - capBy[n].ra) * f, air = 0.015 * sc;
      for (const f of [0.15, 0.4, 0.65, 0.88, 1.0]) { const a = axis('thighL', 'shinL', f), b = axis('thighR', 'shinR', f); pf.push(a.clone().add(b).multiplyScalar(0.5).setY(Math.max(a.y + capAt('thighL', f), b.y + capAt('thighR', f)) + air)); }
      const knee = pf[pf.length - 1];
      for (const f of [0.25, 0.55, 0.85]) { const a = axis('shinL', 'footL', f), b = axis('shinR', 'footR', f), q = a.clone().add(b).multiplyScalar(0.5).addScaledVector(fwd, Math.max(capAt('shinL', f), capAt('shinR', f)) + air); if (q.y < pf[pf.length - 1].y) pf.push(q); }
      if (pf[pf.length - 1] === knee) pf.push(knee.clone().addScaledVector(fwd, 0.05 * sc).addScaledVector(UPV, -0.035 * sc));
      march(pf, fwd, ground, st);
      C[0].p = layout(tf, pf, left, C[0].widen * sc, ground, true, caps); C[0].q = C[0].p.slice(); C[0].touch = null; C[0].cons = constraints(C[0], tf[0].distanceTo(tf[COLS - 1]), sc);
    }
    // back: waist → round the seat of the hips → onto the seat → spread out back and to her left, up over the
    // steps there (lying on them, never through them or through a wall)
    const tb = top(panels[1]);
    if (C[1].key !== key) {
      const b0 = tb[(COLS - 1) / 2], pb = [b0];
      pb.push(b0.clone().addScaledVector(fwd, -0.06 * sc).setY(THREE.MathUtils.lerp(b0.y, seatY, 0.6)));
      pb.push(b0.clone().addScaledVector(fwd, -0.07 * sc).setY(seatY + 0.008));
      march(pb, fwd.clone().negate().add(left).normalize(), ground, st);
      C[1].p = layout(tb, pb, left.clone().negate(), C[1].widen * sc, ground, false); C[1].q = C[1].p.slice(); C[1].touch = null; C[1].cons = constraints(C[1], tb[0].distanceTo(tb[COLS - 1]), sc);
    }
    // a new pose settles at once; after that the cloth keeps up with whatever it hangs from or lies on (the waist,
    // the legs, the book), and once all of that has kept still for a while it rests: a cloth on a stair heightfield
    // never quite stops by itself, a particle on a step's edge now and then slips over it
    const sig = [...tf, ...tb]; for (const cp of caps) sig.push(cp.a, cp.a.clone().add(cp.d)); for (const bx of boxes) sig.push(new THREE.Vector3().setFromMatrixPosition(bx.M), new THREE.Vector3(1, 0, 0).applyMatrix4(bx.M));
    let moved = !rest.sig || rest.sig.length !== sig.length; if (!moved) for (let i = 0; i < sig.length && !moved; i++) moved = sig[i].distanceTo(rest.sig[i]) > 0.0005;
    if (moved) { rest.sig = sig.map(v => v.clone()); rest.calm = 0; } else rest.calm++;
    for (const [cl, row0] of [[C[0], tf], [C[1], tb]]) {
      const n = cl.key === key ? (rest.calm > 150 ? 0 : 2) : 160;
      if (cl.key !== key) rest.calm = 0;
      for (let i = 0; i < n; i++) step(cl, row0, caps, ground, 8);
      cl.key = key;
    }
    show(front, C[0].p); show(back, C[1].p);
  };
  return { front, back, update };
}
// ------------------------------------------------------------------ materials
function materialFor(R, tex, { rough = 0.85 } = {}) {
  return (doubleSided) => {
    const side = doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    if (R.toon) {
      // keep the anime look: the model's own MToon cloth material with our fabric
      try {
        const base = R.toon.clone(); base.map = tex; if ('shadeMultiplyTexture' in base) base.shadeMultiplyTexture = tex;
        if (base.color) base.color.set(1, 1, 1); if (base.shadeColorFactor) base.shadeColorFactor.set(0.78, 0.76, 0.8);
        if ('normalMap' in base) base.normalMap = null;
        base.side = side;
        if (R.toonOutline) { const o = R.toonOutline.clone(); o.map = tex; return [base, o]; }
        return base;
      } catch (e) { /* fall through */ }
    }
    return new THREE.MeshStandardMaterial({ map: tex, roughness: rough, side, envMapIntensity: 0.6 });
  };
}

// ------------------------------------------------------------------ outfits
export function dressModel(model, spec) {
  if (!model) return;
  clearGarments(model);
  const id = spec?.id || 'goc';
  if (model.wardrobe) dressSkinned(model, model.wardrobe(), id, spec);
  else if (model.setParams && !model.params.real && !model.params.anime) dressProcedural(model, id, spec);
  setHat(model, spec?.hat ?? 'none');
}
function clearGarments(model) {
  model.drape = null;
  if (model.solver) model.solver.lapAvoid = model.solver.lapPad = null;
  setShoes(model, 'none');
  for (const m of model.garments || []) { m.parent?.remove(m); m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => x.dispose()); }
  model.garments = [];
  const W = model.wardrobe?.(); if (W) for (const h of W.hide) h.visible = true;
}
function dressSkinned(model, R, id, spec) {
  if (id === 'goc') return;
  // 'custom': pieces chosen from what the person in a reference photo wears (recreate.js readOutfit)
  const def = id === 'custom' ? { colors: spec.colors } : OUTFITS.find(o => o.id === id) || (id === 'aodai' ? { build: 'aodai', colors: spec?.colors || ['#eeeeee', '#eeeeee'] } : null); if (!def) return;
  const [c1, c2] = spec?.colors || def.colors, cloth = def.fabric || 'plain';
  const L = landmarks(R), sc = L.sc, add = (m) => { if (m) model.garments.push(m); };
  const over = R.hide.length ? 0 : 0.006; // no clothes to hide: cover the ones that are there
  const TORSO = ['chest', 'spine', 'hips', 'neck', 'shoulderL', 'shoulderR'], ARMS = ['upperArmL', 'upperArmR', 'foreArmL', 'foreArmR'];
  const LEGS = ['hips', 'thighL', 'thighR', 'shinL', 'shinR'];
  const front = (p) => p.z > L.chest.z;
  // top: neckline, sleeve length (0..1 of shoulder→wrist), hem height, thickness, puff
  const top = (o, mat) => shell(R, [...TORSO, ...ARMS], (p, part) => {
    if (/Arm/.test(part)) { const t = armT(L, p, part.slice(-1)); return o.band ? t > o.band[0] && t < o.band[1] : t <= o.sleeve; }
    if (/shoulder/.test(part)) return o.neck !== 'off' && o.neck !== 'tube';
    if (p.y < o.hem) return false;
    if (part === 'neck') return o.neck === 'mandarin' && p.y < L.neck.y + 0.045 * sc;
    const ny = L.neck.y;
    if (o.neck === 'round') return !(p.y > ny - 0.012 * sc && front(p));
    if (o.neck === 'square') return !(front(p) && p.y > ny - 0.085 * sc && Math.abs(p.x - L.hips.x) < 0.085 * sc) && p.y < ny + 0.005;
    if (o.neck === 'off') return p.y < L.shoulderY - 0.035 * sc;
    if (o.neck === 'tube') return p.y < L.chest.y + 0.05 * sc;
    if (o.neck === 'collarOpen') return p.y < ny + 0.01 && !(front(p) && Math.abs(p.x - L.hips.x) < 0.04 * sc && p.y < L.chest.y + 0.09 * sc);
    return p.y < ny + 0.01;
  }, (o.thick + over) * sc, (p, part) => (o.puff && /upperArm/.test(part) ? o.puff * sc * Math.sin(Math.PI * THREE.MathUtils.clamp((armT(L, p, part.slice(-1)) - (o.band?.[0] ?? 0.02)) / ((o.band?.[1] ?? o.sleeve) - (o.band?.[0] ?? 0.02)), 0, 1)) : 0), mat);
  const pants = (o, mat) => shell(R, LEGS, (p, part) => (part === 'hips' ? p.y < L.waistY + 0.01 * sc : p.y > o.hem), (o.thick + over) * sc,
    (p, part) => (part === 'hips' ? 0 : o.wide * sc * sstep(L.crotchY, L.ankleY, p.y)), mat);
  const skirt = (o, mat) => tube(R, skirtRows(R, o.top, o.hem, o.flare, { hang: o.hang }), { pleats: o.pleats }, mat);
  const safety = () => shell(R, LEGS, (p, part) => (part === 'hips' ? p.y < L.waistY : p.y > L.crotchY - 0.05 * sc), 0.003 * sc, null, materialFor(R, fabric('plain', '#2a2a30')));
  const M = (kind, a, b, opt) => materialFor(R, fabric(kind, a, b), opt);
  const W = R.hide;
  const hideTop = () => W.filter(h => h.userData.slot === 'top').forEach(h => (h.visible = false));
  const hideBottom = () => W.filter(h => h.userData.slot === 'bottom').forEach(h => (h.visible = false));
  const knee = L.kneeY, mini = L.crotchY - 0.13 * sc;
  switch (def.build || id) {
    case 'aodai': {
      hideTop(); hideBottom();
      add(top({ neck: 'mandarin', sleeve: 1, hem: L.waistY - 0.035 * sc, thick: 0.006 }, M(cloth, c1, c2)));
      const pantsMat = M('plain', def.pantsColor || (def.fabric ? c1 : c2)), hem = L.ankleY + 0.015 * sc;
      add(pants({ hem, thick: 0.007, wide: 0.05 }, pantsMat));
      // the wide silk legs fall on past the ankle and cover the back half of the foot
      for (const S of ['L', 'R']) add(legHem(R, S, hem, L.ankleY - 0.05 * sc, 0.007 + over + 0.05, pantsMat));
      setShoes(model, def.shoes || 'guoc', def.shoeColor || '#f0a3b6');
      // front and back panels from the waist to the ankle, open at the sides
      const rows = skirtRows(R, L.waistY - 0.01 * sc, L.ankleY + 0.03 * sc, 0.12, { hang: true });
      const panels = [[-0.95, 0.95], [Math.PI - 0.95, Math.PI + 0.95]].map(([a0, a1]) => tube(R, rows.map(r => ({ ...r, zf: r.zf + 0.006 * sc, zb: r.zb + 0.006 * sc })), { arc: [a0, a1], seg: 16, legFrom: 0.15 }, M(cloth, c1, c2)));
      panels.forEach(add);
      // seated, the panels are laid out as cloth instead: over the lap and down from the knees, and onto the seat behind
      // how far the trousers (above) stand off the skin down each leg, plus the panel lying on them
      const legY = (part, t) => (part === 'thigh' ? L.thigh.y + (L.kneeY - L.thigh.y) * t : L.kneeY + (L.ankleY - L.kneeY) * t);
      const clothes = (part, t) => (0.007 + over) * sc + 0.05 * sc * sstep(L.crotchY, L.ankleY, legY(part, t)) + 0.006 * sc;
      const d = drapePanels(model, panels, (L.waistY - L.ankleY) * 1.02, clothes); add(d.front); add(d.back); model.drape = d.update;
      if (model.solver) model.solver.lapPad = clothes;
      // the front panel's top edge is sewn on at the waist and cannot move: a book on the lap keeps clear of it
      if (model.solver) model.solver.lapAvoid = () => { const out = [], v = new THREE.Vector3(), p = panels[0], n = p.geometry.attributes.position.count / 14; p.updateMatrixWorld(); for (let c = 0; c < n; c++) { p.getVertexPosition(c, v); out.push(v.clone().applyMatrix4(p.matrixWorld)); } return out; };
      break;
    }
    case 'custom': {
      const o = spec.custom; hideTop(); hideBottom();
      const hemY = { mini, knee: knee - 0.04 * sc, midi: knee - 0.2 * sc, ankle: L.ankleY + 0.05 * sc }[o.len] ?? knee;
      const skirtish = o.dress || o.bottom === 'skirt';
      if (skirtish) add(safety());
      // a model whose own clothes are part of its body mesh cannot lose them: a low neckline would show them
      const neck = !R.hide.length && (o.neck === 'tube' || o.neck === 'off') ? 'round' : o.neck;
      add(top({ neck, sleeve: o.sleeve, hem: skirtish || o.bottom !== 'shorts' ? L.waistY - 0.035 * sc : L.waistY - 0.02 * sc, thick: 0.007 }, M('plain', c1)));
      if (skirtish) add(skirt({ top: L.waistY + 0.005 * sc, hem: hemY, flare: o.len === 'ankle' ? 0.45 : o.len === 'mini' ? 0.2 : 0.3, hang: o.len !== 'mini' }, M('plain', o.dress ? c1 : c2)));
      else add(pants({ hem: o.bottom === 'shorts' ? L.crotchY - 0.12 * sc : L.ankleY + 0.02 * sc, thick: 0.008, wide: o.bottom === 'shorts' ? 0.01 : 0.02 }, M(o.denim ? 'denim' : 'plain', c2)));
      break;
    }
  }
}
// A trouser leg carried on below its shell hem: a loose tube on the shin bone from a little above the hem (covering
// the shell's ragged edge) down to toY, flaring a touch. off: how far the shell stands off the skin at the hem.
function legHem(R, S, hemY, toY, off, mat) {
  const L = landmarks(R), sc = L.sc, e = bandExtent(R, ['shin' + S], hemY + 0.01 * sc, 0.012 * sc); if (!e) return null;
  const bone = Math.max(0, R.skin.skeleton.bones.indexOf(R.skinBone('shin' + S))); if (!bone && !R.skinBone('shin' + S)) return null;
  const top = hemY + 0.03 * sc, rows = 7, seg = 36, pos = [], uv = [], si = [], sw = [];
  for (let r = 0; r < rows; r++) {
    const j = r / (rows - 1), y = top + (toY - top) * j, k = 1 + 0.08 * j * j;
    const rx = (e.rx + off * sc + 0.003 * sc) * k, rz = (e.rz + off * sc + 0.003 * sc) * k;
    for (let c = 0; c <= seg; c++) {
      const a = c / seg * Math.PI * 2, v = toBind(R, new THREE.Vector3(e.cx + Math.sin(a) * rx, y, e.cz + Math.cos(a) * rz), [bone], [1]);
      pos.push(v.x, v.y, v.z); uv.push(a * 0.16 / 0.12, y / 0.12); si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0);
    }
  }
  const idx = []; for (let r = 0; r < rows - 1; r++) for (let c = 0; c < seg; c++) { const a = r * (seg + 1) + c, d = a + seg + 1; idx.push(a, d, a + 1, a + 1, d, d + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(idx); geo.computeVertexNormals();
  return skinned(R, geo, mat, true);
}
// Guốc: a flat lacquered wooden sole shaped to each bare foot and one wide strap over the forefoot, carried by the
// foot bone. The sole's underside is given to the pose solver as part of the foot, so the model stands and plants
// her feet on the clogs rather than through them.
export function setShoes(model, kind, color) {
  for (const h of model.shoes || []) h.parent?.remove(h);
  model.shoes = null;
  if (model.solver) model.solver.extraSupport = null;
  if (!kind || kind === 'none' || !model.solver || !model.wardrobe) return;
  const R = model.wardrobe(), body = model.solver.body, { P, part, n } = restSkin(R), sc = body.height / 1.65;
  const soleMat = new THREE.MeshStandardMaterial({ color: '#e796aa', roughness: 0.38 }), strapMat = new THREE.MeshStandardMaterial({ map: fabric('plain', color || '#f0a3b6'), roughness: 0.75 });
  const T = 0.02 * sc, extra = {};
  model.shoes = [];
  for (const S of ['L', 'R']) {
    const fb = model.solver.bone('foot' + S), B = body.B['foot' + S]; if (!fb || !B) continue;
    // the bare foot at rest in root space: sole height, heel-to-toe, and its width along the way
    const pts = []; let y0 = Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) if (part[i] === 'foot' + S) { const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; pts.push(p); y0 = Math.min(y0, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
    if (pts.length < 50) continue;
    const len = z1 - z0, low = pts.filter(p => p[1] < y0 + 0.035 * sc);
    const widthAt = (z) => { let a = Infinity, b = -Infinity; for (const p of low) if (Math.abs(p[2] - z) < 0.012 * sc) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); } return a < b ? [a, b] : null; };
    // outline: half-widths every 10% of the length plus a little margin, rounded at heel and toe
    const N = 10, side = [];
    for (let k = 0; k <= N; k++) { const z = z0 + len * (0.02 + 0.96 * k / N), w = widthAt(z); if (w) side.push([z, w[0] - 0.004 * sc, w[1] + 0.004 * sc]); }
    if (side.length < 4) continue;
    const shape = new THREE.Shape(), outline = [];
    const zh = z0 - 0.006 * sc, zt = z1 + 0.008 * sc;
    outline.push([(side[0][1] + side[0][2]) / 2, zh]);
    for (const [z, , b] of side) outline.push([b, z]);
    outline.push([(side[side.length - 1][1] + side[side.length - 1][2]) / 2, zt]);
    for (let k = side.length - 1; k >= 0; k--) outline.push([side[k][1], side[k][0]]);
    const smooth = new THREE.SplineCurve(outline.map(([x, z]) => new THREE.Vector2(x, z))).getPoints(80);
    shape.setFromPoints(smooth);
    const g = new THREE.Group();
    // shape (x, z) extruded downward from just under the foot: rotate the extrusion axis onto −y
    const sole = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: true, bevelThickness: 0.002 * sc, bevelSize: 0.002 * sc, bevelSegments: 2, curveSegments: 4 });
    sole.rotateX(Math.PI / 2); sole.translate(0, y0 - 0.002 * sc, 0);
    g.add(new THREE.Mesh(sole, soleMat));
    // the strap: the forefoot's cross-section, widened by a few millimetres, as a band 3.5 cm wide
    const zs = z0 + len * 0.64, slice = pts.filter(p => Math.abs(p[2] - zs) < 0.01 * sc);
    if (slice.length > 10) {
      let cx = 0; for (const p of slice) cx += p[0]; cx /= slice.length;
      const BIN = 24, r = new Array(BIN + 1).fill(0);
      for (const p of slice) { const dx = p[0] - cx, dy = p[1] - y0; if (dy < 0) continue; const k = Math.round(Math.atan2(dy, dx) / Math.PI * BIN); if (k >= 0 && k <= BIN) r[k] = Math.max(r[k], Math.hypot(dx, dy)); }
      for (let k = 0; k <= BIN; k++) if (!r[k]) { let a = k - 1, b = k + 1; while (a >= 0 && !r[a]) a--; while (b <= BIN && !r[b]) b++; r[k] = a >= 0 && b <= BIN ? (r[a] + r[b]) / 2 : a >= 0 ? r[a] : r[b] || 0.03 * sc; }
      const sm = r.map((_, k) => (r[Math.max(0, k - 1)] + 2 * r[k] + r[Math.min(BIN, k + 1)]) / 4);
      const arc = (o) => sm.map((v, k) => { const t = k / BIN * Math.PI; return new THREE.Vector2(cx + Math.cos(t) * (v + o), y0 + Math.sin(t) * (v + o)); });
      const outer = arc(0.006 * sc), inner = arc(0.003 * sc).reverse();
      const st = new THREE.Shape([...outer, ...inner]);
      const strap = new THREE.ExtrudeGeometry(st, { depth: 0.035 * sc, bevelEnabled: false, curveSegments: 2 });
      strap.translate(0, -0.002 * sc, zs - 0.0175 * sc);
      g.add(new THREE.Mesh(strap, strapMat));
    }
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.raycast = () => {}; } });
    // carried by the foot bone: rest root space → foot-local
    const holder = new THREE.Group(); B.inv.decompose(holder.position, holder.quaternion, holder.scale);
    holder.add(g); fb.add(holder); model.shoes.push(holder);
    // the underside, for the solver: outline points at the bottom of the sole, in the foot bone's frame
    extra['foot' + S] = smooth.filter((_, k) => k % 4 === 0).map(v => new THREE.Vector3(v.x, y0 - 0.002 * sc - T - 0.002 * sc, v.y).applyMatrix4(B.inv));
  }
  model.solver.extraSupport = extra;
}
// ------------------------------------------------------------------ a face from a photo
// The head of the skin mesh, re-skinned as a thin unlit layer textured with the reference photo: uv and alpha
// per skin vertex come from projecting the posed model into the original camera (main.js). It lies 1.5 mm out
// along the rest normal and is drawn over the skin, fading at its edges.
export function faceDecal(model, { uv, alpha, texture, scale = 1, color = null, lift = 0.0015, key = 'faceDecal' }) {
  clearFace(model, key);
  const R = model.wardrobe?.(); if (!R) return null;
  const src = R.skin, g = src.geometry, { P, n } = restSkin(R);
  const idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
  const N = restNormals(R, idx), map = new Int32Array(n).fill(-1);
  let m = 0; const tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (!(alpha[a] > 0 || alpha[b] > 0 || alpha[c] > 0) || (uv && (!isFinite(uv[a * 2]) || !isFinite(uv[b * 2]) || !isFinite(uv[c * 2])))) continue;
    for (const v of [a, b, c]) if (map[v] < 0) map[v] = m++;
    tris.push(map[a], map[b], map[c]);
  }
  if (!tris.length) return null;
  const pos = new Float32Array(m * 3), uvs = new Float32Array(m * 2), col = new Float32Array(m * 4), si = new Uint16Array(m * 4), sw = new Float32Array(m * 4);
  const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, ki = [0, 0, 0, 0], kw = [0, 0, 0, 0], v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const j = map[i]; if (j < 0) continue;
    for (let k = 0; k < 4; k++) { ki[k] = si[j * 4 + k] = SI.getComponent(i, k); kw[k] = sw[j * 4 + k] = SW.getComponent(i, k); }
    v.copy(toBind(R, new THREE.Vector3(P[i * 3] + N[i * 3] * lift, P[i * 3 + 1] + N[i * 3 + 1] * lift, P[i * 3 + 2] + N[i * 3 + 2] * lift), ki, kw));
    pos.set([v.x, v.y, v.z], j * 3); if (uv) uvs.set([uv[i * 2], uv[i * 2 + 1]], j * 2); col.set([1, 1, 1, Math.max(0, alpha[i])], j * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(tris); geo.computeVertexNormals();
  // the photo layer is unlit (its light is in the picture); a plain colour layer (hair) takes the scene's light
  const mat = color ? new THREE.MeshStandardMaterial({ color, roughness: 0.55, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    : new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(scale, scale, scale), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false });
  const mesh = skinned(R, geo, () => mat);
  mesh.castShadow = false; mesh.userData.faceDecal = true; mesh.renderOrder = color ? 1 : 2;
  return (model[key] = mesh);
}
export function clearFace(model, key) {
  for (const k of key ? [key] : ['faceDecal', 'hairDecal']) {
    const m = model?.[k]; if (!m) continue;
    m.parent?.remove(m); m.geometry.dispose(); m.material.dispose();
    model[k] = null;
  }
}
// school tie: a strip down the shirt front, skinned to the chest
// The procedural models already know these garments: map each outfit onto their parameters.
function dressProcedural(model, id, spec) {
  const base = model._baseParams ||= JSON.parse(JSON.stringify(model.params));
  if (id === 'goc') { if (JSON.stringify(model.params) !== JSON.stringify(base)) model.setParams(base); return; }
  const def = id === 'custom' ? { colors: spec.colors } : OUTFITS.find(o => o.id === id) || { build: id, colors: spec?.colors || ['#eeeeee', '#eeeeee'] }; const [c1, c2] = spec?.colors || def.colors;
  const cu = spec?.custom;
  const T = { custom: cu && [cu.dress ? 'dress' : cu.sleeve === 0 ? 'tank' : 'tshirt', cu.dress || cu.bottom === 'skirt' ? 'skirt' : 'pants'], aodai: ['aodai', 'pants'] }[def.build || id]; if (!T) return;
  const p = JSON.parse(JSON.stringify(base));
  p.top = { type: T[0], color: c1 }; p.bottom = { type: T[1], color: def.pantsColor || (T[0] === 'dress' ? c1 : c2) };
  model.setParams(p);
}

// ------------------------------------------------------------------ hats and hand props (rigid)
// Hats are fitted over the model's own hair: the hat sits as low as it can without any hair poking through.
export function setHat(model, kind, color) {
  if (model.hat) { model.hat.parent?.remove(model.hat); model.hat = null; }
  if (!kind || kind === 'none' || !model.solver) return;
  const body = model.solver.body, B = body.B.head, head = model.solver.bone('head'), cloud = body.headCloud;
  if (!B || !head || !cloud?.length) return;
  const sc = body.height / 1.65, cx = B.pos.x, cz = B.pos.z - 0.01 * sc;
  let topY = -Infinity; for (const p of cloud) topY = Math.max(topY, p.y);
  const rad = (p) => Math.hypot(p.x - cx, p.z - cz);
  const g = new THREE.Group(); let base = new THREE.Vector3(cx, topY, cz);
  if (kind === 'khanvan') {
    // khăn vấn / mấn as worn in the reference: a wide padded satin band over the top of the head a little behind
    // the hairline, running down behind the ears to the nape, the bun showing behind it. The band lies in a plane
    // tipped about 60° back from level; the head is measured in that plane and the band made oval to fit
    const tilt = 60 * Math.PI / 180, a = 0.012 * sc, b = 0.03 * sc;
    let minY = Infinity; for (const p of cloud) minY = Math.min(minY, p.y);
    const C = new THREE.Vector3(cx, (topY + minY) / 2, cz - 0.022 * sc);
    const n = new THREE.Vector3(0, Math.cos(tilt), -Math.sin(tilt)), u = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    let rx = 0.06 * sc, top = 0.07 * sc, bot = 0.05 * sc;
    for (const p of cloud) { const d = p.clone().sub(C); if (Math.abs(d.dot(n)) > 0.012 * sc) continue; rx = Math.max(rx, Math.abs(d.x)); top = Math.max(top, d.dot(u)); bot = Math.max(bot, -d.dot(u)); }
    bot = Math.min(bot, 0.1 * sc);
    const ru = (top + bot) / 2, R0 = (rx + ru) / 2 + a;
    const prof = []; for (let k = 0; k <= 24; k++) { const t = -Math.PI / 2 + k / 24 * Math.PI * 2; prof.push(new THREE.Vector2(R0 + Math.cos(t) * a, Math.sin(t) * b)); }
    const band = new THREE.Mesh(new THREE.LatheGeometry(prof, 80), new THREE.MeshStandardMaterial({ map: fabric('plain', color || '#f2b8c8'), roughness: 0.42 }));
    band.scale.set((rx + a) / R0, 1, (ru + a) / R0); g.add(band);
    base = C.clone().addScaledVector(u, (top - bot) / 2);
    g.rotation.x = -tilt;
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.raycast = () => {}; } });
  // carried by the head bone: rest root space → head-local, undoing the bone's rest rotation and scale
  const holder = new THREE.Group();
  holder.position.copy(base.applyMatrix4(B.inv)); holder.quaternion.copy(B.q.clone().invert()); holder.scale.setScalar(1 / B.s);
  holder.add(g); head.add(holder); model.hat = holder;
}
// props for a pose: [{ hand: 'L'|'R' | at: 'lap', item: 'openBook' }], children of the model root
export function setProps(model, list) {
  for (const p of model.props || []) p.obj.parent?.remove(p.obj);
  model.props = [];
  if (!list?.length || !model.solver) return;
  const sc = model.solver.body.height / 1.65;
  for (const it of list) { const obj = makeProp(it.item, sc, it); model.root.add(obj); model.props.push({ hand: it.hand, at: it.at, along: it.along, lift: it.lift, tilt: it.tilt, obj }); }
}
// hand props: built in their own frame (y = up/along the stems, z = away from the palm) and placed every frame
export function makeProp(kind, sc, opts = {}) {
  const g = new THREE.Group(); g.userData.kind = kind;
  if (kind === 'openBook') {
    // open book read on the lap: x across the spread, y out of the pages, z up the page; pages in a shallow V
    const pageW = 0.145 * sc, pageH = 0.21 * sc, cover = new THREE.MeshStandardMaterial({ color: '#7a4a3a', roughness: 0.6 }), paper = new THREE.MeshStandardMaterial({ color: '#f3ede0', roughness: 0.9 });
    for (const s of [1, -1]) {
      const side = new THREE.Group(); side.rotation.z = s * 0.12; g.add(side);
      const pg = new THREE.Mesh(new THREE.BoxGeometry(pageW, 0.012 * sc, pageH), paper); pg.position.set(s * pageW / 2, 0.004 * sc, 0); side.add(pg);
      const cv = new THREE.Mesh(new THREE.BoxGeometry(pageW + 0.006 * sc, 0.004 * sc, pageH + 0.008 * sc), cover); cv.position.set(s * (pageW / 2 + 0.003 * sc), -0.004 * sc, 0); side.add(cv);
    }
    g.userData.edge = pageW + 0.004 * sc; g.userData.pageH = pageH;
    // a page caught mid-turn: hinged at the spine, rising off the left-hand page and curling over at its edge.
    // It peels up from the corner the hand holds (opts.held: 0 = the lower corner, near the reader, 1 = the upper
    // one) while the rest of the edge lags behind
    const N = 10, Z = 8, held = opts.held ?? 0.25, row = (w) => {
      const pts = [new THREE.Vector2(0, 0.011 * sc)], a1 = 118 - 70 * Math.abs(w - held);
      for (let i = 0; i < N; i++) { const a = (24 + (a1 - 24) * ((i + 0.5) / N) ** 1.6) * Math.PI / 180, q = pts[i]; pts.push(new THREE.Vector2(q.x + Math.cos(a) * pageW / N, q.y + Math.sin(a) * pageW / N)); }
      return pts;
    };
    const pp = [], ix = [];
    for (let j = 0; j <= Z; j++) { const w = j / Z, z = -pageH / 2 + w * pageH; for (const q of row(w)) pp.push(q.x, q.y, z); }
    for (let j = 0; j < Z; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, c = a + N + 1; ix.push(a, c, a + 1, a + 1, c, c + 1); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); pg.setIndex(ix); pg.computeVertexNormals();
    g.add(new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: '#fbf8f0', roughness: 0.85, side: THREE.DoubleSide, emissive: '#fff4dc', emissiveIntensity: 0.22 })));
    const hr = row(held), tip = hr[N], dir = tip.clone().sub(hr[N - 1]).normalize();
    // where the hand holds it: on the back of the page (the side facing out once lifted) a couple of cm in from the
    // edge, the palm against the paper
    g.userData.turn = { tip: new THREE.Vector3(tip.x - dir.x * 0.022 * sc, tip.y - dir.y * 0.022 * sc, -pageH / 2 + held * pageH), dir: new THREE.Vector3(dir.y, -dir.x, 0) };
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.raycast = () => {}; } });
  return g;
}
