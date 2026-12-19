// Camera bodies, lenses and exposure maths.
import { clamp, nearestIndex } from './util.js';

export const SHUTTER_CANON = [30, 25, 20, 15, 13, 10, 8, 6, 5, 4, 3.2, 2.5, 2, 1.6, 1.3, 1, 0.8, 0.6, 0.5, 0.4, 0.3, 1 / 4, 1 / 5, 1 / 6, 1 / 8, 1 / 10, 1 / 13, 1 / 15, 1 / 20, 1 / 25, 1 / 30, 1 / 40, 1 / 50, 1 / 60, 1 / 80, 1 / 100, 1 / 125, 1 / 160, 1 / 200, 1 / 250, 1 / 320, 1 / 400, 1 / 500, 1 / 640, 1 / 800, 1 / 1000, 1 / 1250, 1 / 1600, 1 / 2000, 1 / 2500, 1 / 3200, 1 / 4000];
export const SHUTTER_PHONE = [1, 1 / 2, 1 / 3, 1 / 4, 1 / 6, 1 / 8, 1 / 10, 1 / 15, 1 / 20, 1 / 30, 1 / 45, 1 / 60, 1 / 90, 1 / 125, 1 / 180, 1 / 250, 1 / 350, 1 / 500, 1 / 750, 1 / 1000, 1 / 1500, 1 / 2000, 1 / 3000, 1 / 4000, 1 / 6000, 1 / 8000];
export const AP_STOPS = [1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22, 25, 29, 32, 36];
export const ISO_CANON = [100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600];
export const ISO_PHONE = [50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400];
export const EV_COMP = [-3, -2.67, -2.33, -2, -1.67, -1.33, -1, -0.67, -0.33, 0, 0.33, 0.67, 1, 1.33, 1.67, 2, 2.33, 2.67, 3];

export const WB_PRESETS = [
  { id: 'auto', name: 'AWB · Tự động', K: null },
  { id: 'day', name: 'Nắng · 5200K', K: 5200 },
  { id: 'shade', name: 'Bóng râm · 7000K', K: 7000 },
  { id: 'cloudy', name: 'Trời mây · 6000K', K: 6000 },
  { id: 'tungsten', name: 'Đèn sợi đốt · 3200K', K: 3200 },
  { id: 'fluor', name: 'Huỳnh quang · 4000K', K: 4000 },
  { id: 'kelvin', name: 'Tự chọn K', K: 'custom' },
];

// Picture styles / photographic styles: tone and colour rendering applied in the final pass.
export const STYLES = {
  canon: [
    { id: 'auto', name: 'Auto', contrast: 0.06, sat: 0.12, warm: 0, sharp: 0.35 },
    { id: 'standard', name: 'Standard', contrast: 0.06, sat: 0.1, warm: 0, sharp: 0.4 },
    { id: 'portrait', name: 'Portrait', contrast: 0.0, sat: 0.02, warm: 0.012, sharp: 0.2 },
    { id: 'landscape', name: 'Landscape', contrast: 0.1, sat: 0.24, warm: -0.004, sharp: 0.55 },
    { id: 'neutral', name: 'Neutral', contrast: -0.08, sat: -0.1, warm: 0, sharp: 0.1 },
    { id: 'faithful', name: 'Faithful', contrast: -0.04, sat: -0.04, warm: 0, sharp: 0.1 },
    { id: 'mono', name: 'Monochrome', contrast: 0.1, sat: 0, warm: 0, sharp: 0.4, mono: 1 },
  ],
  iphone: [
    { id: 'standard', name: 'Tiêu chuẩn', contrast: 0.05, sat: 0.1, warm: 0, sharp: 0.55 },
    { id: 'rich', name: 'Tương phản đậm', contrast: 0.16, sat: 0.12, warm: 0, sharp: 0.55 },
    { id: 'vibrant', name: 'Rực rỡ', contrast: 0.04, sat: 0.3, warm: 0, sharp: 0.55 },
    { id: 'warm', name: 'Ấm', contrast: 0.05, sat: 0.1, warm: 0.03, sharp: 0.55 },
    { id: 'cool', name: 'Mát', contrast: 0.05, sat: 0.08, warm: -0.03, sharp: 0.55 },
    { id: 'mono', name: 'Đen trắng', contrast: 0.12, sat: 0, warm: 0, sharp: 0.5, mono: 1 },
  ],
};

const canonLens = (o) => ({ kind: 'ef', ...o });
export const DEVICES = {
  canon: {
    id: 'canon', name: 'Canon EOS 800D', kind: 'dslr', aspect: 3 / 2,
    sensorW: 22.3, sensorH: 14.9, crop: 1.6, mp: 24.2,
    isoList: ISO_CANON, autoIsoMax: 6400, shutterList: SHUTTER_CANON,
    noise: 1.0, clipStops: 3.3, hdr: 0, afSpeed: 1,
    modes: ['A+', 'P', 'Tv', 'Av', 'M'],
    specs: 'APS-C 22.3×14.9mm · 24.2MP · ISO 100–25600 · 1/4000–30″ · AF 45 điểm',
    lenses: [
      canonLens({ id: 'kit', name: 'EF-S 18-55mm f/4-5.6 IS STM', fMin: 18, fMax: 55, nWide: 4, nTele: 5.6, nMax: 22, is: 4, minFocus: 0.25, vignette: 0.35 }),
      canonLens({ id: 'nifty', name: 'EF 50mm f/1.8 STM', fMin: 50, fMax: 50, nWide: 1.8, nTele: 1.8, nMax: 22, is: 0, minFocus: 0.35, vignette: 0.45 }),
      canonLens({ id: 'wide', name: 'EF-S 10-18mm f/4.5-5.6 IS STM', fMin: 10, fMax: 18, nWide: 4.5, nTele: 5.6, nMax: 22, is: 4, minFocus: 0.22, vignette: 0.5 }),
      canonLens({ id: 'tele', name: 'EF-S 55-250mm f/4-5.6 IS STM', fMin: 55, fMax: 250, nWide: 4, nTele: 5.6, nMax: 32, is: 4, minFocus: 0.85, vignette: 0.3 }),
    ],
    nd: [{ stops: 0, name: 'Không' }, { stops: 3, name: 'ND8 (−3 stop)' }, { stops: 6, name: 'ND64 (−6 stop)' }, { stops: 10, name: 'ND1000 (−10 stop)' }],
  },
  iphone: {
    id: 'iphone', name: 'iPhone 15 Pro', kind: 'phone', aspect: 4 / 3,
    isoList: ISO_PHONE, autoIsoMax: 6400, shutterList: SHUTTER_PHONE,
    clipStops: 3.6, hdr: 1, afSpeed: 1.6,
    modes: ['photo', 'portrait', 'night', 'pro'],
    specs: '48MP chính 24mm f/1.78 · 0.5× 13mm f/2.2 · 3× 77mm f/2.8 · Smart HDR 5',
    // f = real focal length (mm); sensor dims in mm; eq = 35mm-equivalent
    lenses: [
      { id: 'uw', label: '0.5×', name: 'Ultra Wide 13mm f/2.2', eq: 13, f: 2.22, N: 2.2, sensorW: 5.9, sensorH: 4.43, is: 1.5, minFocus: 0.03, noise: 3.0, vignette: 0.25 },
      { id: 'main', label: '1×', name: 'Main 24mm f/1.78', eq: 24, f: 6.765, N: 1.78, sensorW: 9.76, sensorH: 7.32, is: 3, minFocus: 0.15, noise: 1.7, vignette: 0.2 },
      { id: 'x2', label: '2×', name: 'Main crop 48mm f/1.78', eq: 48, f: 6.765, N: 1.78, sensorW: 4.88, sensorH: 3.66, is: 3, minFocus: 0.15, noise: 2.0, vignette: 0.1 },
      { id: 'tele', label: '3×', name: 'Telephoto 77mm f/2.8', eq: 77, f: 9.0, N: 2.8, sensorW: 4.05, sensorH: 3.04, is: 3.5, minFocus: 0.6, noise: 3.6, vignette: 0.15 },
    ],
  },
};

export const MODE_NAMES = {
  'A+': 'Tự động thông minh', P: 'Chương trình', Tv: 'Ưu tiên tốc độ', Av: 'Ưu tiên khẩu độ', M: 'Thủ công',
  photo: 'Ảnh', portrait: 'Chân dung', night: 'Ban đêm', pro: 'Pro (thủ công)',
};

export const evOf = (N, t, iso) => Math.log2(N * N / t) - Math.log2(iso / 100);

// Widest aperture of a zoom at the given focal length, rounded to the lens' third stops.
export function lensMinN(lens, f) {
  if (lens.fMax === lens.fMin) return lens.nWide;
  const k = (Math.log(f) - Math.log(lens.fMin)) / (Math.log(lens.fMax) - Math.log(lens.fMin));
  const raw = Math.exp(Math.log(lens.nWide) + k * (Math.log(lens.nTele) - Math.log(lens.nWide)));
  for (const a of AP_STOPS) if (a >= raw - 0.04) return a;
  return lens.nTele;
}

export function defaultSettings(devId) {
  if (devId === 'canon') return {
    dev: 'canon', mode: 'Av', lens: 'kit', focal: 35, N: 5.6, t: 1 / 250, iso: 100, isoAuto: true, comp: 0,
    wb: 'auto', kelvin: 5200, style: 'standard', meter: 'eval', af: 'one', face: true, focusDist: 3, nd: 0,
  };
  return {
    dev: 'iphone', mode: 'photo', lens: 'main', zoom: 1, N: 1.78, t: 1 / 120, iso: 50, isoAuto: true, comp: 0,
    wb: 'auto', kelvin: 5200, style: 'standard', meter: 'eval', af: 'one', face: true, focusDist: 2,
    depthN: 2.8, liveLong: false, nightMax: 3, nd: 0,
  };
}

// Optical description of the current setup: real focal length, sensor size and what it means in 35mm terms.
export function optics(st) {
  const o = opticsLandscape(st);
  // held upright (portrait frame): the sensor's long side runs vertically
  return st.vertical ? { ...o, sensorW: o.sensorH, sensorH: o.sensorW, aspect: 1 / o.aspect, vertical: true } : o;
}
function opticsLandscape(st) {
  const dev = DEVICES[st.dev];
  if (dev.kind === 'dslr') {
    const lens = dev.lenses.find(l => l.id === st.lens) || dev.lenses[0];
    const f = clamp(st.focal, lens.fMin, lens.fMax);
    return {
      lens, f, eq: f * dev.crop, sensorW: dev.sensorW, sensorH: dev.sensorH, aspect: dev.aspect,
      nMin: lensMinN(lens, f), nMax: lens.nMax, is: lens.is, minFocus: lens.minFocus, noise: dev.noise,
      vignette: lens.vignette, digital: 1, name: lens.name,
    };
  }
  // iPhone: pick the physical camera for the requested zoom and crop digitally beyond it.
  const z = st.zoom;
  const id = z < 0.95 ? 'uw' : z < 1.95 ? 'main' : z < 2.95 ? 'x2' : 'tele';
  const lens = dev.lenses.find(l => l.id === id);
  // the chips are nominal: .5× is the 13mm camera and 3× the 77mm one
  const eq = z < 0.95 ? 13 * z / 0.5 : z >= 2.95 ? 77 * z / 3 : 24 * z;
  const digital = Math.max(1, eq / lens.eq);
  return {
    lens, f: lens.f * digital, eq, sensorW: lens.sensorW, sensorH: lens.sensorH, aspect: dev.aspect,
    nMin: lens.N, nMax: lens.N, is: lens.is, minFocus: lens.minFocus, noise: lens.noise * Math.sqrt(Math.max(1, digital)),
    vignette: lens.vignette, digital, name: lens.name,
  };
}

export function verticalFov(o) {
  // sensor height cropped to the frame aspect; the frame aspect equals the sensor aspect for both devices
  return 2 * Math.atan(o.sensorH / (2 * o.f)) * 180 / Math.PI;
}

/**
 * Resolve the exposure the camera will use.
 * meterEV: EV100 the meter says gives a mid-grey result (already includes metering pattern).
 * Returns { N, t, iso, warn, evCam, flags }
 */
export function resolveExposure(st, o, meterEV, { tripod }) {
  const dev = DEVICES[st.dev];
  const nd = st.nd || 0;
  const target = meterEV - st.comp - nd; // EVcam needed, ND eats light
  const handheldT = 1 / Math.max(30, o.eq) * Math.pow(2, Math.min(o.is, 3) * 0.6);
  const res = { N: st.N, t: st.t, iso: st.iso, warn: '', evCam: 0, nightT: 0 };
  const isoList = dev.isoList, tList = dev.shutterList;
  const snapT = (t) => tList[nearestIndex(tList, t)];
  const snapISO = (i) => isoList[nearestIndex(isoList, i)];
  const snapN = (n) => { const a = AP_STOPS.filter(x => x >= o.nMin - 0.01 && x <= o.nMax + 0.01); return a[nearestIndex(a, n)]; };
  const tFor = (N, iso) => N * N / Math.pow(2, target + Math.log2(iso / 100));
  const isoFor = (N, t) => 100 * Math.pow(2, Math.log2(N * N / t) - target);

  if (dev.kind === 'dslr') {
    const mode = st.mode;
    let isoAuto = st.isoAuto || mode === 'A+';
    if (mode === 'M') {
      res.N = snapN(st.N); res.t = st.t;
      res.iso = isoAuto ? snapISO(clamp(isoFor(res.N, res.t), 100, dev.autoIsoMax)) : st.iso;
    } else {
      let N = st.N;
      if (mode === 'P' || mode === 'A+') {
        N = target >= 14 ? 8 : target >= 12 ? 5.6 : target >= 10 ? 4 : o.nMin;
        N = snapN(clamp(N, o.nMin, o.nMax));
      } else if (mode === 'Av') N = snapN(N);
      if (mode === 'Tv') {
        let iso = isoAuto ? 100 : st.iso;
        let t = st.t;
        let n = Math.sqrt(t * Math.pow(2, target + Math.log2(iso / 100)));
        if (isoAuto && n < o.nMin) { iso = clamp(isoFor(o.nMin, t), 100, dev.autoIsoMax); n = Math.sqrt(t * Math.pow(2, target + Math.log2(iso / 100))); }
        if (n < o.nMin - 0.05 || n > o.nMax + 0.5) res.warn = 'exposure';
        res.N = snapN(clamp(n, o.nMin, o.nMax)); res.t = t; res.iso = snapISO(iso);
      } else {
        let iso = isoAuto ? 100 : st.iso;
        let t = tFor(N, iso);
        if (isoAuto && !tripod) while (t > handheldT && iso < dev.autoIsoMax) { iso *= Math.pow(2, 1 / 3); t = tFor(N, iso); }
        if (t > 30 || t < 1 / 4000) res.warn = 'exposure';
        res.N = N; res.t = snapT(clamp(t, 1 / 4000, 30)); res.iso = snapISO(iso);
      }
    }
  } else {
    // iPhone: fixed aperture; AE picks shutter and ISO unless Pro.
    const N = o.nMin; res.N = N;
    if (st.mode === 'pro') { res.t = st.t; res.iso = st.iso; }
    else if (st.mode === 'night') {
      // Night mode stacks many short frames; total capture time depends on darkness and support.
      const maxT = tripod ? 10 : st.nightMax || 3;
      let t = clamp(tFor(N, 400), 1, maxT);
      let iso = clamp(isoFor(N, t), 50, 3200);
      res.t = t; res.iso = snapISO(iso); res.nightT = t;
    } else {
      let iso = 50;
      let t = tFor(N, iso);
      const tCap = st.liveLong ? 1 / 15 : Math.min(1 / 60, 2 / o.eq);
      if (t > tCap) { t = tCap; iso = isoFor(N, t); }
      if (iso > 2500) { t = Math.min(1 / 15, tFor(N, 2500)); iso = isoFor(N, t); }
      if (t < 1 / 8000) { t = 1 / 8000; }
      res.t = snapT(t); res.iso = snapISO(clamp(iso, 50, dev.autoIsoMax));
      if (iso > dev.autoIsoMax * 1.2) res.warn = 'dark';
    }
  }
  res.evCam = evOf(res.N, res.t, res.iso) + nd;
  // In night mode the stack is aligned and gain-normalised: brightness follows the AE target.
  if (st.mode === 'night' && dev.kind === 'phone') res.evCam = target + nd - 0.3;
  return res;
}

// Meter display offset in stops for manual exposure: positive = brighter than mid-grey.
export function meterOffset(meterEV, evCam) { return meterEV - evCam; }

// Angular shake rate (rad/s) for the setup; drives motion blur during capture.
export function shakeRate(st, o, tripod) {
  if (tripod) return 0.00005;
  const hand = 0.03;
  let rate = hand / Math.pow(2, o.is);
  if (st.dev === 'iphone' && (st.mode === 'night' || st.liveLong)) rate *= 0.08; // frames are aligned
  return rate;
}
