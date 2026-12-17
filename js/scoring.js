// Photo judging: exposure, sharpness, composition, light & colour, level objectives, learned taste.
import { clamp, smooth } from './util.js';
import { STAR_AT } from './levels.js';
import { judgeBackground } from './background.js';

const lin01 = (v, good, bad) => (good < bad ? 1 - smooth(good, bad, v) : smooth(bad, good, v));

export function imageStats(canvas) {
  const W = 360, H = Math.round(canvas.height / canvas.width * W);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H), Rc = new Float32Array(W * H), Gc = new Float32Array(W * H), Bc = new Float32Array(W * H);
  let sum = 0, hi = 0, lo = 0, r = 0, b = 0;
  for (let i = 0; i < W * H; i++) {
    const R = d[i * 4] / 255, G = d[i * 4 + 1] / 255, B = d[i * 4 + 2] / 255;
    Rc[i] = R; Gc[i] = G; Bc[i] = B;
    const l = 0.2126 * R + 0.7152 * G + 0.0722 * B; L[i] = l; sum += l;
    if (Math.min(R, G, B) > 0.985) hi++; if (l < 0.03) lo++;
    r += R; b += B;
  }
  const N = W * H;
  const region = (x0, y0, x1, y1) => {
    x0 = clamp(Math.floor(x0 * W), 0, W - 1); x1 = clamp(Math.ceil(x1 * W), 0, W); y0 = clamp(Math.floor(y0 * H), 0, H - 1); y1 = clamp(Math.ceil(y1 * H), 0, H);
    let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += L[y * W + x]; n++; }
    return n ? s / n : null;
  };
  return { W, H, L, R: Rc, G: Gc, B: Bc, mean: sum / N, clipHi: hi / N, clipLo: lo / N, warm: (r - b) / N, region, canvas: c };
}

function addNote(arr, cond, text) { if (cond) arr.push(text); }

// Several placements are deliberate and good; the best-matching one wins.
export function compStyle(sub) {
  const a = sub.anchor;
  const near = (pts) => Math.min(...pts.map(([x, y]) => Math.hypot(a.x - x, a.y - y)));
  const thirdsPt = near([[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]]);
  const thirdsLine = (Math.min(Math.abs(a.x - 1 / 3), Math.abs(a.x - 2 / 3)) + Math.max(0, a.y - 0.5) * 0.6) * 1.15;
  const golden = near([[0.382, 0.382], [0.618, 0.382], [0.382, 0.618], [0.618, 0.618]]);
  // centred works for a frame-filling, upright subject with the eyes high in the frame
  const centred = sub.headH > 0.12 || sub.bodyH > 0.6 ? (Math.abs(a.x - 0.5) + Math.max(0, Math.abs(a.y - 0.38) - 0.08)) * 1.2 : 9;
  // a small figure in a big scene reads well on a third, low or high
  const env = sub.bodyH < 0.35 ? Math.min(Math.abs(a.x - 1 / 3), Math.abs(a.x - 2 / 3)) + Math.max(0, Math.abs(a.y - 0.55) - 0.2) : 9;
  const opts = [['1/3', Math.min(thirdsPt, thirdsLine)], ['tỷ lệ vàng', golden], ['chính giữa cân đối', centred], ['toàn cảnh, mẫu trên đường 1/3', env]];
  opts.sort((x, y) => x[1] - y[1]);
  return { name: opts[0][0], s: lin01(opts[0][1], 0.045, 0.2) };
}

export function judge(level, A, opts = {}) {
  const parts = [];
  const sub = A.subject;
  const night = A.sceneId === 'night';
  const S = A.stats;
  const landscape = level.cat === 'landscape' || (!sub && level.free);

  // ---- exposure
  {
    const notes = [];
    const [gLo, gHi] = night ? [0.16, 0.48] : landscape ? [0.3, 0.62] : [0.36, 0.64];
    let s = 1;
    if (!level.objectives.some(o => o.id === 'silhouette')) {
      if (S.mean < gLo) { s *= lin01(S.mean, gLo, gLo - 0.2); notes.push('Ảnh tổng thể bị tối (thiếu sáng).'); }
      if (S.mean > gHi) { s *= lin01(S.mean, gHi, gHi + 0.22); notes.push('Ảnh tổng thể bị sáng quá (dư sáng).'); }
    }
    const sunAllow = A.sun?.inFrame ? 0.02 : 0;
    const hiClip = Math.max(0, S.clipHi - sunAllow);
    if (hiClip > 0.015) { s *= lin01(hiClip, 0.015, 0.12); notes.push(`${Math.round(hiClip * 100)}% điểm ảnh cháy trắng, mất chi tiết vùng sáng.`); }
    const loAllow = night ? 0.45 : 0.15;
    if (S.clipLo > loAllow) { s *= lin01(S.clipLo, loAllow, loAllow + 0.3); notes.push('Nhiều vùng tối đen mất chi tiết.'); }
    if (sub?.faceVisible && sub.faceLum != null && !level.objectives.some(o => o.id === 'silhouette')) {
      const fo = level.objectives.find(o => o.id === 'faceExposure') || { lo: 0.36, hi: 0.8 };
      const fs = sub.faceLum < fo.lo ? lin01(sub.faceLum, fo.lo, fo.lo - 0.22) : sub.faceLum > fo.hi ? lin01(sub.faceLum, fo.hi, fo.hi + 0.15) : 1;
      s = s * 0.45 + fs * 0.55 * Math.min(1, s + 0.4);
      addNote(notes, sub.faceLum < fo.lo, 'Khuôn mặt mẫu bị tối.');
      addNote(notes, sub.faceLum > fo.hi, 'Khuôn mặt mẫu bị cháy sáng.');
    }
    if (!notes.length) notes.push('Phơi sáng cân bằng.');
    parts.push({ key: 'exposure', name: 'Phơi sáng', max: level.objectives.length ? 14 : 21, s: clamp(s, 0, 1), notes });
  }

  // ---- sharpness
  {
    const notes = []; let s = 1;
    const blurName = (b) => `${b.toFixed(1)} px`;
    if (sub && sub.inFrame) {
      const b = sub.eyeBlur;
      s = lin01(b, 1.6, 9);
      if (sub.cocEye > 2) notes.push(`Mắt mẫu nằm ngoài vùng nét (nhòe ${blurName(sub.cocEye)}). Lấy nét lại vào mắt.`);
      if (A.shakePx > 2) notes.push(`Rung tay ${blurName(A.shakePx)} ở tốc độ ${A.shutterText}. Tăng tốc độ, bật chống rung hoặc dùng chân máy.`);
      if (sub.motionPx > 2) notes.push(`Mẫu chuyển động trong lúc phơi sáng (${blurName(sub.motionPx)}).`);
    } else {
      const b = Math.max(A.deepBlur ?? 0, A.shakePx);
      s = lin01(b, 2, 10);
      if ((A.deepBlur ?? 0) > 2.5) notes.push(`Có vùng ảnh bị mờ (${blurName(A.deepBlur)}): khép khẩu hoặc lấy nét xa hơn.`);
      if (A.shakePx > 2) notes.push(`Rung máy ${blurName(A.shakePx)} ở tốc độ ${A.shutterText}.`);
    }
    if (A.diffPx > 1.4) { s *= 0.92; notes.push(`Khẩu ${A.apertureText} bắt đầu nhiễu xạ làm ảnh mềm đi.`); }
    if (A.digital > 1.25) { s *= lin01(A.digital, 1.25, 4); notes.push(`Zoom số ${A.digital.toFixed(1)}× làm mất chi tiết.`); }
    if (!notes.length) notes.push('Ảnh sắc nét ở vùng quan trọng.');
    parts.push({ key: 'sharp', name: 'Độ nét', max: level.objectives.length ? 14 : 21, s: clamp(s, 0, 1), notes });
  }

  // ---- composition
  {
    const notes = []; let s = 1;
    if (sub && sub.inFrame) {
      const cs = compStyle(sub);
      const thirds = cs.s;
      if (thirds >= 0.7) notes.push(`Bố cục kiểu ${cs.name}.`);
      else notes.push('Chủ thể chưa nằm ở vị trí có chủ đích (đường 1/3, tỷ lệ vàng, hoặc chính giữa cân đối).');
      let crop = 1;
      if (sub.headTop < -0.02 && sub.headH < 0.28) { crop *= 0.4; notes.push('Khung cắt mất đỉnh đầu.'); }
      else if (sub.headTop < 0.015 && sub.headH < 0.28) { crop *= 0.8; notes.push('Quá ít khoảng thở phía trên đầu.'); }
      if (sub.headTop > 0.32 && sub.bodyH < 0.7) { crop *= 0.8; notes.push('Khoảng trống phía trên đầu quá nhiều.'); }
      if (sub.jointCuts.length) { crop *= Math.pow(0.8, sub.jointCuts.length); notes.push('Khung cắt ngay khớp: ' + sub.jointCuts.join(', ') + '.'); }
      if (sub.lowAngleHeadshot) { crop *= 0.85; notes.push('Chụp cận mặt từ dưới lên làm mặt bè, lộ lỗ mũi: nâng máy ngang hoặc hơi cao hơn mắt.'); }
      let size = 1;
      if (sub.bodyH < 0.22) { size = lin01(sub.bodyH, 0.22, 0.06); notes.push('Mẫu quá nhỏ trong khung: tiến lại gần hoặc zoom.'); }
      const tilt = lin01(Math.abs(A.roll), 2.5, 8);
      if (Math.abs(A.roll) > 2.5) notes.push(`Máy nghiêng ${Math.abs(A.roll).toFixed(1)}°.`);
      s = 0.42 * thirds + 0.3 * crop + 0.16 * size + 0.12 * tilt;
    } else {
      const level01 = lin01(Math.abs(A.roll), 0.6, 3.5);
      if (Math.abs(A.roll) > 0.6) notes.push(`Đường chân trời nghiêng ${Math.abs(A.roll).toFixed(1)}°.`);
      let hz = 0.65;
      if (A.horizonY != null && A.horizonY > 0.04 && A.horizonY < 0.96) {
        const d = Math.min(Math.abs(A.horizonY - 1 / 3), Math.abs(A.horizonY - 2 / 3));
        hz = lin01(d, 0.045, 0.16);
        if (Math.abs(A.horizonY - 0.5) < 0.06) notes.push('Đường chân trời chia đôi khung ảnh; đặt nó ở 1/3 trên hoặc dưới.');
      }
      let poi = 0.6;
      const inF = (A.poi || []).filter(p => p.inFrame);
      if (inF.length) poi = Math.max(...inF.map(p => lin01(Math.min(...[[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]].map(([x, y]) => Math.hypot(p.x - x, p.y - y))), 0.07, 0.3)));
      if (sub && !sub.inFrame && level.cat !== 'landscape') notes.push('Không thấy mẫu trong khung.');
      s = 0.42 * level01 + 0.38 * hz + 0.2 * poi;
    }
    if (!notes.length) notes.push('Bố cục vững, chủ thể đặt đúng chỗ.');
    parts.push({ key: 'comp', name: 'Bố cục', max: level.objectives.length ? 17 : 26, s: clamp(s, 0, 1), notes });
  }

  // ---- light & colour
  {
    const notes = [];
    const mired = (k) => 1e6 / k;
    const d = mired(A.wbK) - mired(A.idealK);
    const wb = d > 0 ? lin01(d, 25, 110) : lin01(-d, 40, 140);
    if (d > 25) notes.push(`Ảnh ám xanh/lạnh (WB ${Math.round(A.wbK)}K thấp hơn ánh sáng thật).`);
    if (d < -40) notes.push(`Ảnh ám cam quá mức (WB ${Math.round(A.wbK)}K).`);
    const nz = lin01(A.noise, 0.04, 0.13);
    if (A.noise > 0.05) notes.push(`Nhiễu hạt rõ ở ISO ${A.iso}.`);
    if (!notes.length) notes.push('Màu sắc tự nhiên, ít nhiễu.');
    parts.push({ key: 'color', name: 'Ánh sáng & màu', max: level.objectives.length ? 9 : 14, s: clamp(0.6 * wb + 0.4 * nz, 0, 1), notes });
  }

  // ---- background & surroundings
  {
    const obj = new Set(level.objectives.map(o => o.id));
    const B = judgeBackground(S, A, { silhouette: obj.has('silhouette'), backlit: obj.has('backlit'), landscape: landscape || !(sub && sub.inFrame) });
    parts.push({ key: 'bg', name: landscape ? 'Bối cảnh' : 'Hậu cảnh', max: level.objectives.length ? 14 : 18, s: B.s, notes: B.notes, flags: B.flags, metrics: B.metrics });
    A.bgFlags = B.flags;
  }

  // ---- objectives
  const checks = level.objectives.map(o => checkObjective(o, A));
  if (checks.length) {
    const pass = checks.reduce((a, c) => a + c.v, 0) / checks.length;
    parts.push({ key: 'task', name: 'Nhiệm vụ', max: 32, s: pass, notes: [`Đạt ${checks.filter(c => c.ok).length}/${checks.length} yêu cầu.`] });
  }
  const maxSum = parts.reduce((a, p) => a + p.max, 0);
  let base = parts.reduce((a, p) => a + p.s * p.max, 0) / maxSum * 100;
  let ai = null;
  if (opts.taste) {
    ai = opts.taste;
    base = base * 0.85 + ai.score * 0.15;
  }
  const penalty = opts.penalty || 0;
  const total = Math.round(clamp(base - penalty, 0, 100));
  const stars = STAR_AT.filter(t => total >= t).length;
  return { total, stars, parts, checks, ai, penalty, base: Math.round(base) };
}

function checkObjective(o, A) {
  const sub = A.subject;
  const R = (ok, detail, v) => ({ text: o.text, ok, detail, v: ok ? 1 : Math.min(0.3, v ?? 0) });
  switch (o.id) {
    case 'faceVisible': return R(!!(sub?.faceVisible), sub?.faceVisible ? 'Mặt hướng về máy' : sub?.faceHidden ? 'Mặt mẫu bị vật cản che' : 'Không thấy rõ mặt mẫu');
    case 'eyeSharp': { const b = sub?.inFrame ? sub.eyeBlur : 99; return R(b <= o.max, `nhòe ${b > 50 ? '—' : b.toFixed(1) + ' px'}`, b <= o.max ? 1 : lin01(b, o.max, o.max * 3)); }
    case 'bothEyes': { const b = sub?.inFrame ? Math.max(...sub.eyesBlur) : 99; return R(b <= o.max, `mắt xa nhòe ${b > 50 ? '—' : b.toFixed(1) + ' px'}`, b <= o.max ? 1 : lin01(b, o.max, o.max * 3)); }
    case 'bgBlur': { const b = sub?.bgBlur ?? 0; return R(b >= o.min, `vòng nhòe nền ${b.toFixed(1)} px`, b >= o.min ? 1 : clamp(b / o.min, 0, 1) * 0.8); }
    case 'thirds': {
      if (!sub?.inFrame) return R(false, 'không thấy mẫu');
      const cs = compStyle(sub);
      return R(cs.s >= 0.72, cs.s >= 0.72 ? `kiểu ${cs.name}` : `chưa rõ chủ đích, gần nhất là ${cs.name}`, cs.s);
    }
    case 'faceExposure': { const l = sub?.faceVisible ? sub.faceLum : null; const ok = l != null && l >= o.lo && l <= o.hi; return R(ok, l == null ? 'không thấy mặt' : `độ sáng mặt ${Math.round(l * 100)}%`, ok ? 1 : l == null ? 0 : 0.35); }
    case 'backlit': { const c = sub?.backlitCos ?? -1; return R(c > 0.45, c > 0.45 ? 'mặt trời sau lưng mẫu' : 'mặt trời chưa ở sau mẫu', c > 0.45 ? 1 : clamp((c + 0.2) / 0.65, 0, 0.8)); }
    case 'freeze': { const m = sub?.motionPx ?? 99; return R(m <= o.max, `nhòe chuyển động ${m > 50 ? '—' : m.toFixed(1) + ' px'}`, m <= o.max ? 1 : lin01(m, o.max, o.max * 4)); }
    case 'fullBody': return R(!!sub?.fullBody, sub?.fullBody ? 'đủ đầu và chân' : 'bị cắt mất phần người');
    case 'noise': return R(A.noise <= o.max, `ISO ${A.iso}`, A.noise <= o.max ? 1 : lin01(A.noise, o.max, o.max * 2));
    case 'focal': { const ok = A.eq >= o.lo && A.eq <= o.hi; return R(ok, `${Math.round(A.eq)}mm tương đương`); }
    case 'headshot': { const h = sub?.inFrame ? sub.headH : 0; const ok = h >= o.lo && h <= o.hi; return R(ok, `đầu chiếm ${Math.round(h * 100)}% chiều cao`, ok ? 1 : 0.3 * clamp(h / o.lo, 0, 1)); }
    case 'lowISO': return R(A.iso <= o.max, `ISO ${A.iso}`);
    case 'level': return R(Math.abs(A.roll) <= o.max, `nghiêng ${Math.abs(A.roll).toFixed(1)}°`, Math.abs(A.roll) <= o.max ? 1 : lin01(Math.abs(A.roll), o.max, o.max * 4));
    case 'horizonThirds': {
      const y = A.horizonY; if (y == null || y < 0.03 || y > 0.97) return R(false, 'không thấy đường chân trời');
      const d = Math.min(Math.abs(y - 1 / 3), Math.abs(y - 2 / 3)); return R(d < 0.06, `ở ${Math.round(y * 100)}% chiều cao`, d < 0.06 ? 1 : lin01(d, 0.06, 0.17));
    }
    case 'deepFocus': { const b = A.deepBlur ?? 99; return R(b <= o.max, `vùng mờ nhất ${b.toFixed(1)} px`, b <= o.max ? 1 : lin01(b, o.max, o.max * 3)); }
    case 'poiInFrame': { const p = (A.poi || []).find(q => q.name === o.poi); return R(!!p?.inFrame, p?.inFrame ? 'có trong khung' : 'nằm ngoài khung'); }
    case 'longExposure': return R(A.t >= o.min - 1e-4, `tốc độ ${A.shutterText}`, A.t >= o.min - 1e-4 ? 1 : clamp(Math.log2(A.t * 64) / Math.log2(o.min * 64), 0, 0.7));
    case 'steady': return R(A.shakePx <= o.max, `rung ${A.shakePx.toFixed(1)} px`, A.shakePx <= o.max ? 1 : lin01(A.shakePx, o.max, o.max * 5));
    case 'highlights': { const v = Math.max(0, A.stats.clipHi - (A.sun?.inFrame ? 0.02 : 0)); return R(v <= o.max, `${(v * 100).toFixed(1)}% cháy`, v <= o.max ? 1 : lin01(v, o.max, o.max * 3)); }
    case 'sunInFrame': return R(!!A.sun?.inFrame, A.sun?.inFrame ? 'mặt trời trong khung' : 'mặt trời ngoài khung');
    case 'warmWB': { const ok = A.wbK >= A.sceneK + 1300; return R(ok, `WB ${Math.round(A.wbK)}K`, ok ? 1 : clamp((A.wbK - A.sceneK) / 1300, 0, 0.6)); }
    case 'silhouette': {
      // a silhouette reads when the figure is near-black and the sky is several times brighter
      const ok = sub?.inFrame && sub.bodyLum != null && sub.bodyLum < 0.14 && (A.skyLum ?? 0) > 0.2 && (A.skyLum ?? 0) > sub.bodyLum * 4;
      return R(!!ok, sub?.inFrame ? `người ${Math.round((sub.bodyLum ?? 0) * 100)}% · trời ${Math.round((A.skyLum ?? 0) * 100)}%` : 'không thấy mẫu', ok ? 1 : sub?.bodyLum != null ? clamp((0.4 - sub.bodyLum) / 0.3, 0, 0.6) : 0);
    }
    // ---- "Chụp lại ảnh mẫu": how close the shot comes to the player's reference photo
    case 'refEye': { const d = A.ref?.eyeD ?? 9; return R(d <= o.max, d > 2 ? 'không thấy mắt mẫu' : `lệch ${Math.round(d * 100)}% khung`, d <= o.max ? 1 : lin01(d, o.max, o.max * 4)); }
    case 'refSize': {
      const h = sub?.inFrame ? sub.headH : 0, t = A.ref?.headTarget || 0.1, ok = h >= t * 0.75 && h <= t * 1.33;
      return R(ok, `đầu chiếm ${Math.round(h * 100)}%, ảnh gốc khoảng ${Math.round(t * 100)}%`, h ? clamp(1 - Math.abs(Math.log(h / t)) / 1.2, 0, 1) : 0);
    }
    case 'refBlur': {
      const b = sub?.bgBlur ?? 0, t = Math.max(A.ref?.blurTarget ?? 0, 0.1), ok = (b < 3 && t < 3) || (b / t >= 0.5 && b / t <= 2);
      return R(ok, `nhòe nền ${b.toFixed(1)} px, ảnh gốc khoảng ${t.toFixed(1)} px`, clamp(1 - Math.abs(Math.log((b + 1) / (t + 1))) / 1.5, 0, 1));
    }
    case 'refPose': { const v = A.ref?.pose; if (v == null) return R(true, 'chưa đo được dáng (MoveNet chưa nạp xong)'); return R(v >= o.min, `dáng giống ${v}%`, clamp(v / o.min, 0, 1)); }
    case 'refHorizon': { const d = A.ref?.horizonD; return R(d != null && d <= o.max, d == null ? 'không thấy đường chân trời' : `lệch ${Math.round(d * 100)}% chiều cao`, d == null ? 0 : lin01(d, o.max, o.max * 4)); }
    case 'refTone': {
      const t = A.ref?.toneD ?? 1, w = A.ref?.warmD ?? 1, ok = Math.abs(t) <= 0.08 && Math.abs(w) <= 0.05;
      return R(ok, ok ? 'sáng và màu gần như ảnh gốc' : [Math.abs(t) > 0.08 ? (t > 0 ? 'sáng hơn' : 'tối hơn') : '', Math.abs(w) > 0.05 ? (w > 0 ? 'ấm hơn' : 'lạnh hơn') : ''].filter(Boolean).join(', ') + ' ảnh gốc', clamp(1 - Math.abs(t) * 4 - Math.abs(w) * 5, 0, 1));
    }
    case 'refLike': { const v = A.ref?.like ?? 0; return R(v >= o.min, `giống ${v}%`, clamp(v / o.min, 0, 1)); }
    case 'trails': { const v = A.trail ?? 0; return R(v >= o.min, `vệt dài ${Math.round(v * 100)}% khung`, v >= o.min ? 1 : clamp(v / o.min, 0, 0.8)); }
    default: return R(false, '');
  }
}
