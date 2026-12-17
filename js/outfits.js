// Wardrobe: outfits taken from Vietnamese photo-posing guides (Bách Hóa Xanh "45+ cách tạo dáng chụp ảnh"):
// white áo dài with nón lá, puff-sleeve and slip dresses, sweater with a pleated skirt, crop top with jeans,
// school uniform, denim jacket with a skirt, a long-sleeved floral maxi dress. Garments are tailored onto the
// model's own skeleton so they follow every pose: tops, sleeves and trousers are shells grown from the body
// skin, skirts and áo dài panels are tubes skinned to the hips and thighs. Hats and hand props are rigid.
import * as THREE from 'three';

export const OUTFITS = [
  { id: 'goc', name: 'Đồ gốc của mẫu', desc: 'Trang phục đi kèm mẫu', swatch: [] },
  { id: 'aodai', name: 'Áo dài', desc: 'Áo dài cổ cao, quần lụa ống rộng; hợp nón lá, bó hoa', colors: ['#f6f3ec', '#f6f3ec'], hat: 'nonla' },
  { id: 'vayphong', name: 'Váy trắng tay phồng', desc: 'Cổ vuông, tay phồng, dáng ngắn', colors: ['#fbfaf6', '#fbfaf6'] },
  { id: 'vayhaiday', name: 'Váy hai dây', desc: 'Váy cúp ngực dài qua gối, màu cam đất', colors: ['#ef8a62', '#ef8a62'] },
  { id: 'lenxeply', name: 'Áo len + chân váy xếp ly', desc: 'Áo len trắng, chân váy xếp ly dài', colors: ['#efe9df', '#1f2026'] },
  { id: 'cropjeans', name: 'Áo trễ vai + quần jean', desc: 'Áo croptop trễ vai, quần jean ống suông', colors: ['#f8f6f1', '#7f9cc0'] },
  { id: 'dongphuc', name: 'Đồng phục học sinh', desc: 'Sơ mi trắng, cà vạt, chân váy xếp ly', colors: ['#ffffff', '#202840'] },
  { id: 'jeanvay', name: 'Áo khoác jean + chân váy', desc: 'Áo phông trắng, khoác jean, chân váy ngắn', colors: ['#6d8fbd', '#c9d3e6'] },
  { id: 'vayhoa', name: 'Váy hoa dài tay', desc: 'Váy maxi hoa nhí, tay dài', colors: ['#2a2622', '#e9a24a'] },
];
export const HATS = { none: 'Không đội', nonla: 'Nón lá', straw: 'Mũ cói', flower: 'Hoa cài tóc' };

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
  } else if (kind === 'straw') {
    for (let y = 0; y < S; y += 6) for (let x = 0; x < S; x += 6) { g.fillStyle = css(A, ((x + y) / 6) % 2 ? 0.9 : 1.06); g.fillRect(x, y, 6, 6); }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(80,50,10,${rnd() * 0.12})`; g.fillRect(rnd() * S, rnd() * S, 3, 1); }
  } else if (kind === 'nonla') {
    for (let r = 0; r < S; r += 9) { g.strokeStyle = 'rgba(110,80,30,0.35)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, r); g.lineTo(S, r); g.stroke(); }
    for (let x = 0; x < S; x += 4) { g.fillStyle = `rgba(255,250,230,${0.04 + rnd() * 0.08})`; g.fillRect(x, 0, 2, S); }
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
    for (let k = 0; k < 4; k++) { ki[k] = si[j * 4 + k] = SI.getComponent(i, k); kw[k] = sw[j * 4 + k] = SW.getComponent(i, k); }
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
  for (const m of model.garments || []) { m.parent?.remove(m); m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => x.dispose()); }
  model.garments = [];
  const W = model.wardrobe?.(); if (W) for (const h of W.hide) h.visible = true;
}
function dressSkinned(model, R, id, spec) {
  if (id === 'goc') return;
  // 'custom': pieces chosen from what the person in a reference photo wears (recreate.js readOutfit)
  const def = id === 'custom' ? { colors: spec.colors } : OUTFITS.find(o => o.id === id); if (!def) return;
  const [c1, c2] = spec?.colors || def.colors;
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
  switch (id) {
    case 'aodai': {
      hideTop(); hideBottom();
      add(top({ neck: 'mandarin', sleeve: 1, hem: L.waistY - 0.035 * sc, thick: 0.006 }, M('plain', c1)));
      add(pants({ hem: L.ankleY + 0.015 * sc, thick: 0.007, wide: 0.05 }, M('plain', c2)));
      // front and back panels from the waist to the ankle, open at the sides
      const rows = skirtRows(R, L.waistY - 0.01 * sc, L.ankleY + 0.03 * sc, 0.12, { hang: true });
      for (const [a0, a1] of [[-0.95, 0.95], [Math.PI - 0.95, Math.PI + 0.95]]) add(tube(R, rows.map(r => ({ ...r, zf: r.zf + 0.006 * sc, zb: r.zb + 0.006 * sc })), { arc: [a0, a1], seg: 16, legFrom: 0.15 }, M('plain', c1)));
      break;
    }
    case 'vayphong': hideTop(); hideBottom(); add(safety());
      add(top({ neck: 'square', sleeve: 0.24, hem: L.waistY - 0.04 * sc, thick: 0.006, puff: 0.03 }, M('plain', c1)));
      add(skirt({ top: L.waistY + 0.005 * sc, hem: mini + 0.02 * sc, flare: 0.25 }, M('plain', c1))); break;
    case 'vayhaiday': hideTop(); hideBottom(); add(safety());
      add(top({ neck: 'tube', sleeve: 0, hem: L.waistY - 0.04 * sc, thick: 0.006 }, M('plain', c1)));
      add(skirt({ top: L.waistY + 0.005 * sc, hem: knee - 0.1 * sc, flare: 0.45, hang: true }, M('plain', c1))); break;
    case 'lenxeply': hideTop(); hideBottom(); add(safety());
      add(top({ neck: 'round', sleeve: 1, hem: L.crotchY + 0.06 * sc, thick: 0.016 }, M('knit', c1)));
      add(skirt({ top: L.waistY - 0.03 * sc, hem: knee - 0.16 * sc, flare: 0.3, pleats: 30, hang: true }, M('plain', c2))); break;
    case 'cropjeans': hideTop(); hideBottom();
      add(top({ neck: 'off', band: [0.1, 0.32], hem: L.waistY + 0.07 * sc, thick: 0.007, puff: 0.022 }, M('plain', c1)));
      add(pants({ hem: L.ankleY + 0.02 * sc, thick: 0.008, wide: 0.022 }, M('denim', c2))); break;
    case 'dongphuc': hideTop(); hideBottom(); add(safety());
      add(top({ neck: 'round', sleeve: 0.26, hem: L.waistY - 0.04 * sc, thick: 0.007 }, M('plain', c1)));
      add(shell(R, ['neck', 'chest'], (p) => p.y > L.neck.y - 0.03 * sc && p.y < L.neck.y + 0.025 * sc, 0.013 * sc, null, M('plain', c1)));
      add(tie(R, M('plain', c2)));
      add(skirt({ top: L.waistY - 0.02 * sc, hem: knee - 0.12 * sc, flare: 0.3, pleats: 26, hang: true }, M('plain', c2))); break;
    case 'jeanvay': hideTop(); hideBottom(); add(safety());
      add(top({ neck: 'round', sleeve: 0.22, hem: L.waistY - 0.03 * sc, thick: 0.006 }, M('plain', '#f7f6f2')));
      add(top({ neck: 'collarOpen', sleeve: 0.97, hem: L.waistY - 0.06 * sc, thick: 0.02 }, M('denim', c1)));
      add(skirt({ top: L.waistY + 0.005 * sc, hem: mini, flare: 0.2 }, M('plain', c2))); break;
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
    case 'vayhoa': hideTop(); hideBottom(); add(safety());
      add(top({ neck: 'round', sleeve: 1, hem: L.waistY - 0.04 * sc, thick: 0.007 }, M('floral', c1, c2)));
      add(skirt({ top: L.waistY + 0.005 * sc, hem: L.ankleY + 0.06 * sc, flare: 0.6, hang: true }, M('floral', c1, c2))); break;
  }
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
function tie(R, mat) {
  const L = landmarks(R), sc = L.sc, src = R.skin;
  const chestI = Math.max(0, src.skeleton.bones.indexOf(R.skinBone('chest'))), spineI = Math.max(0, src.skeleton.bones.indexOf(R.skinBone('spine')));
  const pos = [], si = [], sw = [], uv = [], v = new THREE.Vector3(), N = 9;
  const y0 = L.neck.y - 0.03 * sc, y1 = L.waistY + 0.03 * sc;
  for (let k = 0; k < N; k++) {
    const t = k / (N - 1), y = y0 + (y1 - y0) * t;
    const e = bandExtent(R, ['chest', 'spine'], y, 0.02 * sc); const z = (e ? e.z1 : L.chest.z + 0.1 * sc) + 0.016 * sc;
    const w = (0.018 + 0.02 * sstep(0.1, 0.9, t)) * sc;
    for (const sx of [-1, 1]) { const b = y > L.chest.y - 0.05 * sc ? chestI : spineI; v.copy(toBind(R, new THREE.Vector3(L.hips.x + sx * w, y, z), [b], [1])); pos.push(v.x, v.y, v.z); uv.push(sx * 0.2, y / 0.12); si.push(b, 0, 0, 0); sw.push(1, 0, 0, 0); }
  }
  const idx = []; for (let k = 0; k < N - 1; k++) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); geo.setIndex(idx); geo.computeVertexNormals();
  return skinned(R, geo, mat, true);
}
// The procedural models already know these garments: map each outfit onto their parameters.
function dressProcedural(model, id, spec) {
  const base = model._baseParams ||= JSON.parse(JSON.stringify(model.params));
  if (id === 'goc') { if (JSON.stringify(model.params) !== JSON.stringify(base)) model.setParams(base); return; }
  const def = id === 'custom' ? { colors: spec.colors } : OUTFITS.find(o => o.id === id); const [c1, c2] = spec?.colors || def.colors;
  const cu = spec?.custom;
  const T = { custom: cu && [cu.dress ? 'dress' : cu.sleeve === 0 ? 'tank' : 'tshirt', cu.dress || cu.bottom === 'skirt' ? 'skirt' : 'pants'], aodai: ['aodai', 'pants'], vayphong: ['dress', 'skirt'], vayhaiday: ['dress', 'skirt'], lenxeply: ['shirt', 'skirt'], cropjeans: ['tank', 'pants'], dongphuc: ['shirt', 'skirt'], jeanvay: ['jacket', 'skirt'], vayhoa: ['dress', 'skirt'] }[id];
  const p = JSON.parse(JSON.stringify(base));
  p.top = { type: T[0], color: c1 }; p.bottom = { type: T[1], color: T[0] === 'dress' ? c1 : c2 };
  model.setParams(p);
}

// ------------------------------------------------------------------ hats and hand props (rigid)
// Hats are fitted over the model's own hair: the hat sits as low as it can without any hair poking through.
export function setHat(model, kind) {
  if (model.hat) { model.hat.parent?.remove(model.hat); model.hat = null; }
  if (!kind || kind === 'none' || !model.solver) return;
  const body = model.solver.body, B = body.B.head, head = model.solver.bone('head'), cloud = body.headCloud;
  if (!B || !head || !cloud?.length) return;
  const sc = body.height / 1.65, cx = B.pos.x, cz = B.pos.z - 0.01 * sc;
  let topY = -Infinity; for (const p of cloud) topY = Math.max(topY, p.y);
  const rad = (p) => Math.hypot(p.x - cx, p.z - cz);
  const g = new THREE.Group(); let base = new THREE.Vector3(cx, topY, cz);
  if (kind === 'nonla') {
    const Rb = 0.235 * sc, h = 0.135 * sc, rAt = (dy) => Rb * (1 - dy / h) - 0.006 * sc;
    let yb = topY - h;
    for (; yb < topY; yb += 0.004 * sc) { let ok = true; for (const p of cloud) { const dy = p.y - yb; if (dy > 0 && rad(p) > rAt(dy)) { ok = false; break; } } if (ok) break; }
    const prof = []; for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(Math.max(0.002, Rb * t * (1 + 0.04 * Math.sin(t * Math.PI))), h * (1 - t))); }
    g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 56), new THREE.MeshStandardMaterial({ map: fabric('nonla', '#e3cf9c'), roughness: 0.9, side: THREE.DoubleSide })));
    base.y = yb;
  } else if (kind === 'straw') {
    // crown wide enough for the hair near the top, brim at the crown's foot
    const hc = 0.1 * sc; let rc = 0.095 * sc;
    for (const p of cloud) if (p.y > topY - hc * 0.8) rc = Math.max(rc, rad(p) + 0.008 * sc);
    rc = Math.min(rc, 0.15 * sc);
    const mat = new THREE.MeshStandardMaterial({ map: fabric('straw', '#e4cf9e'), roughness: 0.95, side: THREE.DoubleSide });
    const brim = new THREE.Mesh(new THREE.RingGeometry(rc * 0.98, rc + 0.14 * sc, 56, 2), mat); brim.rotation.x = -Math.PI / 2; g.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(rc * 0.92, rc, hc, 40, 1, false), mat); crown.position.y = hc / 2; g.add(crown);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(rc + 0.002 * sc, rc + 0.002 * sc, 0.022 * sc, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#3a3a44', roughness: 0.7 })); band.position.y = 0.014 * sc; g.add(band);
    base.y = topY + 0.012 * sc - hc;
  } else if (kind === 'flower') {
    // a small cluster above the right temple, on the hair surface
    let side = null; for (const p of cloud) if (Math.abs(p.y - (topY - 0.075 * sc)) < 0.015 * sc && (!side || p.x < side.x)) side = p;
    base = side ? side.clone() : base.add(new THREE.Vector3(-0.09 * sc, -0.07 * sc, 0));
    const f = flower('#f39a6b', 0.03 * sc); g.add(f);
    const f2 = flower('#f7c46a', 0.024 * sc); f2.position.set(0.004 * sc, 0.03 * sc, -0.025 * sc); g.add(f2);
    g.rotation.z = Math.PI / 2;
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.raycast = () => {}; } });
  // carried by the head bone: rest root space → head-local, undoing the bone's rest rotation and scale
  const holder = new THREE.Group();
  holder.position.copy(base.applyMatrix4(B.inv)); holder.quaternion.copy(B.q.clone().invert()); holder.scale.setScalar(1 / B.s);
  if (kind !== 'flower') g.rotation.x = -0.08;
  holder.add(g); head.add(holder); model.hat = holder;
}
function flower(color, r) {
  const g = new THREE.Group();
  const pm = new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide });
  for (let k = 0; k < 6; k++) { const p = new THREE.Mesh(new THREE.SphereGeometry(r * 0.5, 10, 6), pm); p.scale.set(1, 0.35, 0.6); const a = k / 6 * Math.PI * 2; p.position.set(Math.cos(a) * r * 0.55, 0, Math.sin(a) * r * 0.55); p.rotation.y = -a; g.add(p); }
  const c = new THREE.Mesh(new THREE.SphereGeometry(r * 0.28, 10, 8), new THREE.MeshStandardMaterial({ color: '#f2c94c', roughness: 0.7 })); c.position.y = r * 0.08; g.add(c);
  return g;
}
// hand props for a pose: [{ hand: 'L'|'R', item: 'bouquet'|'book' }], children of the model root
export function setProps(model, list) {
  for (const p of model.props || []) p.obj.parent?.remove(p.obj);
  model.props = [];
  if (!list?.length || !model.solver) return;
  const sc = model.solver.body.height / 1.65;
  for (const it of list) { const obj = makeProp(it.item, sc); model.root.add(obj); model.props.push({ hand: it.hand, obj }); }
}
// hand props: built in their own frame (y = up/along the stems, z = away from the palm) and placed every frame
export function makeProp(kind, sc) {
  const g = new THREE.Group(); g.userData.kind = kind;
  if (kind === 'bouquet') {
    const stems = new THREE.Mesh(new THREE.CylinderGeometry(0.018 * sc, 0.012 * sc, 0.2 * sc, 10), new THREE.MeshStandardMaterial({ color: '#557a3c', roughness: 0.8 })); stems.position.y = -0.06 * sc; g.add(stems);
    const paper = new THREE.Mesh(new THREE.ConeGeometry(0.1 * sc, 0.24 * sc, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#f3ece0', roughness: 0.9, side: THREE.DoubleSide })); paper.rotation.x = Math.PI; paper.position.y = 0.06 * sc; g.add(paper);
    const cols = ['#b58ae0', '#f4f0ff', '#9b6fd0', '#f2b6d8', '#c9a6e8', '#ffffff'];
    let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) { const f = flower(cols[i % cols.length], (0.022 + rnd() * 0.01) * sc); const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.085 * sc; f.position.set(Math.cos(a) * r, 0.17 * sc + rnd() * 0.04 * sc - r * 0.3, Math.sin(a) * r); f.rotation.set((rnd() - 0.5) * 0.8, rnd() * 3, (rnd() - 0.5) * 0.8); g.add(f); }
  } else if (kind === 'book') {
    const cover = new THREE.MeshStandardMaterial({ color: '#c8402f', roughness: 0.6 }), pages = new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.9 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.16 * sc, 0.22 * sc, 0.028 * sc), [pages, cover, pages, pages, cover, cover]); b.position.y = 0.07 * sc; g.add(b);
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.raycast = () => {}; } });
  return g;
}
