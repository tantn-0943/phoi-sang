// Background & surroundings judging. Combines the developed image (luminance, saturation, edges) with what
// the game knows about the 3D scene (distances behind the model, horizon, objects at the frame edges,
// leading lines). Penalties are for faults photographers agree on; bonuses reward optional techniques.
// Tolerances depend on the kind of picture: a head-and-shoulders needs a calm background, an
// environmental portrait or a landscape may be busy as long as the subject still reads.
import { clamp, smooth } from './util.js';

const SIDES = { left: 'mép trái', right: 'mép phải', top: 'mép trên', bottom: 'mép dưới' };

export function framingOf(sub) {
  if (!sub?.inFrame) return 'none';
  if (sub.headH > 0.2) return 'tight';
  if (sub.bodyH < 0.33) return 'env';
  if (sub.bodyH > 0.75) return 'full';
  return 'half';
}

// Fine detail on a 2×2-averaged copy (sensor noise mostly cancels): mean gradient magnitude.
function detail(S, test) {
  const { W, H, L } = S; const w = W >> 1, h = H >> 1;
  if (!S._half) { const d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * W + 2 * x; d[y * w + x] = (L[i] + L[i + 1] + L[i + W] + L[i + W + 1]) / 4; } S._half = d; }
  const D = S._half; let e = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (!test(x / w, y / h)) continue;
    const i = y * w + x;
    e += Math.abs(D[i + 1] - D[i - 1]) + Math.abs(D[i + w] - D[i - w]); n++;
  }
  return n > 20 ? e / n : null;
}
const isSkyAt = (A, u, v) => { const g = A.bg?.skyGrid; if (!g) return false; const cx = Math.min(7, Math.max(0, Math.floor(u * 8))), cy = Math.min(5, Math.max(0, Math.floor(v * 6))); return !!g[cy * 8 + cx]; };
function regionStats(S, test) {
  const { W, H, L, R, G, B } = S; let l = 0, l2 = 0, r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    if (!test(x / W, y / H)) continue;
    const i = y * W + x; l += L[i]; l2 += L[i] * L[i]; r += R[i]; g += G[i]; b += B[i]; n++;
  }
  if (n < 10) return null;
  l /= n; return { l, sd: Math.sqrt(Math.max(0, l2 / n - l * l)), r: r / n, g: g / n, b: b / n, n };
}
const inBox = (b, x, y) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
const grow = (b, k, kx = k) => { const w = b.x1 - b.x0, h = b.y1 - b.y0; return { x0: b.x0 - w * (kx - 1) / 2, x1: b.x1 + w * (kx - 1) / 2, y0: b.y0 - h * (k - 1) / 2, y1: b.y1 + h * (k - 1) / 2 }; };

/**
 * S: image stats (W, H, L, R, G, B arrays). A: analysis from the capture (subject boxes, neckY, horizonY,
 * edge rays, depth layers, leading lines). opts: { silhouette, backlit, landscape }.
 * Returns { s (0..1), notes[], flags{}, metrics{} }.
 */
export function judgeBackground(S, A, opts = {}) {
  const sub = A.subject, bg = A.bg || {};
  const notes = [], flags = {}, metrics = {};
  let pen = 0, bonus = 0;
  const fr = framingOf(sub);
  const portrait = sub?.inFrame && !opts.landscape;

  if (portrait && sub.bodyBox) {
    const body = sub.bodyBox, head = sub.headBox;
    // ---- 1. something growing out of the head (3D rays just above the head)
    if (sub.merger) { pen += 0.22; flags.merger = true; notes.push('Có cột, thân cây hoặc vật thể "mọc" ra ngay sau đầu mẫu: bước sang ngang nửa bước hoặc đổi góc.'); }
    // ---- 1b. leaves, a post or a bench between the camera and the model
    const seen = sub.vis?.body ?? 1, face = sub.vis?.face ?? 1;
    if (face < 0.7) { pen += 0.4; flags.blocked = true; notes.push(`Vật cản che mất ${Math.round((1 - face) * 100)}% khuôn mặt mẫu: bước sang ngang hoặc nâng máy để nhìn qua.`); }
    else if (seen < 0.75) { pen += clamp((0.75 - seen) * 0.8, 0, 0.35); flags.blocked = true; notes.push(`Vật cản che khoảng ${Math.round((1 - seen) * 100)}% người mẫu. Tiền cảnh chỉ đẹp khi mờ hẳn và nằm ở mép khung.`); }
    // ---- 2. horizon or a strong straight line cutting through the neck or head
    const cut = lineThroughSubject(S, A, sub);
    if (cut === 'neck') { pen += 0.18; flags.lineCut = cut; notes.push('Đường chân trời hoặc một đường thẳng cắt ngang cổ mẫu ("chém cổ"): hạ hoặc nâng máy để đường đó rơi xuống ngang ngực hay lên trên đầu.'); }
    else if (cut === 'head') { pen += 0.07; flags.lineCut = cut; notes.push('Đường chân trời đi ngang qua đầu mẫu: hạ máy thấp (đầu nổi trên nền trời) hoặc nâng máy để tách đầu khỏi đường đó.'); }
    // ---- 3. clutter right around the head
    if (head) {
      const ring = grow(head, 2.6, 3.2);
      const raw = detail(S, (x, y) => inBox(ring, x, y) && !inBox(grow(head, 1.15), x, y) && !inBox(body, x, y));
      // only detail that is actually rendered sharp counts as clutter; a blurred background is calm by definition
      const sharpBg = 1 - smooth(3, 12, sub.bgBlur ?? 0);
      // grain from high ISO adds gradient everywhere; remove the part the sensor noise explains
      const e = raw == null ? null : Math.max(0, raw - (A.noise || 0) * 1.6) * sharpBg;
      metrics.clutter = e; metrics.detail = raw;
      const tol = { tight: 0.03, half: 0.045, full: 0.06, env: 0.1 }[fr] ?? 0.05;
      if (e != null && e > tol) {
        const k = clamp((e - tol) / tol, 0, 1);
        pen += 0.08 + 0.22 * k; flags.clutter = true;
        notes.push(fr === 'tight' || fr === 'half' ? `Hậu cảnh quanh đầu rối (nhiều chi tiết sắc nét). Mở khẩu lớn hơn, đứng gần mẫu hơn, hoặc chọn nền đơn giản (trời, tường, tán lá xa).` : 'Hậu cảnh khá nhiều chi tiết; với khung rộng vẫn chấp nhận được nếu mẫu nổi bật.');
      }
    }
    // ---- 4. does the subject separate from what is right behind it?
    const subj = regionStats(S, (x, y) => inBox(grow(body, 0.7), x, y));
    const edgeC = sub.mask ? edgeContrast(S, sub.mask) : null;
    if (edgeC) {
      // contrast right across the silhouette: this is what makes a figure read against its background
      const blur = clamp((sub.bgBlur ?? 0) / 14, 0, 1);
      const sep = Math.max(edgeC.dL * 3.4, edgeC.dC * 2.6, blur);
      metrics.edgeL = edgeC.dL; metrics.edgeC = edgeC.dC;
      metrics.separation = sep;
      if (!opts.silhouette && sep < 0.5) {
        const k = clamp((0.5 - sep) / 0.4, 0, 1); pen += 0.06 + 0.19 * k; flags.separation = true;
        notes.push('Mẫu chìm vào nền: màu và độ sáng gần giống hậu cảnh, nền lại chưa mờ. Tìm nền tương phản (sáng sau người tối hoặc ngược lại), đặt mẫu trước vùng tối, hoặc xóa phông.');
      }
    }
    // ---- 5. the brightest part of the picture should not pull the eye away from the model
    if (!opts.silhouette && !opts.backlit && !A.sun?.near) {
      const hot = brightCluster(S, A);
      if (hot && !inBox(grow(body, 1.6), hot.x, hot.y) && subj && hot.l > subj.l + 0.32 && hot.area > 0.012) {
        pen += 0.1; flags.competing = true;
        notes.push(`Vùng sáng nhất ảnh nằm xa mẫu (${hot.y < 0.33 ? 'phía trên' : hot.y > 0.66 ? 'phía dưới' : hot.x < 0.5 ? 'bên trái' : 'bên phải'}), kéo mắt người xem khỏi chủ thể. Bố cục lại hoặc giảm vùng sáng đó.`);
      }
    }
  }

  // ---- 6. edges: bright or saturated blobs and sharp intruding objects
  const edge = edgeDistractions(S, A, sub, opts);
  if (edge.length) { pen += Math.min(0.24, edge.length * 0.1); flags.edges = edge; notes.push(`Mảng sáng chói hoặc màu gắt ở ${edge.map(s => SIDES[s]).join(', ')} gây xao nhãng: "tuần tra viền khung" trước khi bấm, nhích khung để loại nó ra.`); }
  const intr = bg.edgeHits || {};
  const sharpSides = Object.keys(intr).filter(k => intr[k].sharp >= 2);
  const softSides = Object.keys(intr).filter(k => intr[k].soft >= 2);
  if (sharpSides.length) { pen += Math.min(0.2, sharpSides.length * 0.1); flags.intrusion = sharpSides; notes.push(`Vật thể gần máy, còn nét, lấn vào ${sharpSides.map(s => SIDES[s]).join(', ')}: bước tránh hoặc dùng nó làm tiền cảnh mờ bằng khẩu lớn.`); }

  // ---- bonuses: optional techniques that make a background work for the picture
  if (softSides.length >= 2 && !sharpSides.length) { bonus += 0.08; flags.framing = true; notes.push('Tiền cảnh mờ bao quanh làm "khung trong khung": tốt.'); }
  if (bg.leading) { bonus += 0.1; flags.leading = true; notes.push(`${bg.leading} dẫn mắt về phía ${portrait ? 'mẫu' : 'điểm nhấn'}: tốt.`); }
  if (bg.layers >= 3) { bonus += portrait ? 0.05 : 0.1; flags.layers = true; notes.push('Ảnh có đủ tiền cảnh, trung cảnh và hậu cảnh, tạo chiều sâu.'); }
  if (opts.landscape && bg.foregroundInterest) { bonus += 0.05; notes.push('Có tiền cảnh ở phần dưới khung làm điểm tựa cho mắt.'); }

  // something right in front of the lens filling a good part of the frame (a boulder, a wall, a trunk)
  if ((bg.nearBlock ?? 0) > 0.25) { pen += clamp((bg.nearBlock - 0.25) * 1.5, 0, 0.6); flags.blocked = true; notes.push(`Vật cản sát máy chiếm khoảng ${Math.round(bg.nearBlock * 100)}% khung: lùi lại hoặc bước sang để nhìn thoáng ra cảnh.`); }

  const base = opts.landscape ? 0.78 : 0.85;
  const s = clamp(base - pen + Math.min(bonus, 0.22), 0, 1);
  if (!notes.length) notes.push(portrait ? 'Hậu cảnh gọn, không có gì tranh chỗ với mẫu.' : 'Bối cảnh sạch, không có vật gây xao nhãng ở mép khung.');
  return { s, notes, flags, metrics, framing: fr };
}

// A horizontal line (3D horizon, or a strong edge in the image) passing through the neck or head band.
function lineThroughSubject(S, A, sub) {
  const neck = sub.neckY, head = sub.headBox;
  if (neck == null || !head) return null;
  const bands = [['neck', neck - 0.012, neck + 0.012], ['head', head.y0 + (head.y1 - head.y0) * 0.3, head.y0 + (head.y1 - head.y0) * 0.75]];
  if (A.horizonY != null && Math.abs(A.roll) < 6) for (const [name, a, b] of bands) if (A.horizonY >= a && A.horizonY <= b) return name;
  // image check beside the subject: a row whose vertical gradient stands far above its neighbours
  const { W, H, L } = S; const body = sub.bodyBox;
  const cols = []; for (let x = 0; x < W; x += 2) { const u = x / W; if (u < body.x0 - 0.02 && u > body.x0 - 0.3 || u > body.x1 + 0.02 && u < body.x1 + 0.3) cols.push(x); }
  if (cols.length < 20) return null;
  const rowGrad = (y) => { let g = 0; for (const x of cols) g += Math.abs(L[Math.min(H - 1, y + 1) * W + x] - L[Math.max(0, y - 1) * W + x]); return g / cols.length; };
  for (const [name, a, b] of bands) {
    let peak = 0;
    for (let y = Math.floor(a * H); y <= Math.ceil(b * H); y++) if (y > 1 && y < H - 2) peak = Math.max(peak, rowGrad(y));
    let base = 0, n = 0;
    for (const dy of [-0.08, -0.06, 0.06, 0.08]) { const y = Math.round((a + b) / 2 * H + dy * H); if (y > 1 && y < H - 2) { base += rowGrad(y); n++; } }
    base = n ? base / n : 1;
    if (peak > 0.06 && peak > base * 2.8) return name;
  }
  return null;
}

// Mean luminance and colour difference between mask cells on the silhouette edge and their outside neighbours.
function edgeContrast(S, mask) {
  const { W, H, L, R, G, B } = S; const { box, nx, ny, bits } = mask;
  const cell = (i, j) => {
    const x0 = Math.floor((box.x0 + i / nx * (box.x1 - box.x0)) * W), x1 = Math.ceil((box.x0 + (i + 1) / nx * (box.x1 - box.x0)) * W);
    const y0 = Math.floor((box.y0 + j / ny * (box.y1 - box.y0)) * H), y1 = Math.ceil((box.y0 + (j + 1) / ny * (box.y1 - box.y0)) * H);
    let l = 0, r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const k = y * W + x; l += L[k]; r += R[k]; g += G[k]; b += B[k]; n++; }
    return n ? [l / n, r / n, g / n, b / n] : null;
  };
  let dl = 0, dc = 0, n = 0;
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    if (!bits[j * nx + i]) continue;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (bits[(j + dj) * nx + i + di]) continue;
      // compare one cell further in and out so antialiased edge pixels don't blur the measurement
      const ii = i - di, jj = j - dj, oi = i + 2 * di, oj = j + 2 * dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny || !bits[jj * nx + ii] || oi < 0 || oj < 0 || oi >= nx || oj >= ny || bits[oj * nx + oi]) continue;
      const a = cell(ii, jj), b = cell(oi, oj); if (!a || !b) continue;
      dl += Math.abs(a[0] - b[0]); dc += Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3]) / 1.4; n++;
    }
  }
  return n >= 6 ? { dL: dl / n, dC: dc / n, n } : null;
}

function brightCluster(S, A) {
  const { W, H, L } = S;
  const vals = Float32Array.from(L).sort();
  const thr = Math.max(vals[Math.floor(vals.length * 0.97)], 0.6);
  let sx = 0, sy = 0, n = 0, ll = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const u = x / W, v = y / H;
    if (A.sun?.inFrame && Math.hypot(u - A.sun.x, (v - A.sun.y) * 0.75) < 0.12) continue;
    if (isSkyAt(A, u, v)) continue;
    const l = L[y * W + x]; if (l < thr) continue;
    sx += u; sy += v; ll += l; n++;
  }
  if (!n) return null;
  return { x: sx / n, y: sy / n, l: ll / n, area: n * 4 / (W * H) };
}

// Bright or very saturated compact blobs inside a thin border; a whole side of open sky is fine.
function edgeDistractions(S, A, sub, opts) {
  const { W, H, L, R, G, B } = S;
  const subjL = sub?.faceLum ?? sub?.bodyLum ?? A.stats?.mean ?? 0.45;
  const thr = Math.max(0.82, subjL + 0.3);
  const out = [];
  const band = 0.035;
  for (const side of ['left', 'right', 'top', 'bottom']) {
    let hot = 0, n = 0;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const u = x / W, v = y / H;
      const inSide = side === 'left' ? u < band : side === 'right' ? u > 1 - band : side === 'top' ? v < band : v > 1 - band;
      if (!inSide || isSkyAt(A, u, v)) continue;
      const i = y * W + x, mx = Math.max(R[i], G[i], B[i]), mn = Math.min(R[i], G[i], B[i]);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      if (L[i] > thr || (sat > 0.75 && L[i] > 0.45 && Math.abs(L[i] - subjL) > 0.15)) hot++;
      n++;
    }
    const f = n ? hot / n : 0;
    // open sky along the top (or along the sides of a landscape) is not a distraction
    if (side === 'top' && f > 0.4) continue;
    if (opts.landscape && f > 0.4) continue;
    if (A.sun?.inFrame) continue;
    if (n > 20 && f > (side === 'top' ? 0.08 : 0.05) && f < 0.6) out.push(side);
  }
  return out;
}
