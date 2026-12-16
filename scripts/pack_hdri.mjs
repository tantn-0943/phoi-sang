// Crop a Radiance .hdr equirect sky to the part above the horizon, re-encode it (RLE) and pack it as
// base64 JSON with the metadata the game needs to match its sun and haze to the photo.
// Usage: node scripts/pack_hdri.mjs input_4k.hdr models/sky/name.hdr.json [minElevationDeg=-6]
import fs from 'fs';

const [, , inPath, outPath, minElArg] = process.argv;
const minEl = Number(minElArg ?? -6);
const buf = fs.readFileSync(inPath);

// ---- parse header
let p = 0;
const line = () => { let s = ''; while (buf[p] !== 0x0a) s += String.fromCharCode(buf[p++]); p++; return s; };
const header = [];
for (let l = line(); l !== ''; l = line()) header.push(l);
const res = line().split(/\s+/); // -Y H +X W
const H = +res[1], W = +res[3];
const rgbe = new Uint8Array(W * H * 4);
// ---- decode scanlines (new-style RLE)
for (let y = 0; y < H; y++) {
  if (buf[p] === 2 && buf[p + 1] === 2 && ((buf[p + 2] << 8) | buf[p + 3]) === W) {
    p += 4;
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < W) {
        let n = buf[p++];
        if (n > 128) { n -= 128; const v = buf[p++]; for (let i = 0; i < n; i++) rgbe[(y * W + x++) * 4 + c] = v; }
        else for (let i = 0; i < n; i++) rgbe[(y * W + x++) * 4 + c] = buf[p++];
      }
    }
  } else { for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) rgbe[(y * W + x) * 4 + c] = buf[p++]; }
}
const val = (i) => { const e = rgbe[i + 3]; if (!e) return [0, 0, 0]; const f = Math.pow(2, e - 136); return [rgbe[i] * f, rgbe[i + 1] * f, rgbe[i + 2] * f]; };
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const rowOf = (elDeg) => Math.round((90 - elDeg) / 180 * H);

// ---- metadata: sun position, typical sky brightness, horizon and zenith colours
let best = -1, bx = 0, by = 0;
for (let y = 0; y < rowOf(-2); y++) for (let x = 0; x < W; x++) { const l = lum(val((y * W + x) * 4)); if (l > best) { best = l; bx = x; by = y; } }
const mean = (y0, y1) => { const s = [0, 0, 0]; let n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x += 4) { const c = val((y * W + x) * 4); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; n++; } return s.map(v => v / n); };
const samples = [];
for (let y = rowOf(60); y < rowOf(10); y += 3) for (let x = 0; x < W; x += 7) samples.push(lum(val((y * W + x) * 4)));
samples.sort((a, b) => a - b);
const meta = {
  width: W, fullHeight: H,
  sun: { u: (bx + 0.5) / W, v: (by + 0.5) / H, elevation: 90 - (by + 0.5) / H * 180, color: val((by * W + bx) * 4).map(v => +(v / Math.max(1e-6, best)).toFixed(4)) },
  skyMedian: samples[Math.floor(samples.length / 2)],
  horizon: mean(rowOf(4), rowOf(0)), zenith: mean(0, rowOf(70)),
};

// ---- crop and re-encode
const Hc = rowOf(minEl);
const out = [];
const push = (...b) => { for (const v of b) out.push(v); };
const head = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${Hc} +X ${W}\n`;
for (const ch of head) out.push(ch.charCodeAt(0));
const chan = new Uint8Array(W);
for (let y = 0; y < Hc; y++) {
  push(2, 2, W >> 8, W & 255);
  for (let c = 0; c < 4; c++) {
    for (let x = 0; x < W; x++) chan[x] = rgbe[(y * W + x) * 4 + c];
    let i = 0;
    while (i < W) {
      // find the next run of at least 4 equal bytes
      let j = i, run = 0;
      while (j < W) { run = 1; while (j + run < W && chan[j + run] === chan[j] && run < 127) run++; if (run >= 4) break; j++; }
      while (i < j) { const n = Math.min(128, j - i); push(n); for (let k = 0; k < n; k++) push(chan[i + k]); i += n; }
      if (j < W) { push(128 + run, chan[j]); i = j + run; }
    }
  }
}
const hdr = Buffer.from(out);
fs.writeFileSync(outPath, JSON.stringify({ format: 'rgbe-hdr-base64', source: inPath.split('/').pop(), cropMinElevation: minEl, height: Hc, vmax: Hc / H, ...meta, b64: hdr.toString('base64') }));
console.log(outPath, `${W}x${Hc}`, 'hdr', (hdr.length / 1e6).toFixed(2), 'MB', 'sun el', meta.sun.elevation.toFixed(1), 'median', meta.skyMedian.toFixed(3));
