// "Chụp lại ảnh mẫu": the player brings photos they love and the AI works out how each was taken: where the
// person stood and how, the camera's height and distance, focal length, aperture, the light. Each photo then
// becomes a level: the photo itself is the backdrop seen from the photographer's spot, the person is painted
// out and replaced by the 3D model in the same pose, and shots are judged by how close they come to it.
import { clamp, drawToCanvas, fmtN } from './util.js';
import { extractFeatures, FEATURES, liftTo3D } from './ai.js';
import { retarget } from './character.js';
import { readCollection } from './photoscene.js';

export const EYE_H = [1.58, 1.02, 0.42]; // the photographer's eye heights in the game
const HEIGHT_TXT = ['đứng', 'quỳ', 'sát đất'];
const HEAD = 0.23, MODEL_EYE = 1.48; // metres: head height, the 3D model's eye height
const FRAMING_TXT = { full: 'toàn thân', three: 'ba phần tư người', half: 'nửa người', head: 'cận mặt' };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(xs.length, 1);
const DEG = 180 / Math.PI;

// ------------------------------------------------------------------ reading one reference photo
export function analyseTarget(img, kps) {
  const W = img.width, H = img.height, aspect = W / H;
  const { f, vec } = extractFeatures(img);
  const light = readCollection([img]);
  const ok = (i) => !!kps && kps[i]?.score > 0.3 && kps[i].x > 0.004 && kps[i].x < 0.996 && kps[i].y > 0.004 && kps[i].y < 0.996;
  const avg = (...is) => { const g = is.filter(ok); return g.length ? { x: mean(g.map(i => kps[i].x)), y: mean(g.map(i => kps[i].y)) } : null; };
  const person = [0, 1, 2, 5, 6].filter(ok).length >= 3;
  const hy = f.horizonK > 1.6 ? clamp(f.horizonY, 0.05, 0.95) : null;
  const strong = f.bokeh > 0.9, weak = f.bokeh < 0.25;
  const est = { aspect, person, f: vec, bright: f.bright, warmth: f.warmth, sat: f.sat, hy, bokeh: f.bokeh, kind: light.kind, kindName: light.kindName, kelvin: light.kelvin, sceneEV: light.sceneEV, sky: light.sky, ground: light.ground, hemiI: light.hemiI, sunI: light.sun.I, lum: light.lum };
  let tanV;
  if (person) {
    const eye = avg(1, 2) || avg(0), sh = avg(5, 6), hip = avg(11, 12), knee = avg(13, 14), ankle = avg(15, 16);
    const earW = ok(3) && ok(4) ? Math.abs(kps[3].x - kps[4].x) / aspect * 1.6 : null;
    const headFrac = clamp(sh ? Math.abs(sh.y - eye.y) / 0.9 : earW || 0.15, 0.025, 0.9);
    const framing = ankle ? 'full' : knee ? 'three' : hip ? 'half' : 'head';
    const F = { head: strong ? 105 : 85, half: strong ? 85 : weak ? 50 : 70, three: strong ? 70 : 50, full: strong ? 50 : weak ? 28 : 35 }[framing];
    tanV = (aspect >= 1 ? 12 : 18) / F;
    const N = strong ? 1.8 : f.bokeh > 0.5 ? 2.8 : f.bokeh > 0.15 ? 4 : 8;
    const D = clamp(HEAD / (headFrac * 2 * tanV), 0.8, 25);
    // the horizon crosses a standing person at the camera's height; the head size gives the metre scale
    let h = MODEL_EYE;
    if (hy != null) h = MODEL_EYE - (hy - eye.y) * (HEAD / headFrac);
    if (hy != null && ankle) h = (h + clamp((ankle.y - hy) / Math.max(ankle.y - eye.y, 0.05), 0, 1.4) * MODEL_EYE) / 2;
    h = clamp(h, 0.3, 2);
    const k = EYE_H.map((e, i) => [Math.abs(e - h), i]).sort((a, b) => a[0] - b[0])[0][1];
    // pitch that puts the model's eyes where the person's eyes are, from the game's camera height
    const el = Math.asin(clamp((MODEL_EYE - EYE_H[k]) / D, -0.95, 0.95));
    const pitch = el - Math.atan((0.5 - eye.y) * 2 * tanV);
    const az = Math.atan((eye.x - 0.5) * 2 * tanV * aspect);
    const Dh = D * Math.cos(el);
    // sitting: thighs nearer horizontal than vertical in the picture
    const legs = [[11, 13], [12, 14]].filter(([a, b]) => ok(a) && ok(b));
    const sitting = legs.length > 0 && legs.every(([a, b]) => Math.abs(kps[b].y - kps[a].y) < Math.abs(kps[b].x - kps[a].x) * aspect * 0.9);
    const { kp3, away } = liftTo3D(kps, W, H);
    const pose = retarget(kp3);
    pose.yawOffset = away ? 180 : 0;
    pose.lookCamera = !away && ok(1) && ok(2);
    Object.assign(est, { eye, headFrac, framing, F, N, D, hEst: h, k, pitch, az, spot: [Math.sin(az) * Dh, -Math.cos(az) * Dh], pose, away, sitting, kps: kps.map(p => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4), score: +p.score.toFixed(3) })) });
    est.light = lightFrom(img, est, light, tanV);
  } else {
    const F = strong ? 50 : 24;
    tanV = (aspect >= 1 ? 12 : 18) / F;
    const pitch = hy != null ? -Math.atan((0.5 - hy) * 2 * tanV) : 0;
    Object.assign(est, { F, N: strong ? 2.8 : 11, k: 0, pitch, az: 0, D: 8 });
    est.light = lightFrom(img, est, light, tanV);
  }
  est.tanV = tanV; est.tanH = tanV * aspect;
  est.lines = describe(est);
  return est;
}

// The light: the sun where the photo shows it; otherwise from which side of the face is brighter, or from
// behind the subject when the face is much darker than what surrounds the head.
function lightFrom(img, est, light, tanV) {
  const ph = light.photos[0];
  if (ph.sun) return { az: Math.atan((ph.sun.x - 0.5) * 2 * tanV * est.aspect), el: clamp((est.pitch + Math.atan((0.5 - ph.sun.y) * 2 * tanV)) * DEG, 3, 75), seen: true };
  let az = light.sun.az, el = light.sun.el, side = 0;
  if (est.person) {
    const c = drawToCanvas(img, 320, 320), g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height;
    const hp = est.headFrac * H, ex = est.eye.x * W, ey = est.eye.y * H;
    const lum = (x, y, w, h) => { const d = g.getImageData(clamp(Math.round(x), 0, W - 1), clamp(Math.round(y), 0, H - 1), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4) / 255; };
    const L = lum(ex - hp * 0.32, ey, hp * 0.22, hp * 0.3), R = lum(ex + hp * 0.1, ey, hp * 0.22, hp * 0.3);
    const face = (L + R) / 2, ring = (lum(ex - hp * 1.6, ey - hp * 1.2, hp * 0.5, hp * 0.5) + lum(ex + hp * 1.1, ey - hp * 1.2, hp * 0.5, hp * 0.5)) / 2;
    side = Math.abs(R - L) > 0.04 ? Math.sign(R - L) : 0;
    if (face < ring * 0.6) { az = (side || 1) * 25 / DEG; el = 12; return { az, el, seen: false, backlit: true }; }
    if (side) az = side * 115 / DEG;
  }
  return { az, el, seen: false, side };
}

// ------------------------------------------------------------------ what the AI guessed, in words
const near = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const thirdsComp = (v) => Math.round(clamp(v, -1.67, 1.67) * 3) / 3;
export function recipeSettings(est, dev, devAspect) {
  // match the vertical field of view, or the horizontal one when the photo is wider than the camera frame
  const tanV = est.aspect <= devAspect ? est.tanV : est.tanV * est.aspect / devAspect;
  const eq = 12 / tanV;
  const comp = thirdsComp((est.bright - 0.46) * 4);
  const mono = est.sat < 0.04;
  if (dev === 'canon') {
    const fa = eq / 1.6;
    let lens, focal;
    if (est.N <= 2.8 && fa >= 38 && fa <= 64) { lens = 'nifty'; focal = 50; }
    else if (fa < 18) { lens = 'wide'; focal = clamp(Math.round(fa), 10, 18); }
    else if (fa <= 55) { lens = 'kit'; focal = Math.round(fa); }
    else { lens = 'tele'; focal = clamp(Math.round(fa), 55, 250); }
    const wb = est.warmth > 0.08 ? 'shade' : est.warmth > 0.04 ? 'cloudy' : est.warmth < -0.04 ? 'fluor' : 'auto';
    return { lens, focal, mode: 'Av', N: near([1.8, 2, 2.8, 4, 5.6, 8, 11], Math.max(1.8, est.N / 1.6)), isoAuto: true, comp, wb, style: mono ? 'mono' : est.sat > 0.4 ? 'landscape' : 'standard', af: 'one', face: true };
  }
  const zoom = eq > 77 ? clamp(Math.round(eq / 77 * 3 * 2) / 2, 3, 6) : near([0.5, 1, 2, 3], eq / 24 * (eq > 50 ? 1.04 : 1));
  return { zoom, mode: est.person && est.N <= 2.8 ? 'portrait' : 'photo', depthN: clamp(est.N, 1.4, 16), comp: near([-2, -1.67, -1.33, -1, -0.67, -0.33, 0, 0.33, 0.67, 1, 1.33, 1.67, 2], comp), style: mono ? 'mono' : est.warmth > 0.06 ? 'warm' : est.sat > 0.4 ? 'vibrant' : 'standard', face: true };
}
function settingsTxt(s, dev) {
  if (dev === 'canon') return `${s.lens === 'nifty' ? 'EF 50mm f/1.8' : `${{ kit: 'EF-S 18-55', wide: 'EF-S 10-18', tele: 'EF-S 55-250' }[s.lens]} ở ${s.focal}mm`} · Av ${fmtN(s.N)}${s.comp ? ` · bù ${s.comp > 0 ? '+' : '−'}${Math.abs(s.comp).toFixed(1).replace('.0', '')} EV` : ''}${s.wb !== 'auto' ? ' · WB ' + { shade: 'Bóng râm', cloudy: 'Trời mây', fluor: 'Huỳnh quang' }[s.wb] : ''}${s.style === 'mono' ? ' · đen trắng' : ''}`;
  return `${s.zoom}× · ${s.mode === 'portrait' ? `Chân dung ƒ${s.depthN}` : 'Ảnh'}${s.comp ? ` · phơi sáng ${s.comp > 0 ? '+' : '−'}${Math.abs(s.comp).toFixed(1)}` : ''}${s.style !== 'standard' ? ' · phong cách ' + { mono: 'Đen trắng', warm: 'Ấm', vibrant: 'Rực rỡ' }[s.style] : ''}`;
}
function describe(est) {
  const L = est.light, out = [];
  const dir = (a) => { const d = ((a * DEG % 360) + 540) % 360 - 180; return Math.abs(d) < 40 ? 'phía sau mẫu (ngược sáng)' : Math.abs(d) > 140 ? 'sau lưng người chụp' : d < 0 ? 'bên trái khung' : 'bên phải khung'; };
  if (est.person) {
    out.push(`Người trong ảnh: khung ${FRAMING_TXT[est.framing]}, mắt ở ${Math.round(est.eye.x * 100)}% ngang · ${Math.round(est.eye.y * 100)}% dọc; ${est.away ? 'quay lưng về máy' : 'dáng đã chép sang mẫu 3D'}.`);
    out.push(`Ống kính khoảng ${est.F}mm (quy đổi full-frame), xóa phông ${est.bokeh > 0.9 ? 'mạnh' : est.bokeh > 0.4 ? 'vừa' : 'nhẹ'} nên khẩu khoảng f/${est.N}.`);
    out.push(`Máy cao khoảng ${est.hEst.toFixed(1)} m (tầm ${HEIGHT_TXT[est.k]}), cách mẫu khoảng ${est.D.toFixed(1)} m, ${Math.abs(est.pitch * DEG) < 2 ? 'để ngang' : est.pitch > 0 ? `ngẩng lên ${Math.round(est.pitch * DEG)}°` : `chúc xuống ${Math.round(-est.pitch * DEG)}°`}.`);
  } else {
    out.push(`Không thấy người: ảnh phong cảnh, góc khoảng ${est.F}mm${est.hy != null ? `, đường chân trời ở ${Math.round(est.hy * 100)}% chiều cao` : ''}.`);
  }
  out.push(`Ánh sáng: ${est.kindName}, ${est.kelvin}K, ${L.seen ? 'mặt trời có trong ảnh' : L.backlit ? 'mặt mẫu tối hơn nền nên đoán là ngược sáng' : 'nguồn sáng chính từ ' + dir(L.az)}.`);
  out.push(`Cài đặt gợi ý · Canon: ${settingsTxt(recipeSettings(est, 'canon', 1.5), 'canon')} · iPhone: ${settingsTxt(recipeSettings(est, 'iphone', 4 / 3), 'iphone')}`);
  return out;
}

// ------------------------------------------------------------------ level objectives and likeness
export function refObjectives(est) {
  const o = [];
  if (est.person) {
    o.push({ id: 'refEye', text: 'Mắt mẫu ở đúng chỗ như ảnh gốc (lệch ≤ 6% khung)', max: 0.06 });
    o.push({ id: 'refSize', text: `Cỡ khung như ảnh gốc (khung ${FRAMING_TXT[est.framing]})` });
    o.push({ id: 'refBlur', text: est.N <= 2.8 ? 'Xóa phông mạnh như ảnh gốc' : 'Độ nét hậu cảnh giống ảnh gốc' });
    o.push({ id: 'refPose', text: 'Dáng mẫu giống ảnh gốc (từ 75% trở lên)', min: 75 });
  } else if (est.hy != null) o.push({ id: 'refHorizon', text: `Đường chân trời ở khoảng ${Math.round(est.hy * 100)}% chiều cao như ảnh gốc`, max: 0.05 });
  o.push({ id: 'refTone', text: 'Độ sáng và tông màu giống ảnh gốc' });
  o.push({ id: 'refLike', text: 'Giống ảnh gốc từ 70% trở lên', min: 70 });
  return o;
}
export function refHints(est) {
  const s = (d, a) => settingsTxt(recipeSettings(est, d, a), d);
  return [
    est.person ? `Đứng sao cho mẫu ở khung ${FRAMING_TXT[est.framing]}, mắt mẫu ở khoảng ${Math.round(est.eye.x * 100)}% chiều ngang và ${Math.round(est.eye.y * 100)}% chiều dọc. Máy ở tầm ${HEIGHT_TXT[est.k]} (phím C).` : `Giữ đường chân trời thẳng${est.hy != null ? ` và đặt nó ở khoảng ${Math.round(est.hy * 100)}% chiều cao khung` : ''}.`,
    `Ảnh gốc dùng ống khoảng ${est.F}mm quy đổi, khẩu khoảng f/${est.N}. Xóa phông càng mạnh thì càng cần tiêu cự dài và khẩu lớn.`,
    `Canon: ${s('canon', 1.5)}. iPhone: ${s('iphone', 4 / 3)}. Chỗ đứng: ngay giữa bối cảnh, nhìn thẳng về phía ảnh gốc.`,
  ];
}
// Map a point of the reference into the camera frame when both share their vertical (or horizontal) field.
export function toFrame(est, devAspect, p) {
  return est.aspect <= devAspect ? { x: 0.5 + (p.x - 0.5) * est.aspect / devAspect, y: p.y } : { x: p.x, y: 0.5 + (p.y - 0.5) * devAspect / est.aspect };
}
// The part of a shot that corresponds to the reference, for comparing the two images.
export function cropLike(shot, est) {
  const W = shot.width, H = shot.height, a = W / H;
  const w = est.aspect <= a ? Math.round(H * est.aspect) : W, h = est.aspect <= a ? H : Math.round(W / est.aspect);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(shot, (W - w) / 2, (H - h) / 2, w, h, 0, 0, w, h);
  return c;
}
const LIKE_W = { bright: 2, contrast: 1, shadows: 0.5, highlights: 0.5, sat: 1, colorful: 1, warmth: 1.5, tint: 0.5, cx: 2, cy: 2, thirds: 0.5, spread: 1.5, bokeh: 1.5, horizonY: 1, horizonK: 0.3, topBottom: 1, symmetry: 0.5, vignette: 0.5 };
export function likeness(a, b) {
  let s = 0, w = 0;
  FEATURES.forEach((F, i) => { const k = LIKE_W[F.key] ?? 1, d = clamp((a[i] - b[i]) / (F.hi - F.lo), -1, 1); s += k * d * d; w += k; });
  return Math.round(100 * Math.exp(-s / w * 12));
}

// ------------------------------------------------------------------ painting the person out
// A body-shaped mask from the keypoints, filled by push-pull from the pixels around it. The 3D model stands
// on that spot, so the patch only has to be plausible at its edges.
function personMask(kps, W, H, headFrac, skirt) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  const hp = headFrac * H;
  const P = (i) => (kps[i] && kps[i].score > 0.2 ? [kps[i].x * W, kps[i].y * H] : null);
  const seg = (a, b, w) => { const p = P(a), q = P(b); if (!p || !q) return; g.lineWidth = w; g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); };
  const poly = (ids, w) => { const ps = ids.map(P).filter(Boolean); if (ps.length < 3) return; g.lineWidth = w; g.beginPath(); ps.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); g.stroke(); };
  poly([5, 6, 12, 11], hp * 0.7); poly([11, 12, 14, 13], hp * 0.55);
  // a skirt or dress spreads well past the legs: a flared trapezoid from the hips to the lowest leg point
  if (skirt) {
    const hl = P(11), hr = P(12), low = [15, 16, 13, 14].map(P).filter(Boolean);
    if (hl && hr && low.length) {
      const y1 = Math.max(...low.map(p => p[1])) + hp * 0.3, cx = (hl[0] + hr[0]) / 2, hw = Math.abs(hl[0] - hr[0]) / 2 + hp * 0.5, bw = hw + (y1 - hl[1]) * 0.45;
      g.beginPath(); g.moveTo(cx - hw, Math.min(hl[1], hr[1])); g.lineTo(cx + hw, Math.min(hl[1], hr[1])); g.lineTo(cx + bw, y1); g.lineTo(cx - bw, y1); g.closePath(); g.fill();
    }
  }
  for (const [a, b] of [[5, 7], [7, 9], [6, 8], [8, 10]]) seg(a, b, hp * 0.62);
  for (const [a, b] of [[11, 13], [13, 15], [12, 14], [14, 16]]) seg(a, b, hp * 0.8);
  const eye = [1, 2].map(P).filter(Boolean), head = eye.length ? [eye.reduce((s, p) => s + p[0], 0) / eye.length, eye.reduce((s, p) => s + p[1], 0) / eye.length] : P(0);
  if (head) {
    g.beginPath(); g.ellipse(head[0], head[1] - hp * 0.12, hp * 0.75, hp * 0.9, 0, 0, Math.PI * 2); g.fill();
    const sh = [5, 6].map(P).filter(Boolean);
    if (sh.length) { const y1 = Math.max(...sh.map(p => p[1])); g.fillRect(head[0] - hp * 0.75, head[1], hp * 1.5, Math.max(0, y1 - head[1] + hp * 0.6)); }
  }
  for (const i of [9, 10]) { const p = P(i); if (p) { g.beginPath(); g.arc(p[0], p[1], hp * 0.5, 0, Math.PI * 2); g.fill(); } }
  for (const i of [15, 16]) { const p = P(i); if (p) { g.beginPath(); g.ellipse(p[0], p[1] + hp * 0.2, hp * 0.55, hp * 0.45, 0, 0, Math.PI * 2); g.fill(); } }
  return c;
}
function pushPull(rgb, w, W, H) {
  const levels = [{ rgb, w, W, H }];
  while (levels.at(-1).W > 1 || levels.at(-1).H > 1) {
    const f = levels.at(-1), W2 = Math.ceil(f.W / 2), H2 = Math.ceil(f.H / 2);
    const c = new Float32Array(W2 * H2 * 3), ws = new Float32Array(W2 * H2);
    for (let y = 0; y < f.H; y++) for (let x = 0; x < f.W; x++) {
      const i = y * f.W + x, j = (y >> 1) * W2 + (x >> 1), k = f.w[i];
      if (!k) continue;
      c[j * 3] += f.rgb[i * 3] * k; c[j * 3 + 1] += f.rgb[i * 3 + 1] * k; c[j * 3 + 2] += f.rgb[i * 3 + 2] * k; ws[j] += k;
    }
    for (let j = 0; j < W2 * H2; j++) if (ws[j]) { c[j * 3] /= ws[j]; c[j * 3 + 1] /= ws[j]; c[j * 3 + 2] /= ws[j]; ws[j] = Math.min(1, ws[j]); }
    levels.push({ rgb: c, w: ws, W: W2, H: H2 });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const f = levels[l], q = levels[l + 1];
    for (let y = 0; y < f.H; y++) for (let x = 0; x < f.W; x++) {
      const i = y * f.W + x, k = f.w[i];
      if (k >= 1) continue;
      // bilinear sample of the coarser level
      const u = clamp((x + 0.5) / 2 - 0.5, 0, q.W - 1), v = clamp((y + 0.5) / 2 - 0.5, 0, q.H - 1);
      const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(q.W - 1, x0 + 1), y1 = Math.min(q.H - 1, y0 + 1), fx = u - x0, fy = v - y0;
      for (let ch = 0; ch < 3; ch++) {
        const s = (q.rgb[(y0 * q.W + x0) * 3 + ch] * (1 - fx) + q.rgb[(y0 * q.W + x1) * 3 + ch] * fx) * (1 - fy) + (q.rgb[(y1 * q.W + x0) * 3 + ch] * (1 - fx) + q.rgb[(y1 * q.W + x1) * 3 + ch] * fx) * fy;
        f.rgb[i * 3 + ch] = f.rgb[i * 3 + ch] * k + s * (1 - k);
      }
      f.w[i] = 1;
    }
  }
  return levels[0].rgb;
}
export function paintOut(img, est, maxW = 2048) {
  const full = drawToCanvas(img, maxW, maxW);
  if (!est.person || !est.kps) return full;
  const W = full.width, H = full.height;
  const mask = personMask(est.kps, W, H, est.headFrac, est.outfit?.custom && (est.outfit.custom.dress || est.outfit.custom.bottom === 'skirt'));
  const sw = Math.min(360, W), sh = Math.round(H * sw / W);
  const small = drawToCanvas(full, sw, sh), ms = drawToCanvas(mask, sw, sh);
  const d = small.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh), m = ms.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
  const n = sw * sh, rgb = new Float32Array(n * 3), w = new Float32Array(n);
  for (let i = 0; i < n; i++) { rgb[i * 3] = d.data[i * 4]; rgb[i * 3 + 1] = d.data[i * 4 + 1]; rgb[i * 3 + 2] = d.data[i * 4 + 2]; w[i] = m[i * 4] > 20 ? 0 : 1; }
  const out = pushPull(rgb, w, sw, sh);
  for (let i = 0; i < n; i++) { d.data[i * 4] = out[i * 3]; d.data[i * 4 + 1] = out[i * 3 + 1]; d.data[i * 4 + 2] = out[i * 3 + 2]; d.data[i * 4 + 3] = 255; }
  small.getContext('2d').putImageData(d, 0, 0);
  // feathered patch: the filled colours, softened, only inside the mask
  const patch = document.createElement('canvas'); patch.width = W; patch.height = H;
  const pg = patch.getContext('2d');
  pg.filter = `blur(${Math.round(W / sw)}px)`; pg.drawImage(small, 0, 0, W, H); pg.filter = 'none';
  pg.globalCompositeOperation = 'destination-in'; pg.filter = `blur(${Math.max(2, Math.round(est.headFrac * H * 0.12))}px)`; pg.drawImage(mask, 0, 0); pg.filter = 'none';
  full.getContext('2d').drawImage(patch, 0, 0);
  return full;
}

// How alike two poses are: limb directions compared segment by segment (keypoints in the reference's frame).
const SEGS = [[5, 7], [7, 9], [6, 8], [8, 10], [11, 13], [13, 15], [12, 14], [14, 16], [5, 6], [11, 12], ['sh', 'hip'], [1, 2]];
export function poseLike(a, b, aspect) {
  if (!a || !b) return null;
  const ok = (k, i) => i === 'sh' ? ok(k, 5) && ok(k, 6) : i === 'hip' ? ok(k, 11) && ok(k, 12) : k[i]?.score > 0.3;
  const P = (k, i) => i === 'sh' ? { x: (k[5].x + k[6].x) / 2, y: (k[5].y + k[6].y) / 2 } : i === 'hip' ? { x: (k[11].x + k[12].x) / 2, y: (k[11].y + k[12].y) / 2 } : k[i];
  let s = 0, n = 0;
  for (const [i, j] of SEGS) {
    if (!ok(a, i) || !ok(a, j) || !ok(b, i) || !ok(b, j)) continue;
    const pa = P(a, i), qa = P(a, j), pb = P(b, i), qb = P(b, j);
    const d = Math.atan2(qa.y - pa.y, (qa.x - pa.x) * aspect) - Math.atan2(qb.y - pb.y, (qb.x - pb.x) * aspect);
    const ad = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    s += Math.max(0, 1 - ad / (Math.PI / 2)); n++;
  }
  return n >= 4 ? Math.round(s / n * 100) : null;
}

// ------------------------------------------------------------------ what the person is wearing
// Median colours of body regions laid out by the keypoints, compared with the face's skin and the background
// beside the body: sleeve length, dress or top + skirt or trousers, hem length, denim.
export function readOutfit(img, kps, headFrac) {
  const c = drawToCanvas(img, 360, 360), W = c.width, H = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const ok = (i) => kps[i]?.score > 0.3 && kps[i].x > 0 && kps[i].x < 1 && kps[i].y > 0 && kps[i].y < 1;
  const P = (i) => ({ x: kps[i].x * W, y: kps[i].y * H });
  const lerpP = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const hp = headFrac * H;
  // median colour of a small disc
  const med = (p, r) => {
    if (!p) return null;
    const rs = [], gs = [], bs = [];
    for (let y = Math.max(0, Math.round(p.y - r)); y <= Math.min(H - 1, Math.round(p.y + r)); y++) for (let x = Math.max(0, Math.round(p.x - r)); x <= Math.min(W - 1, Math.round(p.x + r)); x++) {
      if ((x - p.x) ** 2 + (y - p.y) ** 2 > r * r) continue;
      const i = (y * W + x) * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
    }
    if (rs.length < 3) return null;
    const m = (a) => a.sort((u, v) => u - v)[a.length >> 1];
    return [m(rs), m(gs), m(bs)];
  };
  const dist = (a, b) => { if (!a || !b) return 999; const r = (a[0] + b[0]) / 2; return Math.sqrt((2 + r / 256) * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + (2 + (255 - r) / 256) * (a[2] - b[2]) ** 2); };
  const same = (a, b) => dist(a, b) < 75;
  const both = (i, j, t, r) => [ok(i) && ok(j) ? med(lerpP(P(i), P(j), t), r) : null];
  const avg = (cs) => { cs = cs.filter(Boolean); return cs.length ? [0, 1, 2].map(k => Math.round(cs.reduce((s, c) => s + c[k], 0) / cs.length)) : null; };
  const eye = ok(1) && ok(2) ? lerpP(P(1), P(2), 0.5) : ok(0) ? P(0) : null;
  const skin = eye ? med({ x: eye.x, y: eye.y + hp * 0.28 }, hp * 0.08) : null;
  const shM = ok(5) && ok(6) ? lerpP(P(5), P(6), 0.5) : null, hipM = ok(11) && ok(12) ? lerpP(P(11), P(12), 0.5) : null;
  const top = shM ? med(hipM ? lerpP(shM, hipM, 0.4) : { x: shM.x, y: shM.y + hp * 0.9 }, hp * 0.22) : null;
  // along each limb, nudged away from the body's midline so a hanging arm is not sampled on the torso
  const mid = shM ? shM.x : W / 2;
  const limb = (i, j, t, r) => { if (!ok(i) || !ok(j)) return null; const p = lerpP(P(i), P(j), t); p.x += Math.sign(p.x - mid) * hp * 0.05; return med(p, r); };
  const upper = avg([limb(5, 7, 0.5, hp * 0.05), limb(6, 8, 0.5, hp * 0.05)]);
  const fore = avg([limb(7, 9, 0.5, hp * 0.045), limb(8, 10, 0.5, hp * 0.045)]);
  const nearNeck = shM && eye ? med(lerpP(shM, { x: shM.x, y: eye.y }, -0.25), hp * 0.08) : null; // just below the collarbone line
  const thigh = avg([...both(11, 13, 0.4, hp * 0.1), ...both(12, 14, 0.4, hp * 0.1)]);
  const knee = avg([...both(11, 13, 0.92, hp * 0.07), ...both(12, 14, 0.92, hp * 0.07)]);
  const shin = avg([...both(13, 15, 0.55, hp * 0.07), ...both(14, 16, 0.55, hp * 0.07)]);
  const gap = ok(13) && ok(14) && hipM ? med(lerpP(hipM, lerpP(P(13), P(14), 0.5), 0.75), hp * 0.07) : null;
  const bg = hipM ? avg([med({ x: hipM.x - hp * 2.6, y: hipM.y }, hp * 0.2), med({ x: hipM.x + hp * 2.6, y: hipM.y }, hp * 0.2)]) : null;
  // skin: close to the face's colour, or inside the usual YCbCr skin range (arms in sun or shade differ from the face)
  const ycc = (c) => { const [r, g, b] = c, y = 0.299 * r + 0.587 * g + 0.114 * b, cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b; return y > 40 && cb > 77 && cb < 132 && cr > 132 && cr < 180; };
  const isSkin = (c) => !!c && ((skin && dist(c, skin) < 70) || ycc(c));
  const o = { neck: 'round', sleeve: 0.26, bottom: 'pants', len: 'ankle', dress: false, denim: false };
  // sleeves: skin on the upper arm means sleeveless; fabric down the forearm means long sleeves
  if (upper) { if (isSkin(upper)) o.sleeve = 0; else if (fore && !isSkin(fore) && same(fore, upper)) o.sleeve = 1; }
  if (o.sleeve === 0) o.neck = isSkin(nearNeck) ? 'tube' : 'round';
  let bottomC = thigh;
  if (thigh && top && same(thigh, top) && !isSkin(thigh)) o.dress = true;
  // fabric across the gap between the legs: a skirt or dress; background or skin there: trousers or shorts
  const skirtish = gap && thigh && same(gap, thigh) && !(bg && same(gap, bg) && !same(thigh, bg));
  if (o.dress || skirtish) o.bottom = 'skirt';
  const fabricAt = (c) => c && !isSkin(c) && (!bg || !same(c, bg) || same(c, bottomC));
  if (o.bottom === 'skirt') o.len = fabricAt(shin) && same(shin, bottomC) ? 'ankle' : fabricAt(knee) && same(knee, bottomC) ? 'midi' : thigh && isSkin(knee) ? 'mini' : 'knee';
  else { o.len = fabricAt(shin) && (!bottomC || same(shin, bottomC)) ? 'ankle' : 'shorts'; if (o.len === 'shorts') o.bottom = 'shorts'; }
  if (!thigh) { o.bottom = 'pants'; bottomC = [44, 44, 50]; }
  const hex = (c) => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  const c1 = top || [235, 235, 235], c2 = o.dress ? c1 : bottomC || [44, 44, 50];
  o.denim = !o.dress && c2[2] > c2[0] + 18 && c2[2] > 70 && c2[2] < 200 && o.bottom !== 'skirt';
  const words = [o.sleeve === 0 ? (o.neck === 'tube' ? 'áo cúp ngực' : 'áo sát nách') : o.sleeve === 1 ? 'áo tay dài' : 'áo tay ngắn',
    o.dress ? `váy liền ${{ mini: 'ngắn', knee: 'ngang gối', midi: 'quá gối', ankle: 'dài' }[o.len]}` : o.bottom === 'skirt' ? `chân váy ${{ mini: 'ngắn', knee: 'ngang gối', midi: 'quá gối', ankle: 'dài' }[o.len]}` : o.bottom === 'shorts' ? 'quần short' : o.denim ? 'quần jean' : 'quần dài'];
  // hair: the darkest of a few samples above the forehead
  let hair = null;
  if (eye) for (const [dx, dy] of [[0, -0.34], [-0.22, -0.26], [0.22, -0.26], [0, -0.42]]) { const c = med({ x: eye.x + dx * hp, y: eye.y + dy * hp }, hp * 0.07); if (c && !isSkin(c) && (!hair || c[0] + c[1] + c[2] < hair[0] + hair[1] + hair[2])) hair = c; }
  return { id: 'custom', custom: o, colors: [hex(c1), hex(c2)], hair: hair ? hex(hair) : null, hat: 'none', text: o.dress ? words[1] + (o.sleeve === 1 ? ' tay dài' : o.sleeve === 0 ? ' không tay' : ' tay ngắn') : words.join(' + ') };
}

// ------------------------------------------------------------------ guessing the place, for building a 3D map
// Without a vision model (playing locally) the place is read from colour and structure outside the person:
// greenery above (trees) or low (bushes), saturated blossoms, a flat blue band under the horizon (sea), grey
// vertical structure (buildings or a wall), evenly repeating horizontal edges (steps), and the ground's colour.
export function guessMap(img, est, opts = {}) {
  const c = drawToCanvas(img, 200, 200), W = c.width, H = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  // the person's box, kept out of every count
  let box = null;
  if (est.person && est.kps) {
    const ps = est.kps.filter(p => p.score > 0.3);
    const x0 = Math.min(...ps.map(p => p.x)), x1 = Math.max(...ps.map(p => p.x)), y0 = Math.min(...ps.map(p => p.y)), y1 = Math.max(...ps.map(p => p.y));
    const pad = est.headFrac * 0.9;
    box = { x0: x0 - pad / est.aspect, x1: x1 + pad / est.aspect, y0: y0 - pad * 1.2, y1: Math.min(1, y1 + pad * 0.5) };
  }
  const inPerson = (u, v) => box && u > box.x0 && u < box.x1 && v > box.y0 && v < box.y1;
  const hsl = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l]; const dd = mx - mn, s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn); let h = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; return [h * 60, s, l]; };
  const hy = est.hy ?? 0.5;
  const zone = (v0, v1) => ({ n: 0, green: 0, flower: 0, fl: [0, 0, 0], grey: 0, blue: 0, rgb: [0, 0, 0], tex: 0, v0, v1 });
  const Z = { top: zone(0, 0.3), mid: zone(0.3, 0.7), low: zone(0.7, 1), sea: zone(hy, Math.min(1, hy + 0.12)) };
  let vEdge = 0, hEdge = 0, nE = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const u = x / W, v = y / H; if (inPerson(u, v)) continue;
    const i = (y * W + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2], [h, s, l] = hsl(r, g, b);
    const L = (k) => (d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11);
    const gx = Math.abs(L(i + 4) - L(i - 4)), gy = Math.abs(L(i + W * 4) - L(i - W * 4));
    if (v > 0.15 && v < 0.85) { vEdge += gx > 30 && gy < 12 ? 1 : 0; hEdge += gy > 30 && gx < 12 ? 1 : 0; nE++; }
    for (const z of Object.values(Z)) {
      if (v < z.v0 || v >= z.v1) continue;
      z.n++; z.rgb[0] += r; z.rgb[1] += g; z.rgb[2] += b;
      if (h > 65 && h < 170 && s > 0.18 && l > 0.08 && l < 0.75) z.green++;
      if (s > 0.42 && l > 0.35 && l < 0.88 && (h > 285 || h < 22 || (h > 38 && h < 62))) { z.flower++; z.fl[0] += r; z.fl[1] += g; z.fl[2] += b; }
      if (s < 0.16) z.grey++;
      if (b > r + 12 && b >= g - 8 && s > 0.12) z.blue++;
      z.tex += gx + gy;
    }
  }
  const f = (z, k) => z.n ? z[k] / z.n : 0, mean = (z) => z.rgb.map(v => Math.round(v / Math.max(z.n, 1)));
  const hex = (c) => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  // steps: horizontal edges that repeat at a steady spacing in the lower half
  const prof = new Float32Array(H);
  for (let y = 1; y < H - 1; y++) { let s = 0, n = 0; for (let x = 0; x < W; x++) { if (inPerson(x / W, y / H)) continue; const i = (y * W + x) * 4, j = i + W * 4, k = i - W * 4; s += Math.abs(d[j] + d[j + 1] + d[j + 2] - d[k] - d[k + 1] - d[k + 2]); n++; } prof[y] = n ? s / n : 0; }
  let stairs = 0;
  { const y0 = Math.floor(H * 0.45), seg = prof.slice(y0), m = seg.reduce((a, b) => a + b, 0) / seg.length, z = seg.map(v => v - m);
    const den = z.reduce((a, b) => a + b * b, 0) || 1;
    for (let lag = Math.round(H * 0.03); lag <= Math.round(H * 0.12); lag++) { let s = 0; for (let i = 0; i + lag < z.length; i++) s += z[i] * z[i + lag]; stairs = Math.max(stairs, s / den); } }
  const time = est.kind === 'night' ? 'night' : est.kind === 'golden' ? 'golden' : est.kind === 'overcast' ? 'overcast' : est.kind === 'indoor' ? 'indoor' : 'day';
  const skyish = est.kind !== 'indoor';
  const els = [];
  const seaSmooth = Z.sea.n && Z.sea.tex / Z.sea.n < 9;
  const sea = est.hy != null && skyish && f(Z.sea, 'green') < 0.2 && (f(Z.sea, 'blue') > 0.45 || seaSmooth);
  if (sea) els.push({ kind: 'sea', where: 'behind', dist: 10 });
  const gTop = f(Z.top, 'green') + f(Z.mid, 'green') * 0.6, gLow = f(Z.mid, 'green') + f(Z.low, 'green') * 0.5;
  if (gTop > 0.12) els.push({ kind: 'trees', where: 'behind', dist: est.bokeh > 0.8 ? 10 : 6, amount: clamp(gTop * 2, 0.3, 1) });
  if (gLow > 0.15) els.push({ kind: 'bushes', where: 'behind', dist: 3, amount: clamp(gLow * 2, 0.3, 1) });
  const flowers = f(Z.mid, 'flower') + f(Z.low, 'flower');
  if (flowers > 0.04) { const n = Z.mid.flower + Z.low.flower || 1; els.push({ kind: 'flowers', where: f(Z.low, 'flower') > f(Z.mid, 'flower') ? 'front' : 'behind', dist: 2, amount: clamp(flowers * 5, 0.3, 1), color: hex([0, 1, 2].map(k => (Z.mid.fl[k] + Z.low.fl[k]) / n)) }); }
  const vert = nE ? vEdge / nE : 0, horiz = nE ? hEdge / nE : 0;
  const greyMid = f(Z.mid, 'grey') + f(Z.top, 'grey') * 0.5;
  // steps, walls and buildings are left to a vision model: from pixels alone paths and waves look like steps
  if (opts.structures && !sea && stairs > 0.5 && horiz > 0.025 && f(Z.low, 'green') < 0.25) els.push({ kind: 'stairs', where: 'behind', dist: 1.2, steps: 9, color: hex(mean(Z.low)) });
  if (opts.structures && !sea && greyMid > 0.35 && vert > 0.012) els.push(skyish ? { kind: 'buildings', where: 'behind', dist: 14, amount: 0.7, color: hex(mean(Z.mid)) } : { kind: 'wall', where: 'behind', dist: 2.5, color: hex(mean(Z.mid)), style: vert > 0.03 ? 'brick' : 'plain' });
  if (time === 'night') els.push({ kind: 'lamp-posts', where: 'around' }, ...(f(Z.top, 'flower') > 0.02 ? [{ kind: 'lanterns', where: 'behind' }] : []));
  // ground from the bottom band
  const [gh, gs, gl] = hsl(...mean(Z.low));
  const gtype = sea && gl > 0.3 ? 'sand' : f(Z.low, 'green') > 0.3 ? 'grass' : est.kind === 'indoor' ? 'wood' : gs < 0.12 ? (gl < 0.25 ? 'asphalt' : 'stone') : gh > 30 && gh < 60 && gl > 0.55 ? 'sand' : 'dirt';
  const place = est.kind === 'indoor' ? 'room' : sea ? 'beach' : els.some(e => e.kind === 'stairs') ? 'stairs' : els.some(e => e.kind === 'buildings') ? 'street' : gTop > 0.12 || gLow > 0.15 ? 'park' : 'open';
  const subjectOn = els.some(e => e.kind === 'stairs') && est.person && est.sitting ? 'stairs' : 'ground';
  const spec = { place, time, ground: { type: gtype, color: hex(mean(Z.low)) }, elements: els, subjectOn, seed: Math.floor(Math.random() * 1000), by: 'máy' };
  spec.lines = describeMap(spec);
  return spec;
}
const PLACE_TXT = { beach: 'bãi biển', park: 'công viên, vườn cây', garden: 'vườn hoa', stairs: 'bậc thang', street: 'phố', room: 'trong nhà', cafe: 'quán cà phê', studio: 'studio', lake: 'hồ', field: 'cánh đồng', open: 'khoảng trống ngoài trời' };
const EL_TXT = { sea: 'biển', lake: 'hồ', trees: 'cây', bushes: 'bụi cây', flowers: 'hoa', stairs: 'bậc thang', wall: 'tường', buildings: 'nhà cửa', fence: 'hàng rào', railing: 'lan can', columns: 'cột', bench: 'ghế', 'lamp-posts': 'cột đèn', lanterns: 'đèn lồng', mountains: 'núi', pots: 'chậu hoa' };
const WHERE_TXT = { behind: 'phía sau', left: 'bên trái', right: 'bên phải', front: 'phía trước', around: 'xung quanh' };
const GROUND_TXT = { grass: 'cỏ', sand: 'cát', stone: 'đá', tiles: 'gạch lát', asphalt: 'đường nhựa', wood: 'sàn gỗ', dirt: 'đất' };
const TIME_TXT = { day: 'ban ngày', golden: 'giờ vàng', overcast: 'trời râm', night: 'ban đêm', indoor: 'trong nhà' };
export function describeMap(spec) {
  return [
    `Khung cảnh: ${PLACE_TXT[spec.place] || spec.place}, ${TIME_TXT[spec.time] || spec.time}, nền ${GROUND_TXT[spec.ground?.type] || spec.ground?.type}${spec.by ? ` (${spec.by === 'claude' ? 'Claude nhìn ảnh' : 'máy tự đoán'})` : ''}`,
    spec.elements?.length ? `Dựng thêm: ${spec.elements.map(e => `${EL_TXT[e.kind] || e.kind} ${WHERE_TXT[e.where] || ''}`.trim()).join(', ')}` : 'Không thấy vật thể nổi bật quanh mẫu',
  ];
}
