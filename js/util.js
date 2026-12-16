import * as THREE from 'three';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const deg = (r) => r * 180 / Math.PI;
export const rad = (d) => d * Math.PI / 180;

export function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// 2D gradient noise, roughly in [-0.7, 0.7]
export function makeNoise2D(seed = 1) {
  const rnd = mulberry32(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rnd() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const g = (ix, iy, dx, dy) => { const h = perm[ix + perm[iy]]; return gx[h] * dx + gy[h] * dy; };
    const u = fade(xf), v = fade(yf);
    const a = lerp(g(X, Y, xf, yf), g(X + 1, Y, xf - 1, yf), u);
    const b = lerp(g(X, Y + 1, xf, yf - 1), g(X + 1, Y + 1, xf - 1, yf - 1), u);
    return lerp(a, b, v);
  };
}

export function fbm(noise, x, y, oct = 5, lac = 2, gain = 0.5) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += noise(x * f, y * f) * a; n += a; a *= gain; f *= lac; }
  return s / n;
}

// Blackbody colour (Tanner Helland fit), returned as linear RGB normalised so 6500K = white.
function kelvinSRGB(K) {
  const t = K / 100; let r, g, b;
  if (t <= 66) {
    r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255;
  }
  return [clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255];
}
const toLin = (c) => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const W65 = kelvinSRGB(6500).map(toLin);
export function kelvinLinear(K) {
  const c = kelvinSRGB(K).map(toLin);
  return [c[0] / W65[0], c[1] / W65[1], c[2] / W65[2]];
}
export function kelvinColor(K, intensity = 1) {
  const c = kelvinLinear(K);
  const m = Math.max(c[0], c[1], c[2]);
  return new THREE.Color().setRGB(c[0] / m * intensity, c[1] / m * intensity, c[2] / m * intensity, THREE.LinearSRGBColorSpace);
}
// White-balance gains that neutralise an illuminant of K kelvin (green = 1).
export function wbGains(K) {
  const c = kelvinLinear(K);
  return [c[1] / c[0], 1, c[1] / c[2]];
}
// Estimate the colour temperature whose R/B ratio matches the given average.
const KTAB = [];
for (let K = 1800; K <= 12000; K += 100) { const c = kelvinLinear(K); KTAB.push([K, c[0] / c[2]]); }
export function estimateKelvin(r, b) {
  const ratio = r / Math.max(b, 1e-5);
  let best = 6500, bd = 1e9;
  for (const [K, rr] of KTAB) { const d = Math.abs(Math.log(rr) - Math.log(ratio)); if (d < bd) { bd = d; best = K; } }
  return best;
}

export function fmtShutter(t) {
  if (t >= 1) return (Math.round(t * 10) / 10).toString().replace('.', '″') + (Number.isInteger(Math.round(t * 10) / 10) ? '″' : '');
  if (t >= 0.3) return '0″' + Math.round(t * 10);
  return '1/' + Math.round(1 / t);
}
export function fmtN(n) { return 'f/' + (n >= 10 ? Math.round(n) : (Math.round(n * 10) / 10)); }
export function fmtISO(i) { return 'ISO ' + Math.round(i); }

export function nearestIndex(list, v, logScale = true) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < list.length; i++) {
    const d = logScale ? Math.abs(Math.log(list[i]) - Math.log(v)) : Math.abs(list[i] - v);
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

export function canvasTexture(size, draw, { repeat = 1, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

// Grainy detail texture, mid-grey around 0.8 so it can multiply a base colour.
export function detailTexture(seed, { size = 256, scale = 8, contrast = 0.35, speck = 0.15, tint = [1, 1, 1] } = {}) {
  const n = makeNoise2D(seed), rnd = mulberry32(seed + 7);
  return canvasTexture(size, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      // tileable fbm via 4-corner blend
      const fx = x / s, fy = y / s;
      const v = (f1(fx, fy) * (1 - fx) * (1 - fy) + f1(fx - 1, fy) * fx * (1 - fy) + f1(fx, fy - 1) * (1 - fx) * fy + f1(fx - 1, fy - 1) * fx * fy);
      let l = 0.8 + v * contrast + (rnd() - 0.5) * speck;
      const i = (y * s + x) * 4;
      img.data[i] = clamp(l * tint[0] * 255, 0, 255); img.data[i + 1] = clamp(l * tint[1] * 255, 0, 255); img.data[i + 2] = clamp(l * tint[2] * 255, 0, 255); img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    function f1(a, b) { return fbm(n, a * scale + 50, b * scale + 50, 4); }
  });
}

export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) { if (k == null || k === false) continue; e.append(k instanceof Node ? k : document.createTextNode(String(k))); }
  return e;
}

export function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }

export function loadImageFile(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => res({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Không đọc được ảnh này. Hãy thử JPG hoặc PNG.')); };
    img.src = url;
  });
}

export function drawToCanvas(src, maxW, maxH = maxW) {
  const w0 = src.videoWidth || src.naturalWidth || src.width, h0 = src.videoHeight || src.naturalHeight || src.height;
  const s = Math.min(1, maxW / w0, maxH / h0);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * s)); c.height = Math.max(1, Math.round(h0 * s));
  c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function rgbToHex(r, g, b) { return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join(''); }
export function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
