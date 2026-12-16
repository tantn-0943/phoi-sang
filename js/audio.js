// Synthesised camera sounds (no audio files).
let ctx = null;
function ac() { if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } } if (ctx.state === 'suspended') ctx.resume(); return ctx; }
function noiseBurst(c, t0, dur, freq, gain, q = 1.2) {
  const n = Math.floor(c.sampleRate * dur); const buf = c.createBuffer(1, n, c.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination); src.start(t0);
}
export function shutterSound(kind, t) {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  if (kind === 'dslr') {
    noiseBurst(c, now, 0.05, 1800, 0.9); noiseBurst(c, now + 0.012, 0.04, 600, 0.6, 0.8);
    const close = Math.min(Math.max(t, 0.06), 2.5);
    noiseBurst(c, now + close, 0.06, 1400, 0.8); noiseBurst(c, now + close + 0.02, 0.05, 500, 0.5, 0.8);
  } else { noiseBurst(c, now, 0.035, 3200, 0.5, 2); noiseBurst(c, now + 0.06, 0.03, 2400, 0.35, 2); }
}
export function focusBeep() {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  for (const dt of [0, 0.09]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 2900;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, now + dt); g.gain.exponentialRampToValueAtTime(0.05, now + dt + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.06);
    o.connect(g).connect(c.destination); o.start(now + dt); o.stop(now + dt + 0.07);
  }
}
