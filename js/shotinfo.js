// "Thông số ảnh": how a photo was taken. Three readings side by side in the review tab: what the file itself says
// (EXIF, when the photo still carries it: pictures saved from social networks usually lost it), Claude's estimate
// written in the chat (audits/truth.json), the game's own estimate from the picture (recreate.js), and what the
// photographer says when they share their settings, so the estimates can be checked against the real thing.

// ------------------------------------------------------------------ EXIF (JPEG APP1, TIFF IFD0 + Exif IFD)
const TAGS = { 0x010F: 'make', 0x0110: 'model', 0x829A: 'exposure', 0x829D: 'fnumber', 0x8827: 'iso', 0x920A: 'focal', 0xA405: 'focal35', 0xA434: 'lens', 0x9003: 'date', 0x9204: 'bias', 0x8769: 'exifIFD' };
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
export function readExif(buf) {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xFFD8) return null;
    for (let o = 2; o + 10 < v.byteLength;) {
      const m = v.getUint16(o), len = v.getUint16(o + 2);
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break;
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiff(v, o + 10);
      o += 2 + len;
    }
  } catch { /* a damaged header reads as none */ }
  return null;
}
function tiff(v, t) {
  const le = v.getUint16(t) === 0x4949, u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le), out = {};
  const value = (e) => {
    const type = u16(e + 2), n = u32(e + 4), p = n * (SIZE[type] || 1) > 4 ? t + u32(e + 8) : e + 8;
    if (type === 2) { let s = ''; for (let i = 0; i < n && v.getUint8(p + i); i++) s += String.fromCharCode(v.getUint8(p + i)); return s.trim(); }
    if (type === 3) return u16(p);
    if (type === 4) return u32(p);
    if (type === 5) return u32(p) / (u32(p + 4) || 1);
    if (type === 10) return v.getInt32(p, le) / (v.getInt32(p + 4, le) || 1);
    return null;
  };
  const ifd = (p, depth = 0) => {
    const n = u16(p);
    for (let i = 0; i < n; i++) {
      const e = p + 2 + i * 12, name = TAGS[u16(e)];
      if (!name) continue;
      const x = value(e);
      if (name === 'exifIFD') { if (depth < 1) ifd(t + x, depth + 1); } else if (x != null && x !== '') out[name] = x;
    }
  };
  ifd(t + u32(t + 4));
  return Object.keys(out).length ? out : null;
}

// ------------------------------------------------------------------ reading and comparing values
export const fmtF = (n) => n ? `f/${(+n).toFixed(n < 10 ? 1 : 0).replace(/\.0$/, '')}` : '';
export const fmtT = (t) => !t ? '' : t >= 0.5 ? `${(+t).toFixed(t < 2 ? 1 : 0).replace(/\.0$/, '')}s` : `1/${Math.round(1 / t)}`;
export function parseT(s) {
  if (s == null || s === '') return null;
  if (typeof s === 'number') return s;
  const m = /^\s*1\s*\/\s*(\d+(?:\.\d+)?)/.exec(s); if (m) return 1 / +m[1];
  const x = parseFloat(String(s).replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : null;
}
export function parseNum(s) { if (s == null || s === '') return null; const x = parseFloat(String(s).replace(/^f\//i, '').replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : null; }
// the gap between two readings in stops (aperture counts in half powers, time and ISO in powers of two)
const stops = (a, b, k) => Math.log2(a / b) * k;
const stopTxt = (s) => { const r = Math.round(s * 3) / 3; if (Math.abs(r) < 0.17) return 'khớp'; const w = Math.trunc(Math.abs(r) + 1e-6), f = Math.round((Math.abs(r) - w) * 3); return `${r > 0 ? '+' : '−'}${w || ''}${f ? `${w ? ' ' : ''}${f}/3` : ''} stop`; };
const pctTxt = (a, b) => { const d = Math.round((a / b - 1) * 100); return Math.abs(d) < 5 ? 'khớp' : `${d > 0 ? '+' : ''}${d}%`; };
export const SENSORS = [['1', 'Full-frame (hoặc đã quy đổi 35mm)'], ['1.5', 'APS-C ×1.5 (Sony, Nikon, Fuji)'], ['1.6', 'APS-C ×1.6 (Canon)'], ['2', 'Micro 4/3 ×2']];

// One row per setting: [label, EXIF, Claude, game, owner key or null, kind]. kind says how two values compare.
export function shotRows({ exif, claude, game, owner }) {
  const ex = exif || {}, c = claude || {}, g = game || {}, o = owner || {};
  const ownF = parseNum(o.focal) && parseNum(o.focal) * (parseFloat(o.crop) || 1);
  return [
    { label: 'Máy ảnh', exif: [ex.make, ex.model].filter(Boolean).join(' '), claude: c.camera || '', game: '', key: 'camera' },
    { label: 'Ống kính', exif: ex.lens || '', claude: c.lens || '', game: '', key: 'lens' },
    { label: 'Tiêu cự quy đổi 35mm', exif: ex.focal35 ? `${Math.round(ex.focal35)}mm` : ex.focal ? `${Math.round(ex.focal)}mm thật` : '', claude: c.focal35 ? `${c.focal35}mm` : '', game: g.F ? `${g.F}mm` : '',
      key: 'focal', own: ownF, vals: [ex.focal35, c.focal35, g.F], cmp: pctTxt, show: (x) => `${Math.round(x)}mm` },
    { label: 'Khẩu độ', exif: fmtF(ex.fnumber), claude: fmtF(c.aperture), game: fmtF(g.N), key: 'aperture', own: parseNum(o.aperture), vals: [ex.fnumber, c.aperture, g.N], cmp: (a, b) => stopTxt(stops(a, b, 2)), show: fmtF },
    { label: 'Tốc độ', exif: fmtT(ex.exposure), claude: c.shutter || '', game: '', key: 'shutter', own: parseT(o.shutter), vals: [ex.exposure, parseT(c.shutter), null], cmp: (a, b) => stopTxt(stops(a, b, 1)), show: fmtT },
    { label: 'ISO', exif: ex.iso ? String(ex.iso) : '', claude: c.iso ? String(c.iso) : '', game: '', key: 'iso', own: parseNum(o.iso), vals: [ex.iso, c.iso, null], cmp: (a, b) => stopTxt(stops(a, b, 1)), show: (x) => String(Math.round(x)) },
    { label: 'Máy cao', exif: '', claude: c.camH ? `${c.camH} m` : '', game: g.hEst ? `${g.hEst.toFixed(1)} m` : '', key: null },
    { label: 'Cách mẫu', exif: '', claude: c.distance ? `${c.distance} m` : '', game: g.D ? `${g.D.toFixed(1)} m` : '', key: null },
    { label: 'Góc máy', exif: '', claude: c.pitch != null ? pitchTxt(c.pitch) : '', game: g.pitch != null ? pitchTxt(g.pitch * 180 / Math.PI) : '', key: null },
    { label: 'Ánh sáng', exif: ex.bias ? `bù ${ex.bias > 0 ? '+' : ''}${(+ex.bias).toFixed(1)} EV` : '', claude: c.light || '', game: g.kindName ? `${g.kindName}, ${g.kelvin}K` : '', key: null },
  ];
}
const pitchTxt = (d) => Math.abs(d) < 2 ? 'để ngang' : d > 0 ? `ngẩng ${Math.round(d)}°` : `chúc ${Math.round(-d)}°`;
// the photographer's value against each estimate: "Claude +1/3 stop · AI game −1 stop"
export function versus(row) {
  if (!row.own || !row.cmp) return '';
  const names = ['EXIF', 'Claude', 'AI game'];
  return row.vals.map((v, i) => v ? `${names[i]} ${row.cmp(v, row.own)}` : null).filter(Boolean).join(' · ');
}
