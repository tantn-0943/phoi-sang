// On-device AI: an aesthetic learner trained on the player's own reference photos,
// plus MoveNet (TensorFlow.js) for body keypoints used by the avatar builder and clip-to-pose.
import { clamp, drawToCanvas, rgbToHex } from './util.js';
import { BONE_LEN } from './character.js';

// ------------------------------------------------------------------ image features
export const FEATURES = [
  { key: 'bright', name: 'Độ sáng', lo: 0, hi: 1, floor: 0.06 },
  { key: 'contrast', name: 'Tương phản', lo: 0, hi: 0.4, floor: 0.03 },
  { key: 'shadows', name: 'Vùng tối sâu', lo: 0, hi: 0.5, floor: 0.04 },
  { key: 'highlights', name: 'Vùng cháy sáng', lo: 0, hi: 0.3, floor: 0.02 },
  { key: 'sat', name: 'Độ bão hòa', lo: 0, hi: 0.8, floor: 0.05 },
  { key: 'colorful', name: 'Độ rực màu', lo: 0, hi: 1.2, floor: 0.08 },
  { key: 'warmth', name: 'Sắc ấm', lo: -0.3, hi: 0.3, floor: 0.03 },
  { key: 'tint', name: 'Sắc xanh lá', lo: -0.15, hi: 0.15, floor: 0.02 },
  { key: 'cx', name: 'Chủ thể ngang', lo: 0, hi: 1, floor: 0.08 },
  { key: 'cy', name: 'Chủ thể dọc', lo: 0, hi: 1, floor: 0.08 },
  { key: 'thirds', name: 'Lệch khỏi điểm 1/3', lo: 0, hi: 0.5, floor: 0.05 },
  { key: 'spread', name: 'Độ lớn chủ thể', lo: 0, hi: 0.4, floor: 0.04 },
  { key: 'bokeh', name: 'Tách nền (nét giữa/biên)', lo: -2, hi: 3, floor: 0.35 },
  { key: 'horizonY', name: 'Vị trí đường chân trời', lo: 0, hi: 1, floor: 0.07 },
  { key: 'horizonK', name: 'Độ rõ đường chân trời', lo: 0, hi: 6, floor: 0.6 },
  { key: 'topBottom', name: 'Trên sáng hơn dưới', lo: -0.5, hi: 0.5, floor: 0.05 },
  { key: 'symmetry', name: 'Đối xứng', lo: 0.5, hi: 1, floor: 0.04 },
  { key: 'vignette', name: 'Tối góc', lo: 0.3, hi: 1.3, floor: 0.06 },
];

export function extractFeatures(src) {
  const c = drawToCanvas(src, 160, 160);
  const W = c.width, H = c.height;
  const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  const N = W * H;
  const L = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N);
  let sL = 0, sL2 = 0, sh = 0, hi = 0, sS = 0, rg = [], warm = 0, tint = 0;
  let mrg = 0, myb = 0, srg = 0, syb = 0;
  for (let i = 0; i < N; i++) {
    const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    L[i] = l; sL += l; sL2 += l * l;
    if (l < 0.06) sh++; if (l > 0.96) hi++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sS += mx > 0 ? (mx - mn) / mx : 0;
    warm += r - b; tint += g - (r + b) / 2;
    const a = r - g, yb = 0.5 * (r + g) - b; A[i] = a; B[i] = yb;
    mrg += a; myb += yb; srg += a * a; syb += yb * yb;
  }
  const mean = sL / N, std = Math.sqrt(Math.max(0, sL2 / N - mean * mean));
  mrg /= N; myb /= N;
  const colorful = Math.sqrt(Math.max(0, srg / N - mrg * mrg) + Math.max(0, syb / N - myb * myb)) + 0.3 * Math.hypot(mrg, myb);
  // blurred luminance for local contrast
  const blur = boxBlur(L, W, H, 6);
  const sal = new Float32Array(N);
  for (let i = 0; i < N; i++) sal[i] = Math.abs(L[i] - blur[i]) * 1.5 + Math.hypot(A[i] - mrg, B[i] - myb) * 0.8 + Math.abs(L[i] - mean) * 0.4;
  const sorted = Float32Array.from(sal).sort();
  const th = sorted[Math.floor(N * 0.88)];
  let wx = 0, wy = 0, ws = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = sal[y * W + x]; if (s >= th) { const w = s * centerBias(x / W, y / H); wx += x * w; wy += y * w; ws += w; } }
  const cx = ws ? wx / ws / W : 0.5, cy = ws ? wy / ws / H : 0.5;
  let sp = 0, sc = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = sal[y * W + x]; if (s >= th) { sp += Math.hypot(x / W - cx, y / H - cy); sc++; } }
  const spread = sc ? sp / sc : 0.3;
  const thirds = Math.min(...[[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]].map(([px, py]) => Math.hypot(cx - px, cy - py)));
  // sharpness map: laplacian energy centre vs border
  let eC = 0, nC = 0, eB = 0, nB = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const lap = Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - W] - L[i + W]);
    const dx = x / W - cx, dy = y / H - cy;
    if (Math.hypot(dx, dy) < 0.18) { eC += lap * lap; nC++; } else if (Math.hypot(dx, dy) > 0.32) { eB += lap * lap; nB++; }
  }
  const bokeh = Math.log10(((eC / Math.max(nC, 1)) + 1e-6) / ((eB / Math.max(nB, 1)) + 1e-6));
  // horizon: strongest row-wise vertical gradient
  let best = 0, bestY = 0.5, tot = 0;
  for (let y = 2; y < H - 2; y++) {
    let g = 0; for (let x = 0; x < W; x++) g += Math.abs(blur[(y + 1) * W + x] - blur[(y - 1) * W + x]);
    g /= W; tot += g; if (g > best) { best = g; bestY = y / H; }
  }
  const horizonK = best / Math.max(tot / (H - 4), 1e-5);
  let top = 0, bot = 0, t3 = Math.floor(H / 3);
  for (let y = 0; y < t3; y++) for (let x = 0; x < W; x++) top += L[y * W + x];
  for (let y = H - t3; y < H; y++) for (let x = 0; x < W; x++) bot += L[y * W + x];
  const topBottom = (top - bot) / (t3 * W);
  let sym = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) sym += Math.abs(L[y * W + x] - L[y * W + W - 1 - x]);
  const symmetry = 1 - sym / (H * W / 2);
  const reg = (x0, y0, x1, y1) => { let s = 0, n = 0; for (let y = Math.floor(y0 * H); y < y1 * H; y++) for (let x = Math.floor(x0 * W); x < x1 * W; x++) { s += L[y * W + x]; n++; } return s / Math.max(n, 1); };
  const corners = (reg(0, 0, 0.15, 0.15) + reg(0.85, 0, 1, 0.15) + reg(0, 0.85, 0.15, 1) + reg(0.85, 0.85, 1, 1)) / 4;
  const vignette = corners / Math.max(reg(0.35, 0.35, 0.65, 0.65), 0.02);
  const f = { bright: mean, contrast: std, shadows: sh / N, highlights: hi / N, sat: sS / N, colorful, warmth: warm / N, tint: tint / N, cx, cy, thirds, spread, bokeh, horizonY: bestY, horizonK, topBottom, symmetry, vignette };
  return { f, vec: FEATURES.map(k => f[k.key]) };
}
function centerBias(x, y) { return 0.6 + 0.4 * Math.exp(-((x - 0.5) ** 2 + (y - 0.5) ** 2) / 0.18); }
function boxBlur(src, W, H, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let s = 0, n = 0; for (let x = -r; x < W + r; x++) { if (x + r < W) { s += src[y * W + Math.min(W - 1, x + r)]; n++; } if (x - r - 1 >= 0) { s -= src[y * W + x - r - 1]; n--; } if (x >= 0 && x < W) tmp[y * W + x] = s / n; } }
  for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let y = -r; y < H + r; y++) { if (y + r < H) { s += tmp[Math.min(H - 1, y + r) * W + x]; n++; } if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * W + x]; n--; } if (y >= 0 && y < H) out[y * W + x] = s / n; } }
  return out;
}

export function thumbOf(src, size = 72) {
  const c = drawToCanvas(src, size, size);
  return c.toDataURL('image/jpeg', 0.62);
}

// ------------------------------------------------------------------ learner
// A one-class model: per-feature mean/spread learned from liked photos, weighted by how consistent
// each feature is across the set, plus a nearest-neighbour term so several distinct styles can coexist.
export class Learner {
  constructor(samples = []) { this.samples = samples; }
  get n() { return this.samples.length; }
  stats() {
    const n = this.samples.length; if (!n) return null;
    const k = FEATURES.length;
    const mu = new Array(k).fill(0), sd = new Array(k).fill(0);
    for (const s of this.samples) s.f.forEach((v, i) => mu[i] += v / n);
    for (const s of this.samples) s.f.forEach((v, i) => sd[i] += (v - mu[i]) ** 2 / Math.max(1, n - 1));
    const sig = sd.map((v, i) => Math.max(Math.sqrt(v), FEATURES[i].floor));
    const w = sig.map((s, i) => 1 / (1 + 3 * s / (FEATURES[i].hi - FEATURES[i].lo)));
    return { mu, sig, w };
  }
  score(vec) {
    const st = this.stats(); if (!st || this.n < 3) return null;
    let num = 0, den = 0; const z = [];
    vec.forEach((v, i) => { const zi = (v - st.mu[i]) / st.sig[i]; z.push(zi); num += st.w[i] * Math.min(zi * zi, 16); den += st.w[i]; });
    const dist = num / den;
    const nn = this.samples.map(s => { let q = 0; s.f.forEach((v, i) => { q += st.w[i] * Math.min(((v - vec[i]) / st.sig[i]) ** 2, 16); }); return q / den; }).sort((a, b) => a - b);
    const knn = nn.slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(3, nn.length);
    const s = 100 * (0.6 * Math.exp(-dist / 3) + 0.4 * Math.exp(-knn / 4));
    return { score: Math.round(s), z, st, advice: advise(z, st, vec) };
  }
}
function advise(z, st, vec) {
  const idx = FEATURES.map((f, i) => ({ i, k: f.key, z: z[i], wz: Math.abs(z[i]) * st.w[i] })).filter(o => Math.abs(o.z) > 1.1).sort((a, b) => b.wz - a.wz).slice(0, 3);
  const T = {
    bright: (s) => s < 0 ? 'Ảnh tối hơn bộ ảnh bạn thích: thử bù sáng thêm ⅔–1 EV.' : 'Ảnh sáng hơn gu đã học: thử bù sáng −⅔ EV.',
    contrast: (s) => s < 0 ? 'Tương phản thấp hơn gu của bạn: thử Picture Style có tương phản cao hoặc ánh sáng xiên.' : 'Tương phản gắt hơn gu đã học: tìm ánh sáng mềm hơn.',
    shadows: (s) => s < 0 ? 'Bộ ảnh mẫu có nhiều mảng tối sâu hơn (low-key).' : 'Có nhiều vùng tối bị mất chi tiết hơn bộ ảnh mẫu.',
    highlights: (s) => s > 0 ? 'Nhiều điểm cháy sáng hơn bộ ảnh mẫu: giảm phơi sáng.' : 'Bộ ảnh mẫu có vùng sáng mạnh hơn (high-key).',
    sat: (s) => s < 0 ? 'Màu nhạt hơn gu của bạn: thử Landscape hoặc Rực rỡ.' : 'Màu đậm hơn gu đã học: thử Neutral hoặc Portrait.',
    colorful: (s) => s < 0 ? 'Ảnh ít màu hơn bộ ảnh bạn thích.' : 'Ảnh nhiều màu hơn gu đã học.',
    warmth: (s) => s < 0 ? 'Màu lạnh hơn gu của bạn: đặt WB Bóng râm/Trời mây hoặc tăng K.' : 'Màu ấm hơn gu đã học: hạ K hoặc dùng WB Nắng.',
    tint: () => 'Sắc xanh lá/hồng lệch so với bộ ảnh mẫu.',
    cx: (s) => s < 0 ? 'Chủ thể lệch trái nhiều hơn thói quen bố cục của bạn.' : 'Chủ thể lệch phải nhiều hơn thói quen bố cục của bạn.',
    cy: (s) => s < 0 ? 'Chủ thể nằm cao hơn bộ ảnh mẫu.' : 'Chủ thể nằm thấp hơn bộ ảnh mẫu.',
    thirds: (s) => s > 0 ? 'Chủ thể xa các điểm 1/3 hơn bộ ảnh bạn thích.' : 'Bộ ảnh mẫu đặt chủ thể tự do hơn, ít theo 1/3.',
    spread: (s) => s < 0 ? 'Chủ thể nhỏ hơn: tiến lại gần hoặc zoom vào.' : 'Chủ thể to hơn bộ ảnh mẫu: lùi ra để có thêm khung cảnh.',
    bokeh: (s) => s < 0 ? 'Hậu cảnh chưa mờ như gu của bạn: mở khẩu lớn hơn hoặc đứng gần mẫu hơn.' : 'Bộ ảnh mẫu thường nét đều cả khung: khép khẩu.',
    horizonY: (s) => s < 0 ? 'Đường chân trời cao hơn thói quen của bạn.' : 'Đường chân trời thấp hơn thói quen của bạn.',
    horizonK: () => 'Độ rõ của đường chân trời khác bộ ảnh mẫu.',
    topBottom: (s) => s < 0 ? 'Bộ ảnh mẫu thường có bầu trời sáng hơn tiền cảnh.' : 'Phần trời quá sáng so với bộ ảnh mẫu.',
    symmetry: () => 'Mức đối xứng khác bộ ảnh mẫu.',
    vignette: (s) => s < 0 ? 'Góc ảnh tối hơn bộ ảnh mẫu.' : 'Bộ ảnh mẫu có tối góc rõ hơn.',
  };
  return idx.map(o => T[o.k](o.z));
}

// ------------------------------------------------------------------ MoveNet
let poseModelP = null;
function injectScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Không nạp được ' + src)); document.head.append(s); });
}
export function poseModelLoaded() { return !!poseModelP; }
export function loadPoseModel(onStatus) {
  if (poseModelP) return poseModelP;
  poseModelP = (async () => {
    onStatus?.('Đang nạp TensorFlow.js…');
    if (!window.tf) await injectScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    const tf = window.tf;
    try { await tf.setBackend('webgl'); } catch { await tf.setBackend('cpu'); }
    await tf.ready();
    onStatus?.('Đang nạp MoveNet (4.6 MB)…');
    const res = await fetch('./models/movenet.json');
    if (!res.ok) throw new Error('Không tải được model MoveNet');
    const j = await res.json();
    const s = atob(j.weightData); const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    const model = await tf.loadGraphModel(tf.io.fromMemory({ modelTopology: j.modelTopology, weightSpecs: j.weightSpecs, weightData: u.buffer, format: j.format, signature: j.signature }));
    tf.tidy(() => model.execute(tf.zeros([1, 192, 192, 3], 'int32')));
    onStatus?.('MoveNet sẵn sàng (' + tf.getBackend() + ')');
    return model;
  })();
  poseModelP.catch(() => { poseModelP = null; });
  return poseModelP;
}

export const KP = ['nose', 'eyeL', 'eyeR', 'earL', 'earR', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
export const SKELETON = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [0, 1], [0, 2], [1, 3], [2, 4]];

async function runRect(model, src, W, H, rx, ry, rw, rh) {
  const tf = window.tf;
  const c = document.createElement('canvas'); c.width = c.height = 192;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 192, 192);
  const S = Math.max(rw, rh), k = 192 / S;
  const ox = (192 - rw * k) / 2, oy = (192 - rh * k) / 2;
  g.drawImage(src, rx, ry, rw, rh, ox, oy, rw * k, rh * k);
  const out = tf.tidy(() => model.execute(tf.browser.fromPixels(c).toInt().expandDims(0)));
  const arr = await out.array(); out.dispose();
  return arr[0][0].map(([y, x, s]) => ({ x: (rx + (x * 192 - ox) / k) / W, y: (ry + (y * 192 - oy) / k) / H, score: s }));
}

// Two passes: whole frame, then a crop around the person for precision. Returns normalised keypoints.
export async function detectPose(src) {
  const model = await loadPoseModel();
  const W = src.videoWidth || src.naturalWidth || src.width, H = src.videoHeight || src.naturalHeight || src.height;
  let kps = await runRect(model, src, W, H, 0, 0, W, H);
  const good = kps.filter(p => p.score > 0.2);
  if (good.length >= 5) {
    let x0 = Math.min(...good.map(p => p.x)) * W, x1 = Math.max(...good.map(p => p.x)) * W;
    let y0 = Math.min(...good.map(p => p.y)) * H, y1 = Math.max(...good.map(p => p.y)) * H;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sz = Math.max(x1 - x0, y1 - y0) * 1.35 + 20;
    const rx = clamp(cx - sz / 2, 0, W - 1), ry = clamp(cy - sz / 2, 0, H - 1);
    const rw = Math.min(sz, W - rx), rh = Math.min(sz, H - ry);
    if (rw > 40 && rh > 40 && (rw < W * 0.9 || rh < H * 0.9)) {
      const k2 = await runRect(model, src, W, H, rx, ry, rw, rh);
      kps = k2.map((p, i) => (p.score >= kps[i].score * 0.8 ? p : kps[i]));
    }
  }
  return kps;
}

// 2D keypoints -> rough 3D landmarks in model space (metres for the 1.65 m reference model).
export function liftTo3D(kps, W, H) {
  const S = 1.65 / 1.745;
  const L = { upperArm: BONE_LEN.upperArm * S, foreArm: BONE_LEN.foreArm * S, thigh: BONE_LEN.thigh * S, shin: BONE_LEN.shin * S, torso: BONE_LEN.torso * S, shW: BONE_LEN.shoulderW * S };
  const ok = (i) => kps[i] && kps[i].score > 0.25;
  let pts = kps.map(p => ({ x: p.x * W, y: p.y * H, s: p.score }));
  const away = ok(5) && ok(6) && pts[5].x < pts[6].x - 0.01 * W && !(ok(0) && kps[0].score > 0.45);
  if (away) pts = pts.map(p => ({ ...p, x: W - p.x }));
  const P = (i) => pts[i];
  const midSh = { x: (P(5).x + P(6).x) / 2, y: (P(5).y + P(6).y) / 2 };
  const midHip = ok(11) && ok(12) ? { x: (P(11).x + P(12).x) / 2, y: (P(11).y + P(12).y) / 2 } : { x: midSh.x, y: midSh.y + Math.abs(P(5).x - P(6).x) * 1.4 };
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const torso2 = d2(midSh, midHip);
  const cand = [torso2 / L.torso];
  if (ok(5) && ok(6)) cand.push(d2(P(5), P(6)) / L.shW * 0.95);
  if (ok(11) && ok(13) && ok(15)) cand.push((d2(P(11), P(13)) + d2(P(13), P(15))) / (L.thigh + L.shin));
  const px = Math.max(...cand.filter(v => isFinite(v) && v > 0)) || 100;
  const to3 = (p, z = 0) => [(p.x - midHip.x) / px, -(p.y - midHip.y) / px, z];
  // body yaw from shoulder foreshortening; direction from where the nose points
  const shW2 = ok(5) && ok(6) ? d2(P(5), P(6)) / px : L.shW;
  // depth is only inferred when a bone is clearly foreshortened; body proportions vary too much below that
  const depthFrom = (len, l2) => { if (l2 >= len * 0.86) return 0; const k = clamp((0.86 * len - l2) / (0.26 * len), 0, 1); return Math.sqrt(Math.max(0, len * len - l2 * l2)) * k * k * (3 - 2 * k); };
  let yaw = Math.acos(clamp(shW2 / (L.shW * 0.85), 0, 1));
  if (ok(0) && P(0).x < midSh.x) yaw = -yaw;
  const lean = depthFrom(L.torso, torso2 / px);
  const out = {};
  out.shoulderL = to3(P(5), -L.shW / 2 * Math.sin(yaw) + lean); out.shoulderR = to3(P(6), L.shW / 2 * Math.sin(yaw) + lean);
  out.hipL = ok(11) ? to3(P(11), -0.09 * S * Math.sin(yaw)) : [0.09 * S, 0, 0]; out.hipR = ok(12) ? to3(P(12), 0.09 * S * Math.sin(yaw)) : [-0.09 * S, 0, 0];
  if (!ok(5)) out.shoulderL = [L.shW / 2, L.torso, 0]; if (!ok(6)) out.shoulderR = [-L.shW / 2, L.torso, 0];
  const child = (from, i, len, sign, fallback) => {
    if (!ok(i)) return [from[0] + fallback[0] * len, from[1] + fallback[1] * len, from[2] + fallback[2] * len];
    const p = to3(P(i));
    const dx = p[0] - from[0], dy = p[1] - from[1];
    const l2 = Math.hypot(dx, dy);
    const dz = depthFrom(len, l2) * sign;
    if (l2 > len) { const k = len / l2; return [from[0] + dx * k, from[1] + dy * k, from[2]]; }
    return [p[0], p[1], from[2] + dz];
  };
  out.elbowL = child(out.shoulderL, 7, L.upperArm, 1, [0.1, -1, 0]); out.wristL = child(out.elbowL, 9, L.foreArm, 1, [0, -1, 0.1]);
  out.elbowR = child(out.shoulderR, 8, L.upperArm, 1, [-0.1, -1, 0]); out.wristR = child(out.elbowR, 10, L.foreArm, 1, [0, -1, 0.1]);
  out.kneeL = child(out.hipL, 13, L.thigh, 1, [0, -1, 0]); out.ankleL = child(out.kneeL, 15, L.shin, -1, [0, -1, 0]);
  out.kneeR = child(out.hipR, 14, L.thigh, 1, [0, -1, 0]); out.ankleR = child(out.kneeR, 16, L.shin, -1, [0, -1, 0]);
  const shMid = [(out.shoulderL[0] + out.shoulderR[0]) / 2, (out.shoulderL[1] + out.shoulderR[1]) / 2, (out.shoulderL[2] + out.shoulderR[2]) / 2];
  if (ok(3) && ok(4)) { const e = to3({ x: (P(3).x + P(4).x) / 2, y: (P(3).y + P(4).y) / 2 }); out.head = [e[0], e[1], shMid[2]]; }
  else if (ok(0)) { const n = to3(P(0)); out.head = [n[0], n[1] - 0.02, shMid[2]]; }
  else out.head = [shMid[0], shMid[1] + 0.2, shMid[2]];
  // make sure the head sits above the neck even for a tilted head
  if (out.head[1] < shMid[1] + 0.05) out.head[1] = shMid[1] + 0.08;
  return { kp3: out, away, quality: kps.filter(p => p.score > 0.3).length / 17 };
}

// ------------------------------------------------------------------ avatar from photo
const isSkin = (r, g, b) => {
  const y = 0.299 * r + 0.587 * g + 0.114 * b, cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return y > 45 && cb > 77 && cb < 130 && cr > 133 && cr < 178;
};
function sampleRect(data, W, H, x0, y0, x1, y1, filter) {
  const xs = [], ys = [], zs = [];
  x0 = Math.floor(clamp(x0, 0, W - 1)); x1 = Math.floor(clamp(x1, 0, W - 1)); y0 = Math.floor(clamp(y0, 0, H - 1)); y1 = Math.floor(clamp(y1, 0, H - 1));
  const step = Math.max(1, Math.floor(Math.max(x1 - x0, y1 - y0) / 40));
  for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
    const i = (y * W + x) * 4; const r = data[i], g = data[i + 1], b = data[i + 2];
    if (filter && !filter(r, g, b)) continue;
    xs.push(r); ys.push(g); zs.push(b);
  }
  if (xs.length < 3) return null;
  const med = (a) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)];
  return [med(xs), med(ys), med(zs)];
}
const dist3 = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 999);

export async function analyzeAvatar(img, onStatus) {
  const c = drawToCanvas(img, 640, 640);
  const W = c.width, H = c.height;
  const data = c.getContext('2d').getImageData(0, 0, W, H).data;
  let kps = null, method = 'MoveNet';
  try { await loadPoseModel(onStatus); kps = await detectPose(c); } catch (e) { method = 'màu da (không nạp được MoveNet)'; }
  const P = (i) => ({ x: kps[i].x * W, y: kps[i].y * H, ok: kps[i].score > 0.25 });
  const boxes = [];
  let face, shL, shR, hipL, hipR;
  if (kps && P(5).ok && P(6).ok) {
    const eyes = [1, 2].map(P).filter(p => p.ok);
    const ears = [3, 4].map(P).filter(p => p.ok);
    const nose = P(0);
    shL = P(5); shR = P(6);
    const shoulderW = Math.abs(shL.x - shR.x);
    const fc = nose.ok ? nose : { x: (shL.x + shR.x) / 2, y: Math.min(shL.y, shR.y) - shoulderW * 0.55 };
    const fw = ears.length === 2 ? Math.abs(ears[0].x - ears[1].x) * 1.05 : eyes.length === 2 ? Math.abs(eyes[0].x - eyes[1].x) * 2.4 : shoulderW * 0.42;
    face = { x: fc.x, y: fc.y, w: fw, h: fw * 1.3 };
    hipL = P(11); hipR = P(12);
  } else {
    // fallback: largest skin area in the top half is the face
    let sx = 0, sy = 0, n = 0, minX = W, maxX = 0;
    for (let y = 0; y < H * 0.6; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; if (isSkin(data[i], data[i + 1], data[i + 2])) { sx += x; sy += y; n++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); } }
    const fx = n ? sx / n : W / 2, fy = n ? sy / n : H * 0.25, fw = n ? Math.min(W * 0.4, Math.sqrt(n * 4) * 0.9) : W * 0.2;
    face = { x: fx, y: fy, w: fw, h: fw * 1.3 };
    shL = { x: fx + fw * 1.1, y: fy + fw * 1.3, ok: true }; shR = { x: fx - fw * 1.1, y: fy + fw * 1.3, ok: true };
    hipL = { x: fx + fw * 0.6, y: fy + fw * 3.6, ok: fy + fw * 3.6 < H }; hipR = { x: fx - fw * 0.6, y: fy + fw * 3.6, ok: hipL.ok };
    if (method === 'MoveNet') method = 'màu da (không thấy đủ khớp vai)';
  }
  const skin = sampleRect(data, W, H, face.x - face.w * 0.28, face.y - face.h * 0.05, face.x + face.w * 0.28, face.y + face.h * 0.3, isSkin) || sampleRect(data, W, H, face.x - face.w * 0.2, face.y, face.x + face.w * 0.2, face.y + face.h * 0.2);
  boxes.push({ label: 'Da', x: face.x - face.w * 0.28, y: face.y - face.h * 0.05, w: face.w * 0.56, h: face.h * 0.35, color: skin });
  const hairTop = sampleRect(data, W, H, face.x - face.w * 0.3, face.y - face.h * 0.78, face.x + face.w * 0.3, face.y - face.h * 0.5, (r, g, b) => !isSkin(r, g, b));
  boxes.push({ label: 'Tóc', x: face.x - face.w * 0.3, y: face.y - face.h * 0.78, w: face.w * 0.6, h: face.h * 0.28, color: hairTop });
  const shY = (shL.y + shR.y) / 2;
  const beside = [sampleRect(data, W, H, face.x - face.w * 0.75, shY - face.h * 0.15, face.x - face.w * 0.5, shY + face.h * 0.25), sampleRect(data, W, H, face.x + face.w * 0.5, shY - face.h * 0.15, face.x + face.w * 0.75, shY + face.h * 0.25)];
  const chin = [sampleRect(data, W, H, face.x - face.w * 0.68, face.y + face.h * 0.1, face.x - face.w * 0.52, face.y + face.h * 0.35), sampleRect(data, W, H, face.x + face.w * 0.52, face.y + face.h * 0.1, face.x + face.w * 0.68, face.y + face.h * 0.35)];
  const hairAtShoulder = beside.filter(c2 => dist3(c2, hairTop) < 55).length;
  const hairAtChin = chin.filter(c2 => dist3(c2, hairTop) < 55).length;
  const hairStyle = hairAtShoulder >= 1 ? 'long' : hairAtChin >= 1 ? 'bob' : 'short';
  const torsoX0 = Math.min(shL.x, shR.x), torsoX1 = Math.max(shL.x, shR.x), tw = torsoX1 - torsoX0;
  const hipY = hipL.ok ? (hipL.y + hipR.y) / 2 : Math.min(H - 1, shY + tw * 1.4);
  const top = sampleRect(data, W, H, torsoX0 + tw * 0.25, shY + (hipY - shY) * 0.15, torsoX1 - tw * 0.25, shY + (hipY - shY) * 0.7);
  boxes.push({ label: 'Áo', x: torsoX0 + tw * 0.25, y: shY + (hipY - shY) * 0.15, w: tw * 0.5, h: (hipY - shY) * 0.55, color: top });
  let sleeves = 'tshirt';
  if (kps && P(7).ok && P(9).ok) {
    const e = P(7), wr = P(9);
    const fore = sampleRect(data, W, H, (e.x + wr.x) / 2 - 4, (e.y + wr.y) / 2 - 4, (e.x + wr.x) / 2 + 4, (e.y + wr.y) / 2 + 4);
    sleeves = fore && !isSkin(...fore) && dist3(fore, top) < 70 ? 'shirt' : 'tshirt';
  }
  let bottom = null, bottomType = 'pants', topType = sleeves;
  if (kps && P(11).ok && P(13).ok) {
    const h = P(11), k = P(13);
    bottom = sampleRect(data, W, H, Math.min(h.x, k.x) - 6, h.y + (k.y - h.y) * 0.25, Math.max(h.x, k.x) + 6, h.y + (k.y - h.y) * 0.7);
    boxes.push({ label: 'Quần/váy', x: Math.min(h.x, k.x) - 6, y: h.y + (k.y - h.y) * 0.25, w: Math.abs(h.x - k.x) + 12, h: (k.y - h.y) * 0.45, color: bottom });
    const kneeMid = P(14).ok ? sampleRect(data, W, H, Math.min(P(13).x, P(14).x) + 3, (P(13).y + P(14).y) / 2 - 6, Math.max(P(13).x, P(14).x) - 3, (P(13).y + P(14).y) / 2 + 6) : null;
    const shin = P(15).ok ? sampleRect(data, W, H, (k.x + P(15).x) / 2 - 4, (k.y + P(15).y) / 2 - 4, (k.x + P(15).x) / 2 + 4, (k.y + P(15).y) / 2 + 4) : null;
    const shinSkin = shin && isSkin(...shin);
    if (kneeMid && dist3(kneeMid, bottom) < 50 && shinSkin) bottomType = 'skirt';
    else if (shinSkin) bottomType = 'shorts';
    if (bottom && dist3(bottom, top) < 28 && bottomType === 'skirt') topType = 'dress';
  }
  const shoes = kps && P(15).ok ? sampleRect(data, W, H, P(15).x - 8, P(15).y + 2, P(15).x + 8, P(15).y + 16) : null;
  const ratio = hipL.ok ? tw / Math.max(10, Math.abs(hipL.x - hipR.x)) : 1.6;
  const gender = hairStyle === 'short' && ratio > 1.55 ? 'm' : 'f';
  const hex = (c2, d) => (c2 ? rgbToHex(...c2) : d);
  const params = {
    name: 'Mẫu từ ảnh', gender, height: gender === 'm' ? 1.73 : 1.63, build: clamp(0.85 + (ratio - 1.5) * 0.3, 0.85, 1.2),
    skin: hex(skin, '#d9a882'), hair: { style: hairStyle, color: hex(hairTop, '#1c1410') }, eyes: '#2a1a12',
    top: { type: topType, color: hex(top, '#e9e4da') }, bottom: { type: bottomType, color: hex(bottom || top, '#3a4256') }, shoes: hex(shoes, '#2a2522'), lips: '#b0605a',
  };
  return { params, kps, W, H, canvas: c, boxes, method };
}
