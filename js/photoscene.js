// "Bối cảnh từ bộ ảnh": the player drops a few photos taken in one place. The AI reads them (kind of light,
// where the sun or the brighter side is, colour temperature, horizon, palette) and the set becomes a scene:
// the photos are wrapped into a panorama projected on a dome with a flat floor, so the model stands on the
// photo's own ground and is lit to match. Collections and their readings are kept on this device.
import { clamp, drawToCanvas, rgbToHex } from './util.js';
import { extractFeatures } from './ai.js';
import { dbAll, dbPut, dbDelete } from './aishots.js';

export const MAX_PHOTOS = 6;
// the panorama covers this elevation range from the projection centre; rows map linearly to elevation
export const EL_TOP = 75 * Math.PI / 180, EL_BOT = -75 * Math.PI / 180;
const DEG = 180 / Math.PI;

const KINDS = {
  day: { name: 'Ngoài trời nắng', ev: 14, K: 5600, el: 42, sunI: 3.0, hemiI: 1.0, tip: 'Nắng gắt: xoay mẫu để nắng xiên 45° hoặc đưa mẫu vào bóng râm, chụp khẩu f/2.8–f/4.' },
  golden: { name: 'Giờ vàng', ev: 12, K: 3600, el: 8, sunI: 3.0, hemiI: 0.8, tip: 'Nắng thấp và ấm: thử ngược sáng viền tóc, đo sáng vào mặt và bù +1 EV.' },
  overcast: { name: 'Trời râm, ánh sáng mềm', ev: 12, K: 6500, el: 50, sunI: 0.7, hemiI: 2.0, tip: 'Ánh sáng mềm đều: hợp chân dung cận mặt, mở khẩu lớn để tách nền.' },
  indoor: { name: 'Trong nhà', ev: 8.5, K: 4200, el: 30, sunI: 1.6, hemiI: 1.0, tip: 'Thiếu sáng: ống 50mm f/1.8, ISO 800–1600, cho mẫu quay về phía cửa sổ hoặc nguồn sáng.' },
  night: { name: 'Ban đêm', ev: 5, K: 2800, el: 22, sunI: 0.6, hemiI: 0.35, tip: 'Đêm: mở khẩu lớn nhất, ISO 1600–3200, để đèn phía sau mẫu thành bokeh.' },
};

// ------------------------------------------------------------------ reading one photo
function readOne(img) {
  const c = drawToCanvas(img, 240, 240), W = c.width, H = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const { f } = extractFeatures(img);
  const hy = f.horizonK > 1.6 ? clamp(f.horizonY, 0.25, 0.8) : 0.55;
  let skyPx = 0, L = 0, Llin = 0, warm = 0, clip = 0, dark = 0, sx = 0, sy = 0, sn = 0, skyL = [0, 0], skyN = [0, 0], tex = 0, nTex = 0;
  const top = [0, 0, 0], bot = [0, 0, 0]; let nt = 0, nb = 0;
  const lumAt = (i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    L += l; Llin += Math.pow(l, 2.2); warm += r - b; if (l < 0.12) dark++;
    const v = y / H;
    // a sun is the brightest thing in frame even when it is yellow rather than clipped white
    if (l > 0.9 && Math.max(r, g, b) > 0.97) { clip++; if (v < hy) { sx += x / W; sy += v; sn++; } }
    if (v < hy) { const s = x < W / 2 ? 0 : 1; skyL[s] += l; skyN[s]++; }
    if (v < 0.25 && x < W - 1) { tex += Math.abs(lumAt(i + 4) - l); nTex++; if ((b > r + 0.02 && l > 0.3) || (l > 0.72 && Math.max(r, g, b) - Math.min(r, g, b) < 0.15)) skyPx++; }
    if (v < 0.15) { top[0] += r; top[1] += g; top[2] += b; nt++; }
    if (v > 0.85) { bot[0] += r; bot[1] += g; bot[2] += b; nb++; }
  }
  const N = W * H;
  // the sun: a compact clipped blob above the horizon (many scattered ones at night are lamps)
  let sun = null;
  if (sn > N * 0.0008 && sn < N * 0.08) {
    const cx = sx / sn, cy = sy / sn; let spread = 0, k = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (y / H < hy && lumAt(i) > 0.9 && Math.max(d[i], d[i + 1], d[i + 2]) > 247) { spread += Math.hypot(x / W - cx, y / H - cy); k++; } }
    if (spread / Math.max(k, 1) < 0.09) sun = { x: cx, y: cy };
  }
  const topC = top.map(v => v / Math.max(nt, 1)), botC = bot.map(v => v / Math.max(nb, 1));
  // sky: a smooth top band that is bluish or brighter than the ground, or a sun above the horizon
  const topL = 0.2126 * topC[0] + 0.7152 * topC[1] + 0.0722 * topC[2], botL = 0.2126 * botC[0] + 0.7152 * botC[1] + 0.0722 * botC[2];
  const smoothTop = tex / Math.max(nTex, 1) < 0.035;
  // or simply a top band that is mostly blue or bright and colourless (clouds, haze), even with branches across it
  const sky = smoothTop && (topC[2] > topC[0] * 1.02 && topL > 0.18 || topL > botL + 0.06) || (sun && sun.y < hy) || skyPx / Math.max(nTex, 1) > 0.35;
  return {
    w: img.width, h: img.height, aspect: img.width / img.height, hy, L: L / N, Llin: Llin / N, warm: warm / N, contrast: f.contrast, clip: clip / N, sun, sky: !!sky,
    topL, dark: dark / N, lamps: !sun && clip / N > 0.004,
    side: skyN[0] && skyN[1] ? Math.sign(skyL[1] / skyN[1] - skyL[0] / skyN[0]) || 1 : 1, top: topC, bot: botC,
  };
}

// five dominant colours over the whole set (k-means on a sample of pixels)
function palette(imgs) {
  const pts = [];
  for (const img of imgs) {
    const c = drawToCanvas(img, 80, 80), d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 16) pts.push([d[i], d[i + 1], d[i + 2]]);
  }
  let cs = [0, 1, 2, 3, 4].map(k => pts[Math.floor((k + 0.5) / 5 * pts.length)] || [128, 128, 128]);
  for (let it = 0; it < 8; it++) {
    const acc = cs.map(() => [0, 0, 0, 0]);
    for (const p of pts) { let bi = 0, bd = Infinity; cs.forEach((c, k) => { const dd = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (dd < bd) { bd = dd; bi = k; } }); const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }
    cs = acc.map((a, k) => a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3], a[3]] : cs[k]);
  }
  return cs.sort((a, b) => (b[3] || 0) - (a[3] || 0)).map(c => rgbToHex(c[0], c[1], c[2]));
}

const toLin = (c) => c.map(v => Math.pow(v, 2.2));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(xs.length, 1);

// Read the whole set: what kind of light, from where, how warm, where the horizon sits.
export function readCollection(imgs) {
  const per = imgs.map(readOne);
  const n = per.length, L = mean(per.map(p => p.L)), warm = mean(per.map(p => p.warm)), contrast = mean(per.map(p => p.contrast));
  const skies = per.filter(p => p.sky).length, sunAt = per.findIndex(p => p.sun);
  let kind;
  // night: a dark set, or a dark top band dotted with lamps (a lit face can fill a night portrait)
  const nightish = per.filter(p => p.L < 0.22 || (p.lamps && (p.topL < 0.3 || p.dark > 0.35))).length;
  if (sunAt < 0 && nightish >= n / 2 && (L < 0.2 || per.some(p => p.lamps))) kind = 'night';
  else if (!skies) kind = 'indoor';
  else if (warm > 0.07 || (sunAt >= 0 && per[sunAt].sun.y > per[sunAt].hy - 0.18)) kind = 'golden';
  else if (contrast < 0.15 && sunAt < 0 && Math.abs(warm) < 0.06) kind = 'overcast';
  else kind = 'day';
  const k = KINDS[kind];
  const slots = n === 1 ? 2 : n;
  // the light: the sun where a photo shows it, otherwise from behind the photographer on the brighter side
  let az, el = k.el, seen = false;
  if (sunAt >= 0) {
    const p = per[sunAt], ext = (2 * Math.PI / slots) / p.aspect;
    az = (sunAt + p.sun.x - 0.5) * 2 * Math.PI / slots;
    el = clamp((p.hy - p.sun.y) * ext * DEG, 3, 70); seen = true;
  } else az = per[0].side * 120 / DEG;
  const K = kind === 'indoor' ? (warm > 0.06 ? 3200 : warm > 0.02 ? 4000 : 5000) : clamp(k.K - warm * 6000, 2600, 7500);
  const sideTxt = (a) => { const d = ((a * DEG % 360) + 540) % 360 - 180; return Math.abs(d) < 30 ? 'phía trước mặt (ngược sáng)' : Math.abs(d) > 150 ? 'sau lưng người chụp' : d < 0 ? 'bên trái' : 'bên phải'; };
  const reading = {
    kind, kindName: k.name, sceneEV: k.ev, kelvin: Math.round(K / 100) * 100, sun: { az, el, seen, I: k.sunI }, hemiI: k.hemiI,
    sky: toLin(mean3(per.map(p => p.top))), ground: toLin(mean3(per.map(p => p.bot))),
    horizon: mean(per.map(p => p.hy)), lum: mean(per.map(p => p.Llin)), photos: per.map(p => ({ aspect: p.aspect, hy: p.hy, sun: p.sun })), palette: palette(imgs), tip: k.tip,
  };
  reading.lines = [
    `Loại cảnh: ${k.name} · khoảng EV ${k.ev} · ${reading.kelvin}K`,
    kind === 'indoor' || kind === 'night' ? `Nguồn sáng chính: ${sideTxt(az)}, cao khoảng ${Math.round(el)}°` : `${seen ? 'Thấy mặt trời trong ảnh' : 'Nắng đoán theo vùng trời sáng hơn'}: ${sideTxt(az)}, cao khoảng ${Math.round(el)}°`,
    `Đường chân trời: khoảng ${Math.round(reading.horizon * 100)}% chiều cao ảnh${n > 1 ? ` (trung bình ${n} ảnh)` : ''}`,
    `Gợi ý: ${k.tip}`,
  ];
  return reading;
}
function mean3(list) { return [0, 1, 2].map(i => mean(list.map(c => c[i]))); }

// ------------------------------------------------------------------ panorama
// The photos side by side around 360°, each keeping its angular aspect, horizons on one row; the sky above
// and the ground below each photo are its own edge rows stretched out, and neighbours crossfade at the seams.
export function panorama(imgs, reading, Wc = 4096) {
  const list = imgs.length === 1 ? [imgs[0], 'mirror'] : imgs;
  const n = list.length, slot = Wc / n, Hc = Math.round(Wc * (EL_TOP - EL_BOT) / (2 * Math.PI));
  const c = document.createElement('canvas'); c.width = Wc; c.height = Hc;
  const g = c.getContext('2d');
  const row = (el) => (EL_TOP - el) / (EL_TOP - EL_BOT) * Hc;
  const feather = slot * 0.08;
  const layer = document.createElement('canvas'); layer.width = Math.ceil(slot + 2 * feather); layer.height = Hc;
  const lg = layer.getContext('2d');
  for (let k = 0; k < n; k++) {
    const mirror = list[k] === 'mirror', img = mirror ? list[0] : list[k];
    const ph = reading.photos[mirror ? 0 : k];
    const ext = (2 * Math.PI / n) / ph.aspect;
    const y0 = row(ph.hy * ext), y1 = row((ph.hy - 1) * ext), w = layer.width, h = y1 - y0;
    lg.clearRect(0, 0, w, Hc);
    lg.save();
    if (mirror) { lg.translate(w, 0); lg.scale(-1, 1); }
    const iw = img.width, ih = img.height, edge = Math.max(2, Math.round(ih * 0.02));
    lg.drawImage(img, 0, 0, iw, edge, 0, 0, w, Math.max(1, y0 + 1));                 // sky: the top rows stretched up
    lg.drawImage(img, 0, ih - edge, iw, edge, 0, y1 - 1, w, Math.max(1, Hc - y1 + 1)); // ground: the bottom rows stretched down
    lg.drawImage(img, 0, 0, iw, ih, 0, y0, w, h);
    lg.restore();
    // soft edges so neighbouring photos blend instead of meeting at a hard seam
    lg.globalCompositeOperation = 'destination-in';
    const gr = lg.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(2 * feather / w, 'rgba(0,0,0,1)'); gr.addColorStop(1 - 2 * feather / w, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    lg.fillStyle = gr; lg.fillRect(0, 0, w, Hc);
    lg.globalCompositeOperation = 'source-over';
    const x = k * slot - feather;
    g.drawImage(layer, x, 0);
    if (x < 0) g.drawImage(layer, x + Wc, 0);
    if (x + w > Wc) g.drawImage(layer, x - Wc, 0);
  }
  // soften the stretched sky and ground a little
  const blur = document.createElement('canvas'); blur.width = Wc; blur.height = Hc;
  const bg = blur.getContext('2d'); bg.filter = 'blur(10px)'; bg.drawImage(c, 0, 0);
  const keepTop = row(Math.min(...reading.photos.map((p, i) => p.hy * (2 * Math.PI / n) / p.aspect))) - 4;
  const keepBot = row(Math.max(...reading.photos.map(p => (p.hy - 1) * (2 * Math.PI / n) / p.aspect))) + 4;
  g.drawImage(blur, 0, 0, Wc, Math.max(1, keepTop), 0, 0, Wc, Math.max(1, keepTop));
  g.drawImage(blur, 0, keepBot, Wc, Hc - keepBot, 0, keepBot, Wc, Hc - keepBot);
  return c;
}

// ------------------------------------------------------------------ storage
const STORE = 'collections';
export async function shrink(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const c = drawToCanvas(bmp, max, max);
  bmp.close?.();
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
}
export async function listCollections() { return (await dbAll(STORE)).sort((a, b) => a.at - b.at); }
export async function saveCollection(rec) { return dbPut(STORE, [rec]); }
export async function deleteCollection(id) { return dbDelete(STORE, [id]); }
export async function decodeAll(blobs) { return Promise.all(blobs.map(b => createImageBitmap(b))); }
