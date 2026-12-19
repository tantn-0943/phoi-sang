// Contact-aware pose solving shared by every model type (procedural, Rocketbox, VRM). After a pose's joint
// angles are applied, the body is set down on the floor or the seat, feet are planted for sitting poses, hands
// are pulled onto the places a pose touches (chin, hair, waist, the other arm, knees, thighs) with two-bone IK,
// and free arms are pushed clear of the torso. All landmarks are measured from each model's own mesh at rest,
// so anime proportions, oversized clothes and realistic bodies land the same contacts.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
export const LIMB_CHILD = { upperArmL: 'foreArmL', foreArmL: 'handL', upperArmR: 'foreArmR', foreArmR: 'handR', thighL: 'shinL', shinL: 'footL', thighR: 'shinR', shinR: 'footR' };
const TORSO_PARTS = ['hips', 'spine', 'chest'];
const SUPPORT_ALL = ['hips', 'spine', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];
// sitting rests on the buttocks: pelvis plus the upper part of the thighs (thighs may slope down past a seat edge)
const SUPPORT_SIT = ['hips', 'spine', 'thighL~', 'thighR~'];
const RELAXED = 0.38; // finger curl of a relaxed hand

// rotate a bone so that its world orientation becomes q × (current world orientation)
function rotateWorld(bone, q) {
  bone.getWorldQuaternion(_q2); _q2.premultiply(q);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateMatrixWorld(true);
}
const wpos = (o, v = new THREE.Vector3()) => o.getWorldPosition(v);

// ------------------------------------------------------------------ measuring a body at rest
// rig: { root, bones: {canonical: Object3D}, meshes: [Mesh], label(mesh, i) → {part, acc} | null }
export function measureBody(rig) {
  rig.root.updateMatrixWorld(true);
  const invRoot = rig.root.matrixWorld.clone().invert();
  const cloud = {}; // part → [{p: Vector3 (root space), acc}]
  const v = new THREE.Vector3();
  for (const mesh of rig.meshes) {
    const pos = mesh.geometry?.attributes?.position; if (!pos) continue;
    const step = pos.count > 30000 ? 2 : 1;
    const toRoot = _m.multiplyMatrices(invRoot, mesh.matrixWorld).clone();
    for (let i = 0; i < pos.count; i += step) {
      const l = rig.label(mesh, i); if (!l) continue;
      if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v); else v.fromBufferAttribute(pos, i);
      v.applyMatrix4(toRoot);
      (cloud[l.part] ||= []).push({ p: v.clone(), acc: l.acc });
    }
  }
  const B = {};
  for (const [n, o] of Object.entries(rig.bones)) {
    if (!o) continue;
    const mw = _m.multiplyMatrices(invRoot, o.matrixWorld).clone();
    const q = new THREE.Quaternion(); mw.decompose(_a, q, _b);
    B[n] = { inv: mw.clone().invert(), q, pos: new THREE.Vector3().setFromMatrixPosition(mw), s: mw.getMaxScaleOnAxis() };
  }
  const local = (n, p) => p.clone().applyMatrix4(B[n].inv);
  const localDir = (n, d) => d.clone().applyQuaternion(B[n].q.clone().invert());
  const body = { B, parts: {}, lm: {}, height: 1.6, restLocal: {} };
  // palm normal at rest (T-pose rigs: palms down), and the hands' rest local rotation
  body.palm = {};
  for (const s of ['L', 'R']) if (B['hand' + s]) {
    body.palm[s] = localDir('hand' + s, palmNormal(rig, s, invRoot) || meshPalm(cloud['hand' + s], B['hand' + s].pos) || (typeof rig.palm === 'function' ? rig.palm(s) : rig.palm) || new THREE.Vector3(0, -1, 0));
    body.restLocal[s] = rig.bones['hand' + s].quaternion.clone();
  }
  for (const s of ['L', 'R']) if (rig.bones['shoulder' + s]) body.restLocal['shoulder' + s] = rig.bones['shoulder' + s].quaternion.clone();
  // finger chains: rest rotation and the bend axis (finger toward palm) in each bone's own frame
  body.fingers = {};
  for (const s of ['L', 'R']) {
    const chains = rig.fingerChains?.(s); if (!chains || !body.palm[s]) continue;
    const palmRoot = body.palm[s].clone().applyQuaternion(B['hand' + s].q);
    const P = (o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
    body.fingers[s] = chains.map(({ thumb, bones }, c) => {
      let dir = null;
      return bones.map((b, j) => {
        if (bones[j + 1]) dir = P(bones[j + 1]).sub(P(b)).normalize();
        const qr = new THREE.Quaternion(); _m.multiplyMatrices(invRoot, b.matrixWorld).decompose(_a, qr, _b);
        const axis = dir ? dir.clone().cross(palmRoot).normalize().applyQuaternion(qr.clone().invert()) : new THREE.Vector3(1, 0, 0);
        // relaxed hands curl more toward the little finger
        return { b, rest: b.quaternion.clone(), axis, j, thumb, w: thumb ? 1 : [0.8, 0.92, 1.02, 1.12][c - 1] ?? 1 };
      });
    });
  }
  let minY = Infinity, maxY = -Infinity;
  for (const pts of Object.values(cloud)) for (const { p } of pts) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  body.height = maxY - minY; body.floor0 = minY;
  const sc = body.height / 1.65;

  // support samples (extreme points in 26 directions) for every part, in that part's bone frame
  const DIRS = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRS.push(new THREE.Vector3(x, y, z).normalize());
  const extremes = (use, part) => {
    const c = new THREE.Vector3(); for (const { p } of use) c.add(p); c.divideScalar(use.length);
    const pick = new Set();
    for (const d of DIRS) { let best = -Infinity, bi = 0; for (let i = 0; i < use.length; i++) { const s = _a.copy(use[i].p).sub(c).dot(d); if (s > best) { best = s; bi = i; } } pick.add(bi); }
    return { c, pts: [...pick].map(i => local(part, use[i].p)) };
  };
  for (const [part, pts] of Object.entries(cloud)) {
    // loose garments and hair (accessory bones) never carry weight or block arms
    const use = pts.filter(q => !q.acc);
    if (!B[part] || use.length < 4) continue;
    const ex = extremes(use, part);
    const P = body.parts[part] = { samples: ex.pts, center: local(part, ex.c) };
    // limb cross-sections for surface contacts, in the limb bone's frame
    const child = LIMB_CHILD[part];
    if (child && B[child]) {
      const o = new THREE.Vector3(), e = local(part, B[child].pos);
      const len = e.length(), ax = e.clone().normalize();
      P.axis = ax; P.len = len; P.slices = [];
      for (const f of [0.08, 0.22, 0.36, 0.5, 0.64, 0.78, 0.92]) {
        const sl = [];
        for (const { p } of use) { const lp = local(part, p); const t = lp.dot(ax) / len; if (Math.abs(t - f) < 0.08) sl.push(lp.sub(o).addScaledVector(ax, -lp.dot(ax))); }
        P.slices.push({ f, vecs: thin(sl, 64) });
      }
      const nearHip = use.filter(({ p }) => local(part, p).dot(ax) / len < 0.4);
      if (nearHip.length >= 4) P.near = extremes(nearHip, part).pts;
      let rs = 0, rn = 0; for (const s of P.slices) for (const w of s.vecs) { rs += w.length(); rn++; }
      P.radius = rn ? rs / rn * B[part].s : 0.035 * sc; // metres
    }
    // torso bands for keeping arms out of the body
    if (TORSO_PARTS.includes(part)) {
      const up = localDir(part, UP).normalize();
      const e1 = new THREE.Vector3(1, 0, 0); if (Math.abs(e1.dot(up)) > 0.9) e1.set(0, 0, 1);
      e1.addScaledVector(up, -e1.dot(up)).normalize(); const e2 = new THREE.Vector3().crossVectors(up, e1);
      const bands = new Map(); const BH = 0.025 * sc / B[part].s; // bone-local units
      for (const { p } of use) { const lp = local(part, p); const k = Math.floor(lp.dot(up) / BH); let a = bands.get(k); if (!a) bands.set(k, a = []); a.push(lp); }
      const out = new Map();
      for (const [k, arr] of bands) {
        if (arr.length < 6) continue;
        const c2 = new THREE.Vector3(); for (const w of arr) c2.add(w); c2.divideScalar(arr.length);
        const r = new Float32Array(16);
        for (const w of arr) { const dx = _a.copy(w).sub(c2); const x = dx.dot(e1), y = dx.dot(e2); const bin = ((Math.round(Math.atan2(y, x) / (Math.PI / 8)) % 16) + 16) % 16; r[bin] = Math.max(r[bin], Math.hypot(x, y)); }
        // fill empty bins from their neighbours so sparse bands stay closed
        for (let i = 0; i < 16; i++) if (!r[i]) r[i] = Math.max(r[(i + 15) % 16], r[(i + 1) % 16]) * 0.9;
        out.set(k, { c: c2, r });
      }
      P.bands = { up, e1, e2, BH, map: out };
    }
    if (part === 'handL' || part === 'handR') {
      // half the hand's thickness: its narrowest extent over many directions (a box in the bone's axes overstates
      // a hand lying across them)
      const pts = use.map(({ p }) => local(part, p)), d = new THREE.Vector3();
      let thin = Infinity;
      for (let i = 0; i < 160; i++) {
        const y = 1 - (i + 0.5) / 160, r = Math.sqrt(1 - y * y), a = i * 2.39996; d.set(Math.cos(a) * r, y, Math.sin(a) * r);
        let mn = Infinity, mx = -Infinity; for (const q of pts) { const t = q.dot(d); if (t < mn) mn = t; if (t > mx) mx = t; }
        thin = Math.min(thin, mx - mn);
      }
      P.half = Math.max(0.008 * sc, thin * 0.5 * B[part].s); // metres
      // how far the hand reaches past its centre on the palm side: what touches first when the palm is laid on
      // something (the fingertips of a hand whose fingers are curled in the mesh and cannot bend)
      const pl = body.palm[part.slice(-1)];
      if (pl) { const d = pl.clone().applyQuaternion(B[part].q); let r = 0; for (const { p } of use) r = Math.max(r, _a.copy(p).sub(ex.c).dot(d)); P.palmReach = r; }
    }
  }

  // ---- landmarks in root space at rest, stored in the bone frame they ride on
  const lm = (name, part, p, n) => { if (B[part] && p) body.lm[name] = { part, p: local(part, p), n: localDir(part, n.clone().normalize()) }; };
  const head = (cloud.head || []).filter(q => !q.acc), headAll = cloud.head || [];
  body.headCloud = thin(headAll.map(q => q.p), 4000); // hair included: hats are fitted over it
  if (head.length) {
    const hb = new THREE.Box3(); for (const { p } of head) hb.expandByPoint(p);
    const cx = (hb.min.x + hb.max.x) / 2, cz = (hb.min.z + hb.max.z) / 2, hh = hb.max.y - hb.min.y;
    // chin: the lowest point of the front-centre of the face
    let chin = null;
    for (const { p } of head) if (Math.abs(p.x - cx) < (hb.max.x - hb.min.x) * 0.12 && p.z > cz + (hb.max.z - cz) * 0.35 && (!chin || p.y < chin.y)) chin = p;
    lm('chin', 'head', chin, new THREE.Vector3(0, -0.55, 0.85));
    const eyeY = rig.eyeY ?? (hb.min.y + hh * 0.55);
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      let best = null;
      for (const { p } of headAll) if (Math.abs(p.y - (eyeY + 0.03 * sc)) < 0.025 * sc && p.z < cz + 0.03 * sc && (!best || p.x * sx > best.x * sx)) best = p;
      if (best) lm('temple' + s, 'head', new THREE.Vector3(best.x, best.y, cz - 0.01 * sc), new THREE.Vector3(sx, 0.15, -0.1));
      // where a hand holds the brim of a conical hat (nón lá), out and above the temple
      if (best) lm('hatBrim' + s, 'head', new THREE.Vector3(best.x + sx * 0.12 * sc, best.y + 0.075 * sc, cz + 0.03 * sc), new THREE.Vector3(sx, -0.8, 0.2));
    }
    // forehead (hand shading the eyes) and the back of the crown (hand sweeping the hair back)
    let brow = null;
    for (const { p } of head) if (Math.abs(p.x - cx) < 0.04 * sc && p.y > eyeY + 0.02 * sc && p.y < eyeY + 0.065 * sc && (!brow || p.z > brow.z)) brow = p;
    lm('brow', 'head', brow, new THREE.Vector3(0, 0.35, 1));
    let topY = -Infinity; for (const { p } of headAll) topY = Math.max(topY, p.y);
    let crown = null; for (const { p } of headAll) if (p.y > topY - 0.07 * sc && Math.abs(p.x - cx) < 0.05 * sc && (!crown || p.z < crown.z)) crown = p;
    lm('crown', 'head', crown, new THREE.Vector3(0, 0.6, -1));
  }
  const chestPts = (cloud.chest || []).filter(q => !q.acc);
  if (chestPts.length && B.chest) {
    let cf = null; const cy = B.chest.pos.y;
    for (const { p } of chestPts) if (Math.abs(p.x - B.chest.pos.x) < 0.04 * sc && p.y > cy + 0.01 * sc && p.y < cy + 0.09 * sc && (!cf || p.z > cf.z)) cf = p;
    lm('chestFront', 'chest', cf, new THREE.Vector3(0, 0, 1));
  }
  const torso = [...(cloud.hips || []), ...(cloud.spine || [])].filter(q => !q.acc);
  if (torso.length && B.hips) {
    const hy = B.hips.pos.y;
    const band = (y, h) => torso.filter(({ p }) => Math.abs(p.y - y) < h);
    const wy = hy + 0.075 * sc;
    const w = band(wy, 0.02 * sc);
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      let best = null; for (const { p } of w) if (!best || p.x * sx > best.x * sx) best = p;
      if (best) lm('waist' + s, B.spine ? 'spine' : 'hips', best, new THREE.Vector3(sx, 0, 0));
    }
    const by = hy + 0.01 * sc;
    let bx = 0, bn = 0; for (const { p } of band(by, 0.03 * sc)) { bx += p.x; bn++; }
    bx = bn ? bx / bn : 0;
    let belly = null; for (const { p } of band(by, 0.025 * sc)) if (Math.abs(p.x - bx) < 0.05 * sc && (!belly || p.z > belly.z)) belly = p;
    lm('belly', 'hips', belly, new THREE.Vector3(0, 0, 1));
  }
  return body;
}
// Palm normal at rest from the index and little finger roots: fingers f = knuckles − wrist, knuckle line
// k = index → little; the palm faces k × f on a left hand and f × k on a right hand (mirror image).
function palmNormal(rig, s, invRoot) {
  const f = rig.fingers?.(s); if (!f) return null;
  const P = (o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
  const w = P(rig.bones['hand' + s]), i = P(f.index), l = P(f.little);
  const fd = i.clone().add(l).multiplyScalar(0.5).sub(w), k = l.sub(i);
  const n = s === 'L' ? k.cross(fd) : fd.cross(k);
  return n.lengthSq() > 1e-10 ? n.normalize() : null;
}
// Palm normal at rest from the hand's own vertices, for rigs without finger bones (fingers curled in the mesh): the
// thinnest axis of the hand, on the side the fingertips curl toward, then tipped along the fingers to the plane that
// both the heel of the hand and the curled fingertips touch (what lies flat against a surface held in the palm).
function meshPalm(pts, wrist) {
  pts = (pts || []).filter(q => !q.acc).map(q => q.p); if (pts.length < 50 || !wrist) return null;
  const c = new THREE.Vector3(); for (const p of pts) c.add(p); c.divideScalar(pts.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; }
  // smallest eigenvector: power iteration on trace·I − C
  const tr = C[0][0] + C[1][1] + C[2][2], M = C.map((r, i) => r.map((x, j) => (i === j ? tr : 0) - x));
  let n = new THREE.Vector3(0.3, 0.5, 0.8);
  for (let k = 0; k < 100; k++) n.set(M[0][0] * n.x + M[0][1] * n.y + M[0][2] * n.z, M[1][0] * n.x + M[1][1] * n.y + M[1][2] * n.z, M[2][0] * n.x + M[2][1] * n.y + M[2][2] * n.z).normalize();
  const f = c.clone().sub(wrist); const fl = f.length(); if (fl < 1e-6) return null; f.divideScalar(fl);
  const tips = new THREE.Vector3(); let nt = 0; for (const p of pts) if (_a.copy(p).sub(wrist).dot(f) > fl * 1.5) { tips.add(p); nt++; }
  if (!nt) return null;
  if (tips.divideScalar(nt).sub(c).dot(n) < 0) n.negate();
  n.addScaledVector(f, -n.dot(f)).normalize();
  const sup = (d) => { let m = -Infinity; for (const p of pts) m = Math.max(m, _a.copy(p).sub(c).dot(d)); return m; };
  let best = n, bs = sup(n);
  for (let a = -0.8; a <= 0.8001; a += 0.05) { const d = n.clone().addScaledVector(f, a).normalize(), v = sup(d); if (v < bs) { bs = v; best = d; } }
  return best;
}
function segDist(p1, q1, p2, q2) {
  const d1 = _a.copy(q1).sub(p1), d2 = _b.copy(q2).sub(p2), r = _c.copy(p1).sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
  let s = den > 1e-9 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = THREE.MathUtils.clamp((b - c) / a, 0, 1); }
  return _d.copy(p1).addScaledVector(d1, s).sub(_e.copy(p2).addScaledVector(d2, t)).length();
}
function thin(arr, n) { if (arr.length <= n) return arr; const out = []; const st = arr.length / n; for (let i = 0; i < n; i++) out.push(arr[Math.floor(i * st)]); return out; }

// ------------------------------------------------------------------ solving
export class PoseSolver {
  constructor(rig, body) { this.rig = rig; this.body = body; this.sc = body.height / 1.65; }
  bone(n) { return this.rig.bones[n]; }
  // current world direction of a root-space rest direction carried by bone n
  dirOf(n, d, out = new THREE.Vector3()) { const b = this.bone(n); b.getWorldQuaternion(_q); return out.copy(d).applyQuaternion(this.body.B[n].q.clone().invert()).applyQuaternion(_q); }
  rootDir(d, out = new THREE.Vector3()) { this.rig.root.getWorldQuaternion(_q); return out.copy(d).applyQuaternion(_q); }
  lowest(parts) {
    let m = Infinity;
    for (const name of parts) {
      const near = name.endsWith('~'), n = near ? name.slice(0, -1) : name;
      const P = this.body.parts[n], b = this.bone(n); if (!P || !b) continue;
      for (const s of (near && P.near) || P.samples) m = Math.min(m, _a.copy(s).applyMatrix4(b.matrixWorld).y);
      // what the model wears under it (the soles of clogs), in that bone's frame
      for (const s of this.extraSupport?.[n] || []) m = Math.min(m, _a.copy(s).applyMatrix4(b.matrixWorld).y);
    }
    return m;
  }
  // landmark → { p, n } in world space
  landmark(spec) {
    const parts = spec.split(':');
    if (parts[0] === 'limb') return this.limbSurface(parts[1], +parts[2], parts[3]);
    if (spec === 'pocketL' || spec === 'pocketR') {
      const s = spec.slice(-1), a = this.limbSurface('thigh' + s, 0.1, 'front'), b = this.limbSurface('thigh' + s, 0.1, 'out');
      if (!a || !b) return null;
      return { p: a.p.clone().lerp(b.p, 0.45), n: a.n.clone().add(b.n).normalize() };
    }
    // the edge of a prop resting on the lap (an open book), for the hand on that side
    // a page being turned: the spot near its free edge where the hand holds it, and the side the hand is on
    if (spec === 'book:turn') {
      const p = this.props?.find(q => q.at && q.obj.userData.turn); if (!p) return null;
      const T = p.obj.userData.turn; p.obj.updateMatrixWorld(true);
      return { p: T.tip.clone().applyMatrix4(p.obj.matrixWorld), n: T.dir.clone().transformDirection(p.obj.matrixWorld) };
    }
    if (spec === 'book:L' || spec === 'book:R') {
      const p = this.props?.find(q => q.at && q.obj.userData.edge); if (!p) return null;
      const s = spec.endsWith('L') ? 1 : -1, e = p.obj.userData.edge;
      p.obj.updateMatrixWorld(true);
      return { p: new THREE.Vector3(s * e, 0.004 * this.sc, 0).applyMatrix4(p.obj.matrixWorld), n: new THREE.Vector3(s, 0, 0).transformDirection(p.obj.matrixWorld) };
    }
    // under one cover of the lap book, in from its outer edge (book:under:R:in:f, in in metres, f from the lower
    // edge −0.5 to the upper +0.5): where a hand holds the book up from below, palm against the cover
    if (spec.startsWith('book:under:')) {
      const p = this.props?.find(q => q.at && q.obj.userData.edge); if (!p) return null;
      const [, , side, inX, f] = parts, s = side === 'L' ? 1 : -1, cover = p.obj.children[s === 1 ? 0 : 1];
      const e = p.obj.userData.edge, H = p.obj.userData.pageH; if (!cover || !H) return null;
      cover.updateMatrixWorld(true);
      return { p: new THREE.Vector3(s * (e - (+inX || 0.03) * this.sc), -0.006 * this.sc, (+f || 0) * H).applyMatrix4(cover.matrixWorld), n: new THREE.Vector3(0, -1, 0).transformDirection(cover.matrixWorld) };
    }
    if (spec === 'knees') {
      const a = this.limbSurface('shinL', 0.14, 'front'), b = this.limbSurface('shinR', 0.14, 'front');
      if (!a || !b) return null;
      return { p: a.p.clone().add(b.p).multiplyScalar(0.5), n: a.n.clone().add(b.n).normalize() };
    }
    const L = this.body.lm[spec]; if (!L) return null;
    const b = this.bone(L.part);
    const p = L.p.clone().applyMatrix4(b.matrixWorld);
    b.getWorldQuaternion(_q);
    return { p, n: L.n.clone().applyQuaternion(_q).normalize() };
  }
  limbSurface(part, f, dirName) {
    const P = this.body.parts[part], b = this.bone(part); if (!P?.slices || !b) return null;
    const axisW = _d.copy(P.axis).transformDirection(b.matrixWorld);
    const origin = wpos(b);
    let dw;
    if (dirName === 'front') dw = this.dirOf('chest', new THREE.Vector3(0, 0, 1));
    else if (dirName === 'up') dw = UP.clone();
    else if (dirName === 'down') dw = UP.clone().negate();
    else if (dirName === 'in' || dirName === 'out') {
      const ch = wpos(this.bone('chest')); const at = origin.clone().addScaledVector(axisW, P.len * f * b.matrixWorld.getMaxScaleOnAxis());
      dw = ch.sub(at).normalize(); if (dirName === 'out') dw.negate();
    } else dw = this.dirOf('chest', new THREE.Vector3(0, 0, 1));
    dw.addScaledVector(axisW, -dw.dot(axisW)).normalize();
    // pick the slice nearest f and take its furthest extent along dw
    let sl = P.slices[0]; for (const s of P.slices) if (Math.abs(s.f - f) < Math.abs(sl.f - f)) sl = s;
    b.getWorldQuaternion(_q); const dl = dw.clone().applyQuaternion(_q.clone().invert());
    let r = 0; for (const w of sl.vecs) r = Math.max(r, w.dot(dl));
    const lp = P.axis.clone().multiplyScalar(P.len * f).addScaledVector(dl, r);
    return { p: lp.applyMatrix4(b.matrixWorld), n: dw };
  }
  // how far a world point sits inside the torso (metres, > 0 inside) and which way is out
  torsoDepth(pw, margin) {
    let best = { d: -Infinity, out: null };
    for (const n of TORSO_PARTS) {
      const P = this.body.parts[n], b = this.bone(n); if (!P?.bands) continue;
      const lp = b.worldToLocal(_a.copy(pw));
      const { up, e1, e2, BH, map } = P.bands;
      const band = map.get(Math.floor(lp.dot(up) / BH)); if (!band) continue;
      const dx = _b.copy(lp).sub(band.c); dx.addScaledVector(up, -dx.dot(up));
      const x = dx.dot(e1), y = dx.dot(e2), dist = Math.hypot(x, y);
      const bin = ((Math.round(Math.atan2(y, x) / (Math.PI / 8)) % 16) + 16) % 16;
      const depth = (band.r[bin] - dist) * b.matrixWorld.getMaxScaleOnAxis() + margin;
      if (depth > best.d) {
        const outL = dist > 1e-5 ? dx.clone().normalize() : e1.clone();
        best = { d: depth, out: outL.transformDirection(b.matrixWorld) };
      }
    }
    return best;
  }
  twoBone(up, lo, end, target, pole) {
    const A = wpos(this.bone(up), new THREE.Vector3()), Bp = wpos(this.bone(lo), new THREE.Vector3()), C = wpos(this.bone(end), new THREE.Vector3());
    const la = A.distanceTo(Bp), lb = Bp.distanceTo(C);
    const at = target.clone().sub(A); let d = at.length(); if (d < 1e-5) return;
    const u = at.divideScalar(d);
    d = THREE.MathUtils.clamp(d, Math.abs(la - lb) + 1e-4, la + lb - 1e-4);
    const w = (pole || Bp).clone().sub(A); w.addScaledVector(u, -w.dot(u));
    if (w.lengthSq() < 1e-8) { w.set(0, -1, 0).addScaledVector(u, u.y); if (w.lengthSq() < 1e-8) w.set(0, 0, 1); }
    w.normalize();
    const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    const Bn = A.clone().addScaledVector(u, la * cosA).addScaledVector(w, la * sinA);
    rotateWorld(this.bone(up), _q.setFromUnitVectors(Bp.sub(A).normalize(), Bn.clone().sub(A).normalize()).clone());
    const C2 = wpos(this.bone(end), new THREE.Vector3());
    const T = A.clone().addScaledVector(u, d);
    rotateWorld(this.bone(lo), _q.setFromUnitVectors(C2.sub(Bn).normalize(), T.sub(Bn).normalize()).clone());
  }
  // swing a whole arm outward until elbow, forearm and hand are clear of the torso
  clearArm(s) {
    const up = 'upperArm' + s, lo = 'foreArm' + s, hd = 'hand' + s;
    const P = this.body.parts; const r = (P[lo]?.radius || 0.03 * this.sc) * 0.9;
    for (let it = 0; it < 4; it++) {
      const sh = wpos(this.bone(up), new THREE.Vector3());
      const el = wpos(this.bone(lo), new THREE.Vector3()), wr = wpos(this.bone(hd), new THREE.Vector3());
      const hc = P[hd] ? P[hd].center.clone().applyMatrix4(this.bone(hd).matrixWorld) : wr;
      let worst = null, wp = null;
      for (const [pt, m] of [[el, r], [el.clone().lerp(wr, 0.5), r], [wr, r * 0.85], [hc, P[hd]?.half || r * 0.6]]) {
        const t = this.torsoDepth(pt, m); if (t.d > 0.003 && (!worst || t.d > worst.d)) { worst = t; wp = pt; }
      }
      if (!worst) return;
      const v = wp.clone().sub(sh); const L = v.length(); if (L < 1e-4) return;
      const axis = new THREE.Vector3().crossVectors(v, worst.out); if (axis.lengthSq() < 1e-8) return;
      rotateWorld(this.bone(up), _q.setFromAxisAngle(axis.normalize(), Math.min(0.5, Math.atan2(worst.d * 1.1, L))).clone());
    }
  }
  armPen(s, avoid, clear) {
    const lo = 'foreArm' + s, hd = 'hand' + s; const r = (this.body.parts[lo]?.radius || 0.03 * this.sc) * 0.8;
    const el = wpos(this.bone(lo), new THREE.Vector3()), wr = wpos(this.bone(hd), new THREE.Vector3());
    const pts = [[el, r], [el.clone().lerp(wr, 0.33), r], [el.clone().lerp(wr, 0.66), r]];
    // a hand reaching for something away from the body (a book on the lap) keeps its wrist and itself out of it too
    if (clear) pts.push([wr, r * 0.85], [this.handPoint(s), (this.body.parts[hd]?.palmReach || r) * 0.8]);
    let sum = 0; for (const [pt, m] of pts) sum += Math.max(0, this.torsoDepth(pt, m).d);
    if (avoid) {
      // keep this forearm in front of the other one instead of through it
      const o1 = wpos(this.bone('foreArm' + avoid), new THREE.Vector3()), o2 = wpos(this.bone('hand' + avoid), new THREE.Vector3());
      const ro = (this.body.parts['foreArm' + avoid]?.radius || 0.03 * this.sc) * 0.8;
      sum += Math.max(0, r + ro - segDist(el, wr, o1, o2)) * 2;
    }
    return sum;
  }
  // put the hand's contact centre on a landmark, keeping the elbow on the pose's side and out of the body
  // curl the fingers toward the palm: 0 = rest, 1 = loose fist
  grip(s, g) {
    for (const chain of this.body.fingers?.[s] || []) for (const f of chain) {
      const ang = g * f.w * (f.thumb ? [0.25, 0.45, 0.5][f.j] ?? 0.4 : [1.15, 1.45, 0.95][f.j] ?? 1);
      f.b.quaternion.copy(f.rest).multiply(_q.setFromAxisAngle(f.axis, ang));
    }
    this.bone('hand' + s)?.updateMatrixWorld(true);
  }
  // scapular rhythm: the clavicle lifts once the arm rises past ~35° and swings forward when the arm reaches
  // forward or across the body; the upper arm keeps its world direction
  shrug(s) {
    const sh = this.bone('shoulder' + s), ua = this.bone('upperArm' + s), fa = this.bone('foreArm' + s);
    if (!sh || !ua || !fa || !this.body.B['shoulder' + s] || !this.body.B.chest) return;
    const dir = wpos(fa, new THREE.Vector3()).sub(wpos(ua, _c)).normalize();
    const up = this.dirOf('chest', UP), fwd = this.dirOf('chest', new THREE.Vector3(0, 0, 1)), out = this.dirOf('chest', new THREE.Vector3(s === 'L' ? 1 : -1, 0, 0));
    const elev = Math.acos(THREE.MathUtils.clamp(-dir.dot(up), -1, 1)); // 0 hanging, π overhead
    const raise = Math.max(0, elev - 0.6) * 0.17;
    const reach = Math.max(0, dir.dot(fwd)) * 0.12 + Math.max(0, -dir.dot(out)) * 0.1;
    if (raise < 0.005 && reach < 0.005) return;
    const keep = ua.getWorldQuaternion(new THREE.Quaternion());
    const sgn = s === 'L' ? 1 : -1;
    const q = new THREE.Quaternion().setFromAxisAngle(fwd, raise * sgn).multiply(new THREE.Quaternion().setFromAxisAngle(up, -reach * sgn));
    rotateWorld(sh, q);
    ua.getWorldQuaternion(_q2); rotateWorld(ua, keep.multiply(_q2.invert()));
  }
  // a prop on the lap (built with x to the model's left, y up out of its face, z away from the body): over the thighs
  // near the knees, lifted a little and tipped up toward the face like a book being read
  placeLapProp(p) {
    const f = p.along ?? 0.7, a = this.limbSurface('thighL', f, 'up'), b = this.limbSurface('thighR', f, 'up'); if (!a || !b) return;
    const left = this.rootDir(new THREE.Vector3(1, 0, 0)), fwd = new THREE.Vector3().crossVectors(left, UP).normalize();
    const tilt = (p.tilt ?? 38) * Math.PI / 180;
    const y = UP.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(fwd, -Math.sin(tilt)), z = new THREE.Vector3().crossVectors(left, y);
    const c = a.p.clone().add(b.p).multiplyScalar(0.5).addScaledVector(UP, (p.lift ?? 0.09) * this.sc).addScaledVector(fwd, -0.02 * this.sc);
    const world = new THREE.Matrix4().makeBasis(left, y, z).setPosition(c);
    // tipped up, its edge nearest the body comes down toward the thighs, which rise toward the hips: lift it until
    // the whole underside stands clear of the clothes on the thighs: the capsules the áo dài's front panel drapes
    // over (outfits.js drapePanels, sized by the outfit's lapPad), plus a little air
    const W = p.obj.userData.edge, H = p.obj.userData.pageH;
    if (W && H) {
      const rad = (s) => this.body.parts['thigh' + s]?.radius || 0.07 * this.sc, air = 0.008 * this.sc;
      const caps = ['L', 'R'].map(s => this.bone('thigh' + s) && this.bone('shin' + s) && { a: wpos(this.bone('thigh' + s), new THREE.Vector3()), d: wpos(this.bone('shin' + s), new THREE.Vector3()).sub(wpos(this.bone('thigh' + s), new THREE.Vector3())),
        ra: this.lapPad ? rad(s) * 1.1 + this.lapPad('thigh', 0) + air : rad(s) + 0.026 * this.sc, rb: this.lapPad ? rad(s) * 1.1 + this.lapPad('thigh', 1) + air : rad(s) + 0.026 * this.sc }).filter(Boolean);
      let need = 0;
      for (let fx = -1; fx <= 1.001; fx += 0.25) for (let fz = -0.5; fz <= 0.501; fz += 0.25) {
        const q = new THREE.Vector3(fx * W, -0.006 * this.sc - Math.abs(fx) * W * 0.12, fz * H).applyMatrix4(world);
        for (const cp of caps) {
          let up = need;
          for (let it = 0; it < 6; it++) {
            const qq = q.clone().addScaledVector(UP, up), t = THREE.MathUtils.clamp(qq.clone().sub(cp.a).dot(cp.d) / cp.d.lengthSq(), 0, 1);
            const dist = qq.distanceTo(cp.a.clone().addScaledVector(cp.d, t)), cr = cp.ra + (cp.rb - cp.ra) * t; if (dist >= cr - 1e-4) break;
            up += cr - dist;
          }
          need = Math.max(need, up);
        }
      }
      if (need > 0) world.setPosition(c.addScaledVector(UP, need));
      // clothes that cannot get out of its way (the top edge of an áo dài's front panel, sewn on at the waist:
      // outfits.js): slide the book up its own page until its near edge is in front of them
      const fixed = this.lapAvoid?.();
      if (fixed?.length) {
        const inv = world.clone().invert(); let push = 0;
        for (const w of fixed) {
          const l = w.clone().applyMatrix4(inv), ax = Math.abs(l.x);
          if (ax < W + 0.006 * this.sc && l.z < H / 2 && l.y > -0.014 * this.sc + ax * 0.12 && l.y < 0.024 * this.sc + ax * 0.12) push = Math.max(push, l.z + H / 2 + 0.01 * this.sc);
        }
        if (push > 0) world.setPosition(c.addScaledVector(z, push));
      }
    }
    const root = this.rig.root; root.updateMatrixWorld(true);
    root.matrixWorld.clone().invert().multiply(world).decompose(p.obj.position, p.obj.quaternion, _a);
    p.obj.scale.setScalar(1 / root.matrixWorld.getMaxScaleOnAxis());
    p.obj.updateMatrixWorld(true);
  }
  // place a hand-held prop (built with y along its stems/spine and z away from the palm) in the model root's frame
  placeProp(p) {
    const s = p.hand, hb = this.bone('hand' + s), pl = this.body.palm?.[s]; if (!hb || !pl) return;
    const hq = hb.getWorldQuaternion(new THREE.Quaternion());
    const palm = pl.clone().applyQuaternion(hq).normalize();
    const c = this.handPoint(s), wr = wpos(hb, new THREE.Vector3());
    const fing = c.clone().sub(wr).normalize();
    // bouquets pass through the fist across the fingers; books stand upright against the palm
    const ref = p.obj.userData.kind === 'bouquet' ? fing : palm;
    const up = UP.clone().addScaledVector(ref, -UP.dot(ref)); if (up.lengthSq() < 1e-6) up.copy(fing); up.normalize();
    const z = palm.clone().addScaledVector(up, -palm.dot(up)).normalize(), x = new THREE.Vector3().crossVectors(up, z);
    const half = (this.body.parts['hand' + s]?.half || 0.012 * this.sc);
    const world = new THREE.Matrix4().makeBasis(x, up, z).setPosition(c.addScaledVector(palm, half + (p.obj.userData.kind === 'book' ? 0.016 : 0.02) * this.sc));
    const root = this.rig.root; root.updateMatrixWorld(true);
    const m = root.matrixWorld.clone().invert().multiply(world);
    m.decompose(p.obj.position, p.obj.quaternion, _a); p.obj.scale.setScalar(1 / root.matrixWorld.getMaxScaleOnAxis());
  }
  // the part of the hand that touches: knuckles of a fist or the middle of the hand
  handPoint(s, mode) {
    const hb = this.bone('hand' + s), P = this.body.parts['hand' + s];
    if (mode === 'knuckles') { const k = this.rig.knuckles?.(s); if (k) return k.reduce((a, o) => a.add(wpos(o, _a)), new THREE.Vector3()).multiplyScalar(1 / k.length); }
    return P ? P.center.clone().applyMatrix4(hb.matrixWorld) : wpos(hb);
  }
  // turn the hand (wrist limited to ~70°) so the palm faces along want
  orientHand(s, want, k) {
    const hb = this.bone('hand' + s), pl = this.body.palm?.[s]; if (!hb || !pl) return;
    hb.getWorldQuaternion(_q); const cur = pl.clone().applyQuaternion(_q);
    const q = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w))), lim = 1.3 * k;
    if (ang > lim) q.slerpQuaternions(new THREE.Quaternion(), q, lim / ang);
    rotateWorld(hb, q);
  }
  reach(s, target, k, avoid, palmWant, mode, elbowDir, clear) {
    const up = 'upperArm' + s, lo = 'foreArm' + s, hd = 'hand' + s;
    const P = this.body.parts[hd]; const hb = this.bone(hd);
    const fkHand = this.handPoint(s, mode);
    const goal = fkHand.lerp(target, k);
    const sh = wpos(this.bone(up), new THREE.Vector3());
    const elbow0 = elbowDir ? sh.clone().add(this.rootDir(new THREE.Vector3(...elbowDir).normalize()).multiplyScalar(0.3 * this.sc)) : wpos(this.bone(lo), new THREE.Vector3());
    const save = [this.bone(up).quaternion.clone(), this.bone(lo).quaternion.clone(), hb.quaternion.clone()];
    const restore = () => { this.bone(up).quaternion.copy(save[0]); this.bone(lo).quaternion.copy(save[1]); hb.quaternion.copy(save[2]); this.bone(up).updateMatrixWorld(true); };
    const solveWith = (pole) => {
      restore();
      // the hand turns with the forearm, so its contact point moves after every solve: repeat until it holds still
      // (a long hand on a sharply bent arm, reaching close to the body, needs many more passes than a straight one)
      for (let it = 0; it < 14; it++) {
        const hc = this.handPoint(s, mode);
        if (it >= 2 && hc.distanceTo(goal) < 0.002) break;
        const wrist = wpos(hb, new THREE.Vector3()), hq = hb.getWorldQuaternion(new THREE.Quaternion());
        this.twoBone(up, lo, hd, goal.clone().sub(hc.sub(wrist)), pole);
        // the hand keeps its world orientation through the arm solve, so the contact point lands where it was aimed
        hb.parent.getWorldQuaternion(_q).invert(); hb.quaternion.copy(_q.multiply(hq)); hb.updateMatrixWorld(true);
        // lay the palm on the surface, then let the next pass re-reach with the turned hand
        if (palmWant && it < 2) { hb.quaternion.copy(save[2]); hb.updateMatrixWorld(true); this.orientHand(s, palmWant, k); }
      }
    };
    // try the pose's own elbow first, then swivel it around the shoulder–hand line until the forearm is clear and,
    // when the palm is to lie on something, the wrist can turn it there (the hand only turns so far at the wrist: an
    // elbow swung the wrong way leaves the hand on its side, its fingers in what it should rest on)
    const axis = goal.clone().sub(sh).normalize();
    const palmErr = () => { if (!palmWant || !this.body.palm?.[s]) return 0; const cur = this.body.palm[s].clone().applyQuaternion(hb.getWorldQuaternion(_q)); return Math.acos(THREE.MathUtils.clamp(cur.dot(palmWant), -1, 1)); };
    let best = null;
    for (const ang of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5]) {
      const pole = elbow0.clone().sub(sh).applyAxisAngle(axis, ang).add(sh);
      solveWith(pole);
      const pen = this.armPen(s, avoid, clear), pe = palmErr();
      // penetration first (millimetres matter), then the palm; a small swing from the pose's own elbow breaks ties
      const cost = Math.max(0, pen - 0.002) * 400 + Math.max(0, pe - 0.2) + Math.abs(ang) * 0.05;
      if (!best || cost < best.cost - 1e-4) best = { cost, ang, pole };
      if (pen < 0.002 && pe < 0.2) break;
    }
    if (best.ang !== 0 || best.cost > 0) solveWith(best.pole);
  }
  // what a foot rests on (steps below a seat on stairs): the higher of the ground under the ankle and under the toes
  groundUnder(s, floorY, ground) {
    const a = wpos(this.bone('foot' + s), new THREE.Vector3()), t = a.clone().addScaledVector(this.rootDir(new THREE.Vector3(0, 0, 1)), 0.12 * this.sc);
    const g = Math.max(ground(a.x, a.z), ground(t.x, t.z));
    return isFinite(g) && Math.abs(g - floorY) < 0.8 ? g : floorY;
  }
  plantFoot(s, floorY, k) {
    const th = 'thigh' + s, sh = 'shin' + s, ft = 'foot' + s;
    if (!this.bone(th) || !this.body.parts[ft]) return;
    for (let it = 0; it < 2; it++) {
      const low = this.lowest([ft]); const dy = (floorY - low) * k; if (Math.abs(dy) < 0.002) return;
      const target = wpos(this.bone(ft), new THREE.Vector3()); target.y += dy;
      this.twoBone(th, sh, ft, target, wpos(this.bone(sh), new THREE.Vector3()).add(this.rootDir(new THREE.Vector3(0, 0, 0.3))));
    }
  }
  // pose: { contacts, seat, support }, k: 0..1 blend toward the pose, opts: { seatH, walking }
  solve(pose, k = 1, opts = {}) {
    const rig = this.rig, root = rig.root;
    // rigs whose hands are not re-posed every frame start from the rest wrist
    if (rig.resetHands) for (const s of ['L', 'R']) {
      const h = this.bone('hand' + s); if (h && this.body.restLocal[s]) h.quaternion.copy(this.body.restLocal[s]);
      const sh = this.bone('shoulder' + s); if (sh && this.body.restLocal['shoulder' + s]) sh.quaternion.copy(this.body.restLocal['shoulder' + s]);
      this.grip(s, RELAXED);
    }
    root.updateMatrixWorld(true);
    const floorY = wpos(root, _e).y;
    const sit = (pose?.seat && opts.seatH != null) ? 'seat' : (pose?.support === 'ground' ? 'ground' : null);
    // 1. stand on the floor / sit on the seat
    let dy = floorY - this.lowest(SUPPORT_ALL);
    if (sit) {
      const base = sit === 'seat' ? floorY + opts.seatH : floorY;
      dy = THREE.MathUtils.lerp(dy, base - this.lowest(SUPPORT_SIT), k);
    }
    if (pose?.air) dy += pose.air * this.sc * k; // jumps: the whole body off the ground
    if (isFinite(dy)) rig.moveHips(dy);
    // 2. shoulders follow raised or reaching arms; feet stay on the floor (sitting: always; standing: when close)
    if (!opts.walking) { this.shrug('L'); this.shrug('R'); }
    if (!opts.walking && !pose?.air) for (const s of ['L', 'R']) {
      if (sit) this.plantFoot(s, opts.ground ? this.groundUnder(s, floorY, opts.ground) : floorY, k);
      else { const gap = this.lowest(['foot' + s]) - floorY; if (gap > 0.004 && gap < 0.07 * this.sc) this.plantFoot(s, floorY, 1); }
    }
    // 3. props resting on the lap, then hands onto their contacts, free arms out of the torso
    this.props = opts.props || [];
    for (const p of this.props) if (p.at === 'lap') this.placeLapProp(p);
    const busy = new Set();
    if (!opts.walking) for (const c of pose?.contacts || []) {
      const L = this.landmark(c.at); if (!L) continue;
      const P = this.body.parts['hand' + c.hand];
      // palm laid on the surface: the hand's centre stands off by what reaches past it on the palm side
      const off = !c.palm && P?.palmReach ? P.palmReach + 0.002 * this.sc : (P?.half || 0.012 * this.sc);
      const tgt = L.p.addScaledVector(L.n, off * (c.gap ?? 1));
      if (c.off) tgt.add(this.rootDir(new THREE.Vector3(...c.off).multiplyScalar(this.sc)));
      // the palm faces the surface it touches unless the pose says otherwise (palm up under the chin)
      const palmWant = c.palm ? this.rootDir(new THREE.Vector3(...c.palm)).normalize() : L.n.clone().negate();
      this.grip(c.hand, RELAXED + ((c.grip ?? 0.3) - RELAXED) * k);
      this.reach(c.hand, tgt, k, c.avoid, palmWant, c.with, c.elbow, this.torsoDepth(tgt, off).d < 0);
      busy.add(c.hand);
    }
    for (const s of ['L', 'R']) if (!busy.has(s)) this.clearArm(s);
  }
}

// ------------------------------------------------------------------ retarget helper with twist
// Aligns an avatar limb's rest orientation with the driver's rest so whole rotations (twist included) carry over.
export function limbAlign(avatarRestDir, driverRestDir, avatarRestQ) {
  return new THREE.Quaternion().setFromUnitVectors(avatarRestDir.clone().normalize(), driverRestDir.clone().normalize()).multiply(avatarRestQ);
}

// Vertex labeller for skinned meshes: the vertex belongs to the body part of its strongest bone (bones that are
// not body parts themselves, such as hair or skirt joints, give their nearest body-part ancestor, flagged acc).
export function skinLabel(partOfBone) {
  const cache = new Map();
  const of = (bone) => {
    let r = cache.get(bone);
    if (r === undefined) { r = null; let acc = false; for (let o = bone; o; o = o.parent) { const p = partOfBone(o); if (p) { r = { part: p, acc }; break; } acc = true; } cache.set(bone, r); }
    return r;
  };
  return (mesh, i) => {
    if (!mesh.isSkinnedMesh) return null;
    const si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
    let best = 0, bi = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bi = si.getComponent(i, k); } }
    return of(mesh.skeleton.bones[bi]);
  };
}
