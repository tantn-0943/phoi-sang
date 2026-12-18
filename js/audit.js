// "Duyệt phân tích ảnh" (Phòng AI): the player checks, photo by photo, how a photo is read in three parts: the
// person (pose, hands, clothes, hair), the place (what she sits on, where her feet rest, what is behind her, the
// light) and how it was taken (lens, aperture, camera height: EXIF, Claude's estimate, the game's, the photographer's).
// Photos of the learning set sit in hoc/<category>/ and are listed with Claude's reading of each.
// The AI's raw evidence is shown (MoveNet skeleton, the colour sampled in each body region, CLIP's answers) next to a
// form of fields; each field starts from the AI's suggestion, the player corrects it and adds notes, then marks the
// photo OK. Approved readings are kept in the browser and exported as JSON (without the photo) for the repo's
// test set; the "Chụp lại" levels use an approved reading of the same photo instead of guessing.
import { el, clamp, drawToCanvas } from './util.js';
import { loadPoseModel, detectPose, SKELETON } from './ai.js';
import { dbAll, dbPut, dbDelete } from './aishots.js';
import { shrink, decodeAll, listCollections } from './photoscene.js';
import { readExif, shotRows, versus, SENSORS } from './shotinfo.js';
import { detectBlazePose, placeKnees, mirrorImage, unmirrorJoints, meanJoints } from './knees.js';

const STORE = 'audits';
export const FIELDS = {
  pose: [
    ['posture', 'Tư thế', ['đứng', 'ngồi trên bậc hoặc ghế', 'ngồi bệt', 'ngồi xổm', 'quỳ', 'nằm', 'đang bước']],
    ['torso', 'Thân người', ['thẳng', 'nghiêng sang trái', 'nghiêng sang phải', 'cúi về trước', 'ngả ra sau', 'xoay người']],
    ['head', 'Đầu', ['thẳng', 'nghiêng trái', 'nghiêng phải', 'cúi', 'ngẩng']],
    ['facing', 'Hướng người', ['chính diện', 'nghiêng 3/4 sang trái', 'nghiêng 3/4 sang phải', 'nghiêng hẳn', 'quay lưng']],
    ['gaze', 'Mắt', ['nhìn máy', 'nhìn sang trái', 'nhìn sang phải', 'nhìn xuống', 'nhắm mắt']],
    ['armL', 'Tay trái (của người trong ảnh)', ['buông xuôi', 'chống hông', 'chống cằm', 'chạm tóc hoặc đầu', 'đặt lên gối hoặc đùi', 'khoanh tay', 'cầm đồ', 'giơ cao', 'đặt lên vật bên cạnh', 'để sau lưng']],
    ['armR', 'Tay phải (của người trong ảnh)', ['buông xuôi', 'chống hông', 'chống cằm', 'chạm tóc hoặc đầu', 'đặt lên gối hoặc đùi', 'khoanh tay', 'cầm đồ', 'giơ cao', 'đặt lên vật bên cạnh', 'để sau lưng']],
    ['legs', 'Chân', ['đứng thẳng', 'dồn trụ một chân', 'bắt chéo', 'co gối', 'đặt xuống sàn', 'duỗi thẳng', 'xếp sang một bên', 'bước chân']],
  ],
  outfit: [
    ['kind', 'Kiểu', ['áo dài', 'váy liền', 'áo + chân váy', 'áo + quần dài', 'áo + quần short', 'com-lê', 'đồ thể thao', 'khác']],
    ['sleeve', 'Tay áo', ['không tay', 'ngắn', 'lửng', 'dài']],
    ['length', 'Độ dài váy, tà áo', ['không có', 'ngắn', 'ngang gối', 'quá gối', 'chạm đất']],
    ['neck', 'Cổ áo', ['cổ tròn', 'cổ cao', 'cổ vuông', 'trễ vai', 'cổ V', 'có cổ như sơ mi']],
    ['pattern', 'Họa tiết', ['trơn', 'hoa', 'kẻ', 'chấm, da báo', 'jean', 'ren']],
    ['color1', 'Màu chính', 'color'], ['color2', 'Màu phụ (quần, chân váy)', 'color'],
    ['headwear', 'Trên đầu', ['không', 'khăn vấn, mấn (vòng khăn tròn)', 'khăn quàng', 'nón lá', 'mũ', 'hoa cài']], ['headwearColor', 'Màu đồ trên đầu', 'color'],
    ['hairColor', 'Màu tóc', 'color'], ['hairLength', 'Tóc', ['ngắn', 'ngang vai', 'dài', 'búi', 'buộc đuôi ngựa']],
    ['extras', 'Phụ kiện, đồ cầm theo', 'text'],
  ],
  // the place, read for rebuilding it: a seated pose is only right on a seat of the right height with the feet
  // where the photo has them
  scene: [
    ['seat', 'Ngồi trên', ['không ngồi', 'bậc thang', 'bậc thềm, bậc cửa', 'ghế', 'ghế đẩu', 'băng ghế dài', 'bờ tường thấp', 'tảng đá', 'mặt đất', 'bãi cỏ', 'bãi cát', 'xích đu', 'sofa, giường', 'khác']],
    ['seatH', 'Chỗ ngồi cao', ['sát đất', 'thấp hơn gối', 'ngang gối', 'cao hơn gối']],
    ['feet', 'Bàn chân đặt ở', ['trên sàn, nền dưới ghế', 'bậc hoặc nền thấp hơn', 'thả lơ lửng', 'co lên chỗ ngồi', 'cùng mặt đất đang ngồi']],
    ['back', 'Lưng tựa', ['không tựa', 'tựa tường', 'tựa lưng ghế', 'chống tay ra sau', 'tựa vật bên cạnh']],
    ['place', 'Nơi chụp', ['ngoài trời', 'trong nhà', 'studio phông trơn']],
    ['behind', 'Phía sau mẫu', ['tường', 'cửa, cửa sổ', 'cây cối', 'đồi, cánh đồng', 'nhà cửa, phố', 'trời, biển, hồ', 'phông trơn']],
    ['ground', 'Mặt đất, sàn', ['đá, xi măng', 'gạch', 'gỗ', 'cỏ', 'cát', 'đất']],
    ['time', 'Thời gian, kiểu sáng', ['nắng trưa', 'chiều nắng vàng', 'trời râm', 'đêm', 'đèn trong nhà']],
    ['light', 'Hướng sáng chính', ['từ trước mặt mẫu', 'từ bên trái ảnh', 'từ bên phải ảnh', 'sau lưng mẫu (ngược sáng)', 'tản đều']],
    ['bgColor', 'Màu nền chính', 'color'],
    ['sceneExtras', 'Vật trong cảnh', 'text'],
  ],
  shot: [
    ['framing', 'Khung hình', ['toàn thân', 'quá gối', 'nửa người', 'cận mặt']],
    ['orient', 'Chiều ảnh', ['dọc', 'ngang', 'vuông']],
    ['camH', 'Tầm máy', ['thấp hơn mắt mẫu', 'ngang mắt mẫu', 'cao hơn mắt mẫu']],
    ['lens', 'Loại ống kính', ['góc rộng', 'tiêu chuẩn', 'tele']],
  ],
};
const ALL_FIELDS = () => [...FIELDS.pose, ...FIELDS.outfit, ...FIELDS.scene, ...FIELDS.shot];
const TEXT_KEYS = ['extras', 'sceneExtras'];

// ------------------------------------------------------------------ evidence
const hex = (c) => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
function sampleColors(img, kps, aspect) {
  const c = drawToCanvas(img, 360, 360), W = c.width, H = c.height, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const ok = (i) => kps?.[i]?.score > 0.3;
  const P = (i) => ({ x: kps[i].x * W, y: kps[i].y * H });
  const L = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const sh = ok(5) && ok(6) ? L(P(5), P(6), 0.5) : null, hip = ok(11) && ok(12) ? L(P(11), P(12), 0.5) : null, eye = ok(1) && ok(2) ? L(P(1), P(2), 0.5) : null;
  const hp = sh && eye ? Math.abs(sh.y - eye.y) / 0.9 : H * 0.12;
  const med = (p, r) => { const rs = [], gs = [], bs = []; for (let y = Math.max(0, Math.round(p.y - r)); y <= Math.min(H - 1, Math.round(p.y + r)); y++) for (let x = Math.max(0, Math.round(p.x - r)); x <= Math.min(W - 1, Math.round(p.x + r)); x++) { const i = (y * W + x) * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]); } const m = (a) => a.sort((u, v) => u - v)[a.length >> 1]; return rs.length ? [m(rs), m(gs), m(bs)] : null; };
  const regions = [];
  const add = (name, p, r) => { if (!p) return; const col = med(p, r); if (col) regions.push({ name, x: p.x / W, y: p.y / H, r: r / W, color: hex(col) }); };
  if (sh) add('thân', hip ? L(sh, hip, 0.4) : { x: sh.x, y: sh.y + hp * 0.9 }, hp * 0.2);
  for (const [a, b, n] of [[5, 7, 'bắp tay trái'], [6, 8, 'bắp tay phải'], [7, 9, 'cẳng tay trái'], [8, 10, 'cẳng tay phải'], [11, 13, 'đùi trái'], [12, 14, 'đùi phải'], [13, 15, 'ống chân trái'], [14, 16, 'ống chân phải']]) if (ok(a) && ok(b)) add(n, L(P(a), P(b), 0.5), hp * 0.07);
  if (eye) { add('da mặt', { x: eye.x, y: eye.y + hp * 0.28 }, hp * 0.07); add('tóc', { x: eye.x, y: eye.y - hp * 0.34 }, hp * 0.07); }
  return regions;
}
// CLIP answers → suggestions for the fields they speak to
const CLIP_MAP = {
  outfit: { aodai: ['kind', 'áo dài'], dressLong: ['kind', 'váy liền'], dressShort: ['kind', 'váy liền'], skirt: ['kind', 'áo + chân váy'], jeans: ['kind', 'áo + quần dài'], shorts: ['kind', 'áo + quần short'], suit: ['kind', 'com-lê'], casual: ['kind', 'áo + quần dài'] },
  posture: { stand: ['posture', 'đứng'], sit: ['posture', 'ngồi trên bậc hoặc ghế'], sitStairs: ['seat', 'bậc thang'], sitBench: ['seat', 'ghế'] },
  hat: { none: ['headwear', 'không'], nonla: ['headwear', 'nón lá'], scarf: ['headwear', 'khăn vấn, mấn (vòng khăn tròn)'], shawl: ['headwear', 'khăn quàng'], sunhat: ['headwear', 'mũ'], flower: ['headwear', 'hoa cài'] },
  sleeve: { long: ['sleeve', 'dài'], short: ['sleeve', 'ngắn'], none: ['sleeve', 'không tay'] },
  length: { floor: ['length', 'chạm đất'], midi: ['length', 'quá gối'], knee: ['length', 'ngang gối'], short: ['length', 'ngắn'], none: ['length', 'không có'] },
  neck: { mandarin: ['neck', 'cổ cao'], round: ['neck', 'cổ tròn'], square: ['neck', 'cổ vuông'], off: ['neck', 'trễ vai'], v: ['neck', 'cổ V'], shirt: ['neck', 'có cổ như sơ mi'] },
  pattern: { plain: ['pattern', 'trơn'], floral: ['pattern', 'hoa'], stripes: ['pattern', 'kẻ'], denim: ['pattern', 'jean'], lace: ['pattern', 'ren'] },
  hair: { short: ['hairLength', 'ngắn'], shoulder: ['hairLength', 'ngang vai'], long: ['hairLength', 'dài'], bun: ['hairLength', 'búi'], pony: ['hairLength', 'buộc đuôi ngựa'] },
  head: { straight: ['head', 'thẳng'], bowed: ['head', 'cúi'], up: ['head', 'ngẩng'] },
  gaze: { camera: ['gaze', 'nhìn máy'], down: ['gaze', 'nhìn xuống'], closed: ['gaze', 'nhắm mắt'] },
  arms: { lap: ['armL', 'đặt lên gối hoặc đùi'], chin: ['armR', 'chống cằm'], hip: ['armL', 'chống hông'], hair: ['armR', 'chạm tóc hoặc đầu'], hold: ['armL', 'cầm đồ'], book: ['armL', 'cầm đồ'], crossed: ['armL', 'khoanh tay'], raised: ['armL', 'giơ cao'], down: ['armL', 'buông xuôi'] },
  time: { day: ['time', 'nắng trưa'], golden: ['time', 'chiều nắng vàng'], overcast: ['time', 'trời râm'], night: ['time', 'đêm'], indoor: ['time', 'đèn trong nhà'] },
  ground: { grass: ['ground', 'cỏ'], sand: ['ground', 'cát'], stone: ['ground', 'đá, xi măng'], tiles: ['ground', 'gạch'], asphalt: ['ground', 'đá, xi măng'], wood: ['ground', 'gỗ'], dirt: ['ground', 'đất'] },
  place: { beach: ['behind', 'trời, biển, hồ'], lake: ['behind', 'trời, biển, hồ'], park: ['behind', 'cây cối'], garden: ['behind', 'cây cối'], field: ['behind', 'đồi, cánh đồng'], street: ['behind', 'nhà cửa, phố'], alley: ['behind', 'tường'], temple: ['behind', 'nhà cửa, phố'], studio: ['behind', 'phông trơn'], room: ['behind', 'tường'], cafe: ['behind', 'tường'] },
  legs: { straight: ['legs', 'đứng thẳng'], crossed: ['legs', 'bắt chéo'], bent: ['legs', 'co gối'], side: ['legs', 'xếp sang một bên'], stretched: ['legs', 'duỗi thẳng'], step: ['legs', 'bước chân'] },
};
// MoveNet geometry where it is sure: which way the body turns (nose against the ears and shoulders), head tilt
function geometry(kps, aspect) {
  const s = {}, ok = (i) => kps?.[i]?.score > 0.3;
  if (!kps) return s;
  const shW = ok(5) && ok(6) ? Math.abs(kps[5].x - kps[6].x) * aspect : null;
  const ears = [3, 4].filter(ok), earX = ears.length ? ears.reduce((a, i) => a + kps[i].x, 0) / ears.length : null;
  if (ok(0) && earX != null) {
    const off = (kps[0].x - earX) * aspect, eyeW = ok(1) && ok(2) ? Math.abs(kps[1].x - kps[2].x) * aspect : 0.02;
    const side = off < 0 ? 'trái' : 'phải', k = Math.abs(off) / Math.max(eyeW, 0.01);
    s.facing = { value: k < 0.6 ? 'chính diện' : ears.length === 1 && k > 2 ? 'nghiêng hẳn' : `nghiêng 3/4 sang ${side}`, from: `MoveNet: mũi lệch ${side} so với tai` };
  } else if (shW != null && shW < 0.05) s.facing = { value: 'nghiêng hẳn', from: 'MoveNet: vai hẹp' };
  return s;
}
// The reviewer's reasoning rules, run on MoveNet's joints: sides belong to the person, joints the model only guessed
// are skipped, a hand spread on the seat means sitting, crossed legs put one thigh across the body's midline, a
// seated body faces where its thighs point, and the head is read against the shoulders. A field the rules cannot
// settle is left to CLIP, or dropped when the rules contradict it. The thresholds were measured on the 19 sitting
// photos of the learning set (hoc/ngoi). Returns the answers, the CLIP answers to drop ('field' or 'field:value'),
// and CLIP answers to keep over a rule's ('field:value').
export function poseRules(kps, aspect) {
  const s = {}, drop = new Set(), keep = new Set();
  if (!kps) return { s, drop, keep };
  const c = (i) => kps[i]?.score ?? 0, ok = (i, m = 0.3) => c(i) > m;
  const P = (i) => [kps[i].x * aspect, kps[i].y], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mid = (a, b) => [(P(a)[0] + P(b)[0]) / 2, (P(a)[1] + P(b)[1]) / 2];
  const deg = (a, b) => Math.atan2(P(b)[1] - P(a)[1], P(b)[0] - P(a)[0]) * 180 / Math.PI;
  const bend = (a, b, e) => { const u = [P(a)[0] - P(b)[0], P(a)[1] - P(b)[1]], v = [P(e)[0] - P(b)[0], P(e)[1] - P(b)[1]];
    return Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1), -1, 1)) * 180 / Math.PI; };
  const toSeg = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1]], L = ab[0] ** 2 + ab[1] ** 2, t = L ? clamp(((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L, 0, 1) : 0;
    return Math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1]); };
  if (!(ok(5) && ok(6))) return { s, drop, keep };
  const shW = dist(P(5), P(6));
  // 1. head against the shoulders. Nose dropped below the ear line (in eye spacings) = bowed; eyes off level only
  // counts as a tilt when they are also off the shoulder line, since a propped arm can tip the shoulders alone
  if (ok(0) && ok(1) && ok(2) && ok(3) && ok(4)) {
    const eyeW = dist(P(1), P(2)) || 1e-3, ear = mid(3, 4), off = (P(0)[0] - ear[0]) / eyeW, yaw = Math.abs(off), bow = (P(0)[1] - ear[1]) / eyeW;
    const turned = `nhìn sang ${off < 0 ? 'trái' : 'phải'}`;
    if (yaw < 1) {
      if (bow >= 0.4) s.head = { value: 'cúi', from: 'quy tắc đầu: mũi tụt dưới đường hai tai' };
      else if (bow < -0.15) s.head = { value: 'ngẩng', from: 'quy tắc đầu: mũi cao hơn đường hai tai' };
      else if (bow < 0.35) {
        const eye = deg(2, 1), roll = eye - deg(6, 5), tilt = Math.abs(roll) >= 12 && Math.abs(eye) >= 7 && Math.sign(roll) === Math.sign(eye);
        s.head = tilt ? { value: roll < 0 ? 'nghiêng trái' : 'nghiêng phải', from: `quy tắc đầu: trục mắt lệch ${Math.round(Math.abs(roll))}° so với trục vai` }
          : { value: 'thẳng', from: 'quy tắc đầu: mũi ngang tai, trục mắt theo trục vai' };
        if (yaw < 0.8) { s.gaze = { value: 'nhìn máy', from: 'quy tắc đầu (đoán): mặt hướng máy, đầu không cúi' }; keep.add('gaze:nhắm mắt'); }
      }
    } else if (yaw < 4) { // face turned 3/4: the nose drop reads smaller, so the bar is higher
      if (bow >= 0.9) s.head = { value: 'cúi', from: 'quy tắc đầu: mặt nghiêng, mũi tụt hẳn dưới đường tai' };
      else if (bow < -0.15) s.head = { value: 'ngẩng', from: 'quy tắc đầu: mặt nghiêng, mũi cao hơn đường tai' };
      else if (bow < 0.5) { s.head = { value: 'thẳng', from: 'quy tắc đầu: mặt nghiêng, mũi ngang tai' }; s.gaze = { value: turned, from: 'quy tắc đầu (đoán): mặt quay sang đâu mắt nhìn theo đó' }; keep.add('gaze:nhắm mắt'); }
    }
    if (s.head?.value === 'cúi') s.gaze = { value: 'nhìn xuống', from: 'quy tắc đầu: đầu cúi thì mắt nhìn xuống' };
  }
  if (!(ok(11, 0.25) && ok(12, 0.25))) return { s, drop, keep };
  const hip = mid(11, 12), torso = dist(mid(5, 6), hip) || 1e-3, hipW = dist(P(11), P(12)) || 1e-3;
  // the person's own left, along the hips, in shoulder widths; in a profile the hips overlap and give no axis
  const axis = hipW > 0.35 * shW && hipW < 1.3 * shW ? [(P(11)[0] - P(12)[0]) / hipW, (P(11)[1] - P(12)[1]) / hipW] : null;
  const side = (p) => ((p[0] - hip[0]) * axis[0] + (p[1] - hip[1]) * axis[1]) / shW;
  const knees = c(13) > 0.2 && c(14) > 0.2;
  const thigh = (p) => knees ? Math.min(toSeg(p, P(11), P(13)), toSeg(p, P(12), P(14))) / torso : null;
  // 2. arms. Supporting arm: nearly straight, the hand at hip height or lower, well out past the body and off the
  // thighs. Free arm folded up to the face. Hand resting on a thigh or knee: on the lap (holding something in the lap
  // stays "cầm đồ" when CLIP sees it)
  let support = null;
  for (const [key, sd, name] of [['armL', 0, 'trái'], ['armR', 1, 'phải']]) {
    const sh = 5 + sd, el = 7 + sd, wr = 9 + sd;
    if (!(ok(el) && ok(wr))) continue;
    const a = bend(sh, el, wr), low = (P(wr)[1] - hip[1]) / torso, out = axis ? side(P(wr)) * (sd ? -1 : 1) : null, th = thigh(P(wr));
    if (a > 150 && low > -0.05 && out != null && out > 1.2 && (th == null || th > 0.5)) {
      s[key] = { value: 'đặt lên vật bên cạnh', from: `quy tắc tay trụ: tay ${name} duỗi ${Math.round(a)}°, bàn tay ngang hông, chống ra ngoài thân` }; support = name; continue;
    }
    if (ok(0) && a < 70 && dist(P(wr), P(0)) < 0.75 * torso) {
      const eyeW = ok(1) && ok(2) ? dist(P(1), P(2)) : 0.25 * shW, chin = P(wr)[1] > P(0)[1] && Math.abs(P(wr)[0] - P(0)[0]) < 2 * eyeW;
      s[key] = { value: chin ? 'chống cằm' : 'chạm tóc hoặc đầu', from: `quy tắc tay tự do: tay ${name} gập ${Math.round(a)}°, bàn tay ${chin ? 'dưới cằm' : 'cạnh đầu'}` }; continue;
    }
    if (th != null && th < 0.25) { s[key] = { value: 'đặt lên gối hoặc đùi', from: `quy tắc tay: bàn tay ${name} nằm trên đường đùi` }; keep.add(`${key}:cầm đồ`); }
  }
  if (support) s.posture = { value: 'ngồi trên bậc hoặc ghế', from: `quy tắc ngồi: tay ${support} chống xuống mặt ngồi`, ifStanding: true };
  // 3. legs. Crossed: both knees seen, stacked on one another and past the midline (one thigh crossed over)
  if (axis && ok(13) && ok(14)) {
    const sL = side(P(13)), sR = side(P(14));
    if (Math.abs(sL - sR) < 0.15 && Math.abs(sL + sR) / 2 > 0.3) s.legs = { value: 'bắt chéo', from: `quy tắc vắt chân: hai gối chồng nhau, lệch hẳn sang ${sL + sR < 0 ? 'phải' : 'trái'} trục giữa người` };
  }
  if (!s.legs && Math.max(c(13), c(14), c(15), c(16)) < 0.2) drop.add('legs'); // legs hidden or cut off: no conclusion
  // 4. a seated body faces where its thighs point (the face may still turn back to the camera)
  if (axis && knees) {
    const k = mid(13, 14), dx = (k[0] - hip[0]) / torso;
    if (Math.abs(dx) >= 0.3) s.facing = { value: `nghiêng 3/4 sang ${dx < 0 ? 'trái' : 'phải'}`, from: `quy tắc hướng người: đùi chĩa sang ${dx < 0 ? 'trái' : 'phải'} ảnh`, ifSeated: true };
  }
  return { s, drop, keep };
}
// Hands resting on the knees hide the knees and confuse which foot is which: with both wrists together at the knees,
// the ankles keep the knees' left-right order (the shins cannot form an X when the feet sit side by side)
export function repairSkeleton(kps) {
  if (!kps) return kps;
  const ok = (i) => (kps[i]?.score ?? 0) > 0.2, d = (a, b) => Math.hypot(kps[a].x - kps[b].x, kps[a].y - kps[b].y);
  if (![9, 10, 13, 14, 15, 16].every(ok)) return kps;
  const kneeW = Math.max(d(13, 14), 0.02), handsAtKnees = d(9, 10) < 2 * kneeW && Math.min(d(9, 13), d(9, 14)) < 1.5 * kneeW && Math.min(d(10, 13), d(10, 14)) < 1.5 * kneeW;
  const cross = (a, b, p, q) => { const o = (u, v, w) => Math.sign((kps[v].x - kps[u].x) * (kps[w].y - kps[u].y) - (kps[v].y - kps[u].y) * (kps[w].x - kps[u].x)); return o(a, b, p) !== o(a, b, q) && o(p, q, a) !== o(p, q, b); };
  if (handsAtKnees && cross(13, 15, 14, 16)) { const out = kps.slice(); [out[15], out[16]] = [kps[16], kps[15]]; return out; }
  return kps;
}
export async function gatherEvidence(blob, onStatus) {
  const img = (await decodeAll([blob]))[0];
  let kps = null;
  try { await loadPoseModel(onStatus); kps = repairSkeleton(await detectPose(img)); } catch (e) { console.warn('MoveNet', e); }
  const ev = { kps, colors: sampleColors(img, kps, img.width / img.height), clip: null, w: img.width, h: img.height };
  // a second pose model, for the knees module (knees hidden under a skirt)
  if (kps) try { ev.bz = await detectBlazePose(img, onStatus); } catch (e) { console.warn('BlazePose', e); }
  // and both models again on the mirrored photo: the module averages the two readings
  if (kps) try {
    const flip = mirrorImage(img);
    ev.kpsMirror = unmirrorJoints(repairSkeleton(await detectPose(flip)));
    if (ev.bz) ev.bzMirror = unmirrorJoints(await detectBlazePose(flip, onStatus));
  } catch (e) { console.warn('mirrored reading', e); }
  try {
    const V = await import('./vision.js');
    const v = await V.readScene(img, { person: !!kps, kps, kind: 'day' }, onStatus);
    ev.clip = Object.fromEntries(Object.entries(v.res).map(([k, x]) => [k, { key: x.key, p: +x.p.toFixed(3) }]));
  } catch (e) { console.warn('CLIP', e); }
  ev.shot = await shotEstimate(img, kps);
  return ev;
}
// the game's own reading of how the photo was taken (lens, aperture, camera height and distance, light), as the
// "Chụp lại" levels make it
export async function shotEstimate(img, kps) {
  try {
    const { analyseTarget } = await import('./recreate.js');
    const e = analyseTarget(img, kps);
    return { F: e.F, N: e.N, hEst: e.hEst, D: e.D, pitch: e.pitch, framing: e.framing, kindName: e.kindName, kelvin: e.kelvin, aspect: e.aspect };
  } catch (err) { console.warn('shot estimate', err); return { aspect: img.width / img.height }; }
}
export function suggestions(ev) {
  const s = {};
  for (const [q, map] of Object.entries(CLIP_MAP)) { const a = ev.clip?.[q]; const m = a && map[a.key]; if (m && !(s[m[0]] && q === 'posture')) s[m[0]] = { value: m[1], from: `CLIP ${Math.round(a.p * 100)}%` }; }
  if (s.posture?.value === 'đứng') s.seat = { value: 'không ngồi', from: s.posture.from };
  if (s.seat?.value === 'bậc thang' || s.seat?.value === 'ghế') s.posture = { value: 'ngồi trên bậc hoặc ghế', from: s.seat.from };
  // both hands get CLIP's answer; MoveNet's geometry overrides where it is sure
  if (s.armL && !s.armR) s.armR = { ...s.armL };
  if (s.armR && !s.armL) s.armL = { ...s.armR };
  Object.assign(s, geometry(ev.kps, ev.w / ev.h));
  const rules = poseRules(ev.kps, ev.w / ev.h);
  for (const d of rules.drop) { const [k, v] = d.split(':'); if (s[k] && (!v || s[k].value === v)) delete s[k]; }
  for (const [k, v] of Object.entries(rules.s)) {
    if (s[k] && rules.keep.has(`${k}:${s[k].value}`)) continue;
    if (v.ifStanding) { if (s[k]?.value && s[k].value !== 'đứng') continue; if (s.seat?.value === 'không ngồi') delete s.seat; }
    if (v.ifSeated && !/^ngồi/.test(s.posture?.value || '')) continue;
    const { ifStanding, ifSeated, ...answer } = v; s[k] = answer;
  }
  // a seated person is not standing or stepping
  if (/^ngồi/.test(s.posture?.value || '') && ['đứng thẳng', 'dồn trụ một chân', 'bước chân'].includes(s.legs?.value)) delete s.legs;
  const col = (n) => ev.colors.find(r => r.name === n)?.color;
  if (col('thân')) s.color1 = { value: col('thân'), from: 'màu vùng thân' };
  const legs = col('đùi trái') || col('đùi phải'); if (legs) s.color2 = { value: legs, from: 'màu vùng đùi' };
  if (col('tóc')) s.hairColor = { value: col('tóc'), from: 'màu vùng trên trán' };
  if (s.time) s.place = { value: s.time.value === 'đèn trong nhà' ? 'trong nhà' : ev.clip?.place?.key === 'studio' ? 'studio phông trơn' : 'ngoài trời', from: s.time.from };
  const a = ev.w / ev.h, sh = ev.shot || {};
  s.orient = { value: a > 1.05 ? 'ngang' : a < 0.95 ? 'dọc' : 'vuông', from: 'kích thước ảnh' };
  if (sh.framing) s.framing = { value: { full: 'toàn thân', three: 'quá gối', half: 'nửa người', head: 'cận mặt' }[sh.framing], from: 'MoveNet: khớp thấp nhất còn trong khung' };
  if (sh.F) s.lens = { value: sh.F < 35 ? 'góc rộng' : sh.F <= 60 ? 'tiêu chuẩn' : 'tele', from: `ước tính ${sh.F}mm` };
  if (sh.pitch != null) { const d = sh.pitch * 180 / Math.PI; s.camH = { value: d > 3 ? 'thấp hơn mắt mẫu' : d < -3 ? 'cao hơn mắt mẫu' : 'ngang mắt mẫu', from: `ước tính góc máy ${Math.round(d)}°` }; }
  return s;
}

export function agreement(rec, only) {
  const keys = (only || Object.keys(rec.fields)).filter(k => rec.fields[k] && !TEXT_KEYS.includes(k));
  const same = (k) => { const a = rec.sugg[k]?.value, b = rec.fields[k]; if (!a) return false; if (/^#/.test(b)) { const d = [1, 3, 5].reduce((s, i) => s + Math.abs(parseInt(a.substr(i, 2), 16) - parseInt(b.substr(i, 2), 16)), 0); return d < 90; } return a === b; };
  const ok = keys.filter(same), wrong = keys.filter(k => rec.sugg[k]?.value && !same(k)), none = keys.filter(k => !rec.sugg[k]?.value);
  return { ok: ok.length, total: keys.length, wrong, none };
}
// The player's answers, given in the Claude Code chat and written to audits/truth.json, keyed by the SHA-1 of
// the original photo file. The tab shows the AI against them; nothing has to be typed in the browser.
let truthP = null;
export function loadTruth() { return (truthP ||= fetch('audits/truth.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : { photos: [] }).catch(() => ({ photos: [] }))); }
async function truthFor(hash) { const p = (await loadTruth()).photos.find(p => p.sha1 === hash); return p ? reviewView(p) : null; }
// an approved photo being learned again carries the new reading in `redo`; the tab reviews that, the game keeps the rest
export const reviewView = (p) => p.redo ? { ...p, ...p.redo, scene: { ...(p.scene || {}), ...(p.redo.scene || {}) }, pending: true, redoOf: p.at } : p;
// ------------------------------------------------------------------ storage and export
export async function listAudits() { return (await dbAll(STORE)).sort((a, b) => b.at - a.at); }
export async function hashBlob(blob) { const b = await crypto.subtle.digest('SHA-1', await blob.arrayBuffer()); return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join(''); }
export async function auditFor(blob) { const h = await hashBlob(blob); return (await dbAll(STORE)).find(a => a.hash === h && a.ok) || null; }
function exportJSON(list) {
  const data = list.filter(a => a.ok).map(a => ({ name: a.name, hash: a.hash, approvedAt: new Date(a.okAt).toISOString(), fields: a.fields, notes: a.notes, owner: a.owner || null, exif: a.exif || null, ai: { shot: a.ev.shot || null, suggestions: a.sugg, clip: a.ev.clip, colors: a.ev.colors, keypoints: a.ev.kps?.map(p => [+p.x.toFixed(3), +p.y.toFixed(3), +p.score.toFixed(2)]) } }));
  const blob = new Blob([JSON.stringify({ version: 1, audits: data }, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `phoi-sang-duyet-${new Date().toISOString().slice(0, 10)}.json` }); document.body.append(a); a.click(); a.remove();
}

// ------------------------------------------------------------------ the tab
const JOINT_VI = ['mũi', 'mắt trái', 'mắt phải', 'tai trái', 'tai phải', 'vai trái', 'vai phải', 'khuỷu trái', 'khuỷu phải', 'cổ tay trái', 'cổ tay phải', 'hông trái', 'hông phải', 'gối trái', 'gối phải', 'cổ chân trái', 'cổ chân phải'];
async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch {
    const t = el('textarea', { style: { position: 'fixed', opacity: '0' } }); t.value = txt; document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}
// How far MoveNet's skeleton is from the reviewed one, in lengths of the torso (shoulder centre to hip centre), so
// photos of any size and framing compare; and which joints it missed or placed with confidence in the wrong spot
export function skeletonGap(mn, s, aspect) {
  if (!mn || !s) return null;
  const P = (p) => [p[0] * aspect, p[1]];
  const mid = (a, b) => [(P(s[a])[0] + P(s[b])[0]) / 2, (P(s[a])[1] + P(s[b])[1]) / 2];
  const sh = mid(5, 6), hp = mid(11, 12), T = Math.hypot(sh[0] - hp[0], sh[1] - hp[1]) || 0.2;
  const inside = (p) => p[2] > 0 && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
  const err = s.map((p, i) => mn[i]?.score > 0.3 && inside(p) ? Math.hypot(mn[i].x * aspect - p[0] * aspect, mn[i].y - p[1]) / T : null);
  const group = (is) => { const e = is.map(i => err[i]).filter(v => v != null); return e.length ? e.reduce((a, b) => a + b, 0) / e.length : null; };
  return {
    err, torso: T,
    face: group([0, 1, 2, 3, 4]), arms: group([5, 6, 7, 8, 9, 10]), legs: group([11, 12, 13, 14, 15, 16]),
    missed: s.map((p, i) => p[2] === 2 && inside(p) && !(mn[i]?.score > 0.3) ? i : -1).filter(i => i >= 0),
    wrong: err.map((e, i) => e != null && e > 0.25 ? i : -1).filter(i => i >= 0),
  };
}
// The knees module (js/knees.js) on this photo's evidence, when the game reads the person as seated
export function kneeModule(rec) {
  const ev = rec.ev; if (!ev?.kps || !/^ngồi/.test(rec.sugg?.posture?.value || '')) return null;
  return placeKnees(meanJoints(ev.kps, ev.kpsMirror), meanJoints(ev.bz, ev.bzMirror), ev.w / ev.h);
}
function kneeInfo(rec, s, aspect) {
  const kn = kneeModule(rec); if (!kn) return [];
  const P = (p) => [p[0] * aspect, p[1]], mid = (a, b) => [(P(s[a])[0] + P(s[b])[0]) / 2, (P(s[a])[1] + P(s[b])[1]) / 2];
  const sh = mid(5, 6), hp = mid(11, 12), T = Math.hypot(sh[0] - hp[0], sh[1] - hp[1]) || 0.2;
  const gap = (p, i) => s[i][2] > 0 ? Math.round(Math.hypot((p.x - s[i][0]) * aspect, p.y - s[i][1]) / T * 100) + '%' : null;
  const line = (i) => {
    const name = JOINT_VI[i].replace(/^g/, 'G');
    if (!kn.moved.includes(i)) return `${name}: ${kn.why[i][0] || 'giữ chỗ MoveNet'}${gap(rec.ev.kps[i], i) ? ` (lệch ${gap(rec.ev.kps[i], i)} thân)` : ''}.`;
    const a = gap(kn.kps[i], i), b = gap(rec.ev.kps[i], i);
    return `${name}: ${kn.why[i].join('; ')}${a ? ` → lệch ${a} thân so với khung chuẩn (MoveNet lệch ${b})` : ''}.`;
  };
  return [
    el('b', { text: 'Module gối bị che (chấm tím)' + (rec.ev.bz && rec.ev.kpsMirror ? '' : `: ảnh này chưa có ${rec.ev.bz ? 'lần đọc ảnh lật gương' : 'BlazePose'}, bấm "Chạy lại AI của game trên ảnh này" để có`) }),
    el('small', { class: 'muted', text: line(13) }), el('small', { class: 'muted', text: line(14) }),
  ];
}
function skeletonInfo(rec, truth, s, aspect) {
  if (!s) return [];
  const n = (v) => s.filter(p => p[2] === v).length;
  const fixed = rec.kpsFix && truth?.kps ? rec.kpsFix.filter((p, i) => Math.abs(p[0] - truth.kps[i][0]) > 0.002 || Math.abs(p[1] - truth.kps[i][1]) > 0.002 || p[2] !== truth.kps[i][2]).length : 0;
  const who = rec.kpsFix ? `bạn đã sửa ${fixed} khớp, chưa gửi Claude (bấm nút chép bên dưới rồi dán vào chat)` : truth?.pending || truth?.kpsPending ? 'Claude chấm, chờ bạn duyệt' : 'đã duyệt';
  const g = skeletonGap(rec.ev.kps, s, aspect), pc = (v) => v == null ? 'không so được' : Math.round(v * 100) + '%';
  return [
    el('b', { text: `Khung xương chuẩn: ${who}` }),
    el('small', { class: 'muted', text: `${n(2)} khớp thấy rõ, ${n(1)} khớp bị che (ước đoán), ${n(0)} khớp nằm ngoài khung ảnh.` }),
    g ? el('small', { class: 'muted', text: `MoveNet lệch so với khung chuẩn, tính theo chiều dài thân: mặt ${pc(g.face)}, vai và tay ${pc(g.arms)}, hông và chân ${pc(g.legs)}.` }) : null,
    g?.missed.length ? el('small', { class: 'muted', text: `MoveNet bỏ sót ${g.missed.length} khớp thấy rõ: ${g.missed.map(i => JOINT_VI[i]).join(', ')}.` }) : null,
    g?.wrong.length ? el('small', { class: 'muted', text: `MoveNet tưởng chắc nhưng đặt sai chỗ (lệch hơn 1/4 thân): ${g.wrong.map(i => JOINT_VI[i]).join(', ')}.` }) : null,
    ...kneeInfo(rec, s, aspect),
  ];
}
// what an answer says, to tell when Claude has written a new reading of the photo
const truthSig = (t) => JSON.stringify([t.fields, t.notes, t.learned, t.kps, t.shot]);
// counted against the answer as it is now, so edits Claude has already written in are not shown as waiting
function editCount(rec, truth) {
  const ed = rec.edits || {};
  const f = Object.entries(ed.fields || {}).filter(([key, v]) => (truth.fields?.[key] ?? null) !== v).length;
  const n = ed.notes != null && ed.notes !== (truth.notes || ''), k = !!rec.kpsFix && rec.kpsFixFor === JSON.stringify(truth.kps || null);
  return { total: f + (n ? 1 : 0) + (k ? 1 : 0), parts: [f ? `${f} ô` : null, n ? 'ghi chú' : null, k ? 'khung xương' : null].filter(Boolean) };
}
// everything changed on a learning-set photo, as text to paste into the chat
function editPayload(rec, truth, label) {
  const ed = rec.edits || {};
  const out = { anh: truth.name, sha1: truth.sha1, file: truth.file };
  if (rec.relearn) out.hocLai = 'Xoá phân tích hiện có của ảnh này và đọc lại từ đầu';
  const f = Object.entries(ed.fields || {});
  if (f.length) out.suaO = f.map(([k, v]) => ({ o: label(k), key: k, dapAnDangGhi: truth.fields?.[k] ?? null, sua: v }));
  if (ed.notes != null) out.ghiChu = ed.notes;
  if (rec.kpsFix) out.khungXuong = { thuTu: 'mũi, mắt T, mắt P, tai T, tai P, vai T, vai P, khuỷu T, khuỷu P, cổ tay T, cổ tay P, hông T, hông P, gối T, gối P, cổ chân T, cổ chân P; v: 2 thấy, 1 bị che, 0 ngoài khung', kps: rec.kpsFix.map(([x, y, v]) => [+x.toFixed(3), +y.toFixed(3), v]) };
  return JSON.stringify(out, null, 1);
}
const PARTS = [['person', 'Phân tích người'], ['scene', 'Phân tích bối cảnh'], ['shot', 'Thông số ảnh']];
const PART_FIELDS = { person: () => [...FIELDS.pose, ...FIELDS.outfit], scene: () => FIELDS.scene, shot: () => FIELDS.shot };
const CATS = { ngoi: 'Ngồi', dung: 'Đứng', nam: 'Nằm', quy: 'Quỳ', buoc: 'Bước đi' };
const catName = (k) => CATS[k] || k;
// which part one of Claude's notes belongs to (notes written before the parts existed are told by their title)
const notePart = (sec) => sec.part || (/bối cảnh/i.test(sec.title) ? 'scene' : /máy|thông số/i.test(sec.title) ? 'shot' : 'person');
const OWNER_PH = { camera: 'ví dụ Sony A7 IV', lens: 'ví dụ FE 85mm f/1.8', focal: 'mm, ví dụ 85', aperture: 'ví dụ 1.8', shutter: 'ví dụ 1/250', iso: 'ví dụ 100' };

export function auditTab(body, C) {
  let current = null, part = 'person';
  const list = el('div', { class: 'audit-list' }), detail = el('div', { class: 'audit-detail' }), status = el('p', { class: 'muted', style: { margin: 0 } });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { addFiles([...e.target.files]); e.target.value = ''; } });
  const drop = el('div', { class: 'drop' }, el('b', { text: 'Thêm ảnh lẻ để duyệt' }),
    el('span', { text: 'Ảnh của bộ học nằm trong thư mục hoc/ của dự án và hiện ở danh sách bên dưới. Ảnh lẻ thì kéo thả vào đây hoặc' }),
    el('button', { class: 'btn small', onclick: () => input.click(), text: 'Chọn ảnh' }), input);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
  async function addBlob(blob, name, origHash, extra = {}) {
    const hash = await hashBlob(blob);
    const have = (await dbAll(STORE)).find(a => a.hash === hash);
    if (have) {
      // a record from before the tab read EXIF gets it from the original file
      if (extra.exif !== undefined && have.exif === undefined) { have.exif = extra.exif; await dbPut(STORE, [have]); }
      return have;
    }
    status.textContent = `AI đang đọc ${name}…`;
    const ev = await gatherEvidence(blob, (t) => { status.textContent = `${t} (${name})`; });
    const sugg = suggestions(ev), fields = Object.fromEntries(Object.entries(sugg).map(([k, v]) => [k, v.value]));
    const rec = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, hash, origHash, at: Date.now(), blob, ev, sugg, fields, notes: '', ok: false, exif: extra.exif ?? null, file: extra.file || null };
    await dbPut(STORE, [rec]); status.textContent = '';
    return rec;
  }
  async function addFiles(files) {
    let last = null;
    for (const f of files.filter(f => f.type.startsWith('image/'))) last = await addBlob(await shrink(f), f.name, await hashBlob(f), { exif: readExif(await f.arrayBuffer()) });
    await drawList(); if (last) open(last);
  }
  // a photo of the learning set, fetched from hoc/<category>/ and read like a dropped file
  async function openLearn(t, stored) {
    status.textContent = `Đang mở ${t.file}…`;
    try {
      const r = await fetch(t.file, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob(), h = await hashBlob(blob);
      if (h !== t.sha1) C.toast(`${t.file} đã khác file Claude phân tích (có thể đã bị thay). Nhắn Claude đọc lại ảnh này.`);
      const rec = await addBlob(await shrink(blob), t.name, h, { exif: readExif(await blob.arrayBuffer()), file: t.file });
      status.textContent = ''; await drawList(); open(rec);
    } catch {
      status.textContent = `Không mở được ${t.file}: file chưa có trong thư mục, hoặc game không chạy từ thư mục dự án.`;
      if (stored) open(stored);
    }
  }
  async function drawList() {
    const all = await listAudits(), learn = (await loadTruth()).photos.filter(p => p.file).map(reviewView);
    const learnHash = new Set(learn.map(p => p.sha1)), loose = all.filter(a => !learnHash.has(a.origHash));
    const cats = [...new Set(learn.map(p => p.category || 'khac'))];
    const thumb = (src) => el('img', { src, alt: '', loading: 'lazy', style: { width: '56px', height: '42px', objectFit: 'cover', borderRadius: '3px' } });
    const item = (pressed, src, name, sub, onclick) => el('button', { class: 'item', 'aria-pressed': String(pressed), onclick }, thumb(src), el('span', { class: 'grow' }, el('b', { text: name }), el('small', { text: sub })));
    list.replaceChildren(
      el('div', { class: 'lbl', text: 'Bộ học · thư mục hoc/' }),
      ...(learn.length ? cats.flatMap(k => {
        const ps = learn.filter(p => (p.category || 'khac') === k), wait = ps.filter(p => p.pending).length;
        return [el('div', { class: 'audit-cat', text: `${catName(k)} · ${ps.length} ảnh · ${wait ? `${wait} chờ duyệt` : 'đã chốt hết'}` }),
          ...ps.map(t => { const a = all.find(x => x.origHash === t.sha1); const c = a && editCount(a, t);
          const sub = a?.relearn?.for === truthSig(t) ? 'chờ Claude học lại' : (t.redoOf ? 'Claude đọc lại, chờ bạn duyệt' : t.pending ? 'chờ bạn duyệt' : 'đã chốt') + (c?.total ? ` · bạn sửa ${c.parts.join(', ')}, chưa gửi` : '');
          return item(!!current && current.origHash === t.sha1, t.file, t.name, sub, () => openLearn(t, a)); })];
      }) : [el('p', { class: 'muted', text: 'Chưa có ảnh nào: nạp ảnh vào hoc/ngoi/ (hoặc mục khác) rồi báo Claude trong chat.' })]),
      el('div', { class: 'lbl', style: { marginTop: '10px' }, text: `Ảnh lẻ (${loose.filter(a => a.ok).length}/${loose.length} đã OK)` }),
      ...loose.map(a => item(current?.id === a.id, URL.createObjectURL(a.blob), a.name, a.ok ? `✓ OK · AI khớp ${agreement(a).ok}/${agreement(a).total} ô` : 'chưa duyệt', () => open(a))),
      ...(all.some(a => a.ok) ? [el('button', { class: 'btn small', onclick: () => exportJSON(all), text: 'Xuất bộ duyệt (JSON, không kèm ảnh)' })] : []));
    // photos already used in "Chụp lại" levels can be sent here
    const sets = await listCollections();
    const fromSets = sets.flatMap(c => c.files.map((b, i) => ({ b, name: `${c.name} · ảnh ${i + 1}` })));
    if (fromSets.length) list.append(el('div', { class: 'lbl', style: { marginTop: '10px' }, text: 'Ảnh từ màn Chụp lại' }),
      ...fromSets.map(x => el('button', { class: 'btn small', style: { justifyContent: 'flex-start' }, onclick: async () => { const r = await addBlob(x.b, x.name); await drawList(); open(r); }, text: `Đưa vào duyệt: ${x.name}` })));
  }
  async function open(rec) {
    current = rec;
    // answers from the chat take the place of the form; a reading Claude wrote down but you have not agreed to yet
    // (pending) fills the form for you to check, and is not counted as approved
    const truth = rec.origHash ? await truthFor(rec.origHash) : null;
    if (truth) {
      // your edits sit on top of the answer until Claude writes them in: an edit the answer now agrees with is done,
      // and a request to learn the photo again is done once Claude has written a new reading
      const ed = rec.edits ||= {};
      for (const [k, v] of Object.entries(ed.fields || {})) if ((truth.fields?.[k] ?? null) === v) delete ed.fields[k];
      if (ed.notes != null && ed.notes === (truth.notes || '')) delete ed.notes;
      if (rec.relearn && rec.relearn.for !== truthSig(truth)) delete rec.relearn;
      rec.fields = { ...truth.fields, ...(ed.fields || {}) }; rec.notes = ed.notes ?? (truth.notes || '');
      if (!truth.pending) { rec.ok = true; rec.okAt = Date.parse(truth.at) || Date.now(); } rec.fromChat = truth.status || 'đã xác nhận';
      await dbPut(STORE, [rec]);
    }
    // a record read before the tab estimated how the photo was taken gets the estimate now
    if (!rec.ev.shot?.F && !rec.ev.shotTried) {
      status.textContent = 'Đang ước tính thông số chụp…';
      rec.ev.shot = await shotEstimate((await decodeAll([rec.blob]))[0], rec.ev.kps); rec.ev.shotTried = true; rec.sugg = suggestions(rec.ev);
      if (!truth) for (const [k, v] of Object.entries(rec.sugg)) if (rec.fields[k] == null) rec.fields[k] = v.value;
      await dbPut(STORE, [rec]); status.textContent = '';
    }
    rec.owner ||= { ...(truth?.owner || {}) };
    render(rec, truth);
    drawList();
  }
  function render(rec, truth) {
    const url = URL.createObjectURL(rec.blob);
    const cv = el('canvas', { class: 'audit-canvas' });
    // with a reviewed skeleton to check, MoveNet's starts hidden (its toggle brings it back); photos without one show MoveNet's
    const overlay = { skeleton: part === 'person' && !(rec.kpsFix || truth?.kps), colors: false, std: part === 'person', knees: part === 'person' };
    const kn = part === 'person' ? kneeModule(rec) : null;
    // the reviewed skeleton: Claude's placement from the answers, or your drags on top of it (kept in this browser
    // until you send them to Claude)
    if (rec.kpsFix && rec.kpsFixFor !== JSON.stringify(truth?.kps || null)) { delete rec.kpsFix; delete rec.kpsFixAt; delete rec.kpsFixFor; dbPut(STORE, [rec]); }
    const std = () => rec.kpsFix || truth?.kps || null;
    let editing = false, drag = -1, hover = -1;
    // while fixing the skeleton the photo gets a dark margin, so joints outside the frame (ankles below a photo cut at
    // the thighs) show and can be dragged; it is sized when editing starts and after each drop, never during a drag
    let pad = { l: 0, t: 0, r: 0, b: 0 };
    const fitPad = () => {
      const s = std();
      if (!editing || !s) { pad = { l: 0, t: 0, r: 0, b: 0 }; return; }
      const m = 0.15, out = (v) => Math.min(0.6, Math.max(m, v + m));
      pad = { l: out(-Math.min(...s.map(p => p[0]))), r: out(Math.max(...s.map(p => p[0])) - 1), t: out(-Math.min(...s.map(p => p[1]))), b: out(Math.max(...s.map(p => p[1])) - 1) };
    };
    const inFrame = (p) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
    const im = new Image();
    const draw = () => {
      if (!im.complete || !im.naturalWidth) return;
      const W0 = Math.min(1400, im.width), H0 = Math.round(im.height * W0 / im.width);
      const W = Math.round(W0 * (1 + pad.l + pad.r)), H = Math.round(H0 * (1 + pad.t + pad.b));
      const X = (x) => (x + pad.l) * W0, Y = (y) => (y + pad.t) * H0;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      // while editing, the photo and its margin fit the window's height, so an ankle at the bottom can be reached
      cv.style.maxWidth = editing ? `${(88 * W / H).toFixed(2)}vh` : ''; cv.style.margin = editing ? '0 auto' : '';
      const g = cv.getContext('2d'); g.setLineDash([]);
      // canvas pixels per screen pixel: dots, lines and labels keep their on-screen size when the canvas is shown small
      const ui = clamp(W / (cv.getBoundingClientRect().width || W), 1, 3);
      if (pad.l || pad.t || pad.r || pad.b) {
        g.fillStyle = '#25272c'; g.fillRect(0, 0, W, H);
        g.fillStyle = 'rgba(255,255,255,.6)'; g.font = `600 ${Math.round(13 * ui)}px system-ui, sans-serif`; g.fillText('Ngoài khung ảnh: kéo khớp ra đây nếu nó nằm ngoài ảnh', 8 * ui, 20 * ui);
      }
      g.drawImage(im, X(0), Y(0), W0, H0);
      if (pad.l || pad.t || pad.r || pad.b) { g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1; g.setLineDash([6, 4]); g.strokeRect(X(0) - 0.5, Y(0) - 0.5, W0 + 1, H0 + 1); g.setLineDash([]); }
      const k = rec.ev.kps;
      if (overlay.skeleton && k) {
        g.lineWidth = 3; g.strokeStyle = '#3cf';
        for (const [a, b] of SKELETON) { if (k[a].score < 0.3 || k[b].score < 0.3) continue; g.beginPath(); g.moveTo(X(k[a].x), Y(k[a].y)); g.lineTo(X(k[b].x), Y(k[b].y)); g.stroke(); }
        for (const p of k) { g.fillStyle = p.score > 0.3 ? '#3cf' : 'rgba(255,80,80,.8)'; g.beginPath(); g.arc(X(p.x), Y(p.y), 4, 0, 7); g.fill(); }
      }
      // the knees module: where it moved a knee MoveNet only guessed (dotted from MoveNet's spot), thigh from the hip
      if (overlay.knees && kn) for (const i of kn.moved) {
        const p = kn.kps[i], m = k[i], h = k[i - 2], x = X(p.x), y = Y(p.y), r = 7 * ui;
        g.strokeStyle = '#e040fb'; g.lineWidth = 2 * ui;
        g.setLineDash([3 * ui, 4 * ui]); g.beginPath(); g.moveTo(X(m.x), Y(m.y)); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
        g.beginPath(); g.moveTo(X(h.x), Y(h.y)); g.lineTo(x, y); g.stroke();
        g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
        g.fillStyle = i === 13 ? '#e040fb' : '#9c27b0'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = ui; g.stroke();
      }
      const s = std();
      if (overlay.std && s) {
        // yellow is the person's own left side, orange the right; dashed lines and hollow dots are joints hidden
        // under clothes or behind something, placed by estimate; joints outside the frame show as a line to the edge, and
        // while editing as a dashed ring on the margin
        const side = (i) => i === 0 ? '#ffb020' : i % 2 ? '#ffe14d' : '#ff7a1a';
        for (const [a, b] of SKELETON) {
          const hid = s[a][2] < 2 || s[b][2] < 2;
          g.setLineDash(hid ? [7 * ui, 5 * ui] : []); g.lineWidth = (hid ? 2 : 3) * ui;
          g.strokeStyle = a > 4 && a % 2 === b % 2 ? side(a) : '#ffb020';
          g.beginPath(); g.moveTo(X(s[a][0]), Y(s[a][1])); g.lineTo(X(s[b][0]), Y(s[b][1])); g.stroke();
        }
        g.setLineDash([]);
        s.forEach(([x, y, v], i) => {
          if (v === 0 && !editing) return;
          const r = (i === drag || i === hover ? 7 : i < 5 ? 3.5 : 5) * ui;
          g.beginPath(); g.arc(X(x), Y(y), r, 0, 7);
          if (v === 2) { g.fillStyle = side(i); g.fill(); g.strokeStyle = '#000'; g.lineWidth = ui; g.stroke(); }
          else { g.fillStyle = 'rgba(0,0,0,.45)'; g.fill(); g.strokeStyle = side(i); g.lineWidth = 2 * ui; if (v === 0) g.setLineDash([3 * ui, 3 * ui]); g.stroke(); g.setLineDash([]); }
        });
        const t = drag >= 0 ? drag : hover;
        if (t >= 0 && (s[t][2] > 0 || editing)) {
          const txt = JOINT_VI[t] + (s[t][2] === 1 ? ' (bị che)' : s[t][2] === 0 ? ' (ngoài khung)' : ''); g.font = `600 ${Math.round(13 * ui)}px system-ui, sans-serif`;
          const tw = g.measureText(txt).width, x = clamp(X(s[t][0]) + 10 * ui, 2, W - tw - 8 * ui), y = clamp(Y(s[t][1]) - 10 * ui, 14 * ui, H - 4 * ui);
          g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x - 4 * ui, y - 13 * ui, tw + 8 * ui, 18 * ui); g.fillStyle = '#fff'; g.fillText(txt, x, y);
        }
      }
      if (overlay.colors) for (const r of rec.ev.colors) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(X(r.x), Y(r.y), Math.max(6, r.r * W0), 0, 7); g.stroke(); g.fillStyle = r.color; g.fillRect(X(r.x) + 8, Y(r.y) - 8, 16, 16); g.strokeRect(X(r.x) + 8, Y(r.y) - 8, 16, 16); }
    };
    im.onload = () => { draw(); refreshFix(); }; im.src = url;
    // dragging a joint of the reviewed skeleton; a double click marks it seen or hidden
    // pointer position in photo units (0..1 inside the photo, beyond it on the margin) and screen pixels per photo unit
    const at = (e) => { const b = cv.getBoundingClientRect(), sx = b.width / (1 + pad.l + pad.r), sy = b.height / (1 + pad.t + pad.b); return [(e.clientX - b.left) / sx - pad.l, (e.clientY - b.top) / sy - pad.t, sx, sy]; };
    const nearest = (e) => {
      const s = std(); if (!s) return -1; const [x, y, sx, sy] = at(e); let best = -1, bd = 16;
      s.forEach(([px, py, v], i) => { if (v === 0 && !editing) return; const d = Math.hypot((px - x) * sx, (py - y) * sy); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    const keepFix = async () => { rec.kpsFixAt = Date.now(); await dbPut(STORE, [rec]); };
    const own = () => { if (!rec.kpsFix) { rec.kpsFix = std().map(p => [...p]); rec.kpsFixFor = JSON.stringify(truth?.kps || null); } return rec.kpsFix; };
    cv.addEventListener('pointerdown', (e) => {
      if (!editing || !overlay.std) return; const i = nearest(e); if (i < 0) return;
      e.preventDefault(); drag = i; own(); cv.setPointerCapture?.(e.pointerId); draw();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!overlay.std) return;
      if (drag < 0) { const h = nearest(e); if (h !== hover) { hover = h; if (editing) cv.style.cursor = h >= 0 ? 'grab' : 'crosshair'; draw(); } return; }
      // dragged onto the margin the joint is outside the frame; dragged back in from there it counts as hidden
      const [x, y] = at(e); const p = rec.kpsFix[drag]; p[0] = +clamp(x, -pad.l, 1 + pad.r).toFixed(4); p[1] = +clamp(y, -pad.t, 1 + pad.b).toFixed(4);
      if (!inFrame(p)) p[2] = 0; else if (p[2] === 0) p[2] = 1;
      draw();
    });
    const drop = async () => { if (drag < 0) return; drag = -1; fitPad(); draw(); await keepFix(); refreshFix(); refreshEdits(); };
    cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop);
    cv.addEventListener('pointerleave', () => { if (drag < 0 && hover >= 0) { hover = -1; draw(); } });
    cv.addEventListener('dblclick', async (e) => {
      if (!editing) return; const i = nearest(e); if (i < 0) return;
      const p = own()[i]; if (!inFrame(p)) return; p[2] = p[2] === 2 ? 1 : 2; draw(); await keepFix(); refreshFix(); refreshEdits();
    });
    const fixInfo = el('div', { class: 'ai-box', style: { marginTop: '8px' } });
    const refreshFix = () => { fixInfo.replaceChildren(...skeletonInfo(rec, truth, std(), im.naturalWidth ? im.naturalWidth / im.naturalHeight : 0.67).filter(Boolean)); resetBtn.style.display = rec.kpsFix ? '' : 'none'; };
    const editBtn = el('button', { class: 'tog', 'aria-pressed': 'false', text: 'Sửa khung xương' });
    editBtn.onclick = () => {
      editing = !editing; editBtn.setAttribute('aria-pressed', String(editing)); cv.style.cursor = editing ? 'crosshair' : '';
      cv.style.touchAction = editing ? 'none' : '';
      // fixing joints wants the photo big: it takes the whole width while editing, the form moves below
      cv.parentElement.style.gridColumn = editing ? '1 / -1' : '';
      if (editing && !overlay.std) { overlay.std = true; stdBtn.setAttribute('aria-pressed', 'true'); }
      fitPad(); draw();
    };
    const copyBtn = el('button', { class: 'btn small', text: 'Chép khung xương để gửi Claude' });
    copyBtn.onclick = async () => {
      const s = std(); if (!s) return;
      const txt = JSON.stringify({ anh: truth?.name || rec.name, sha1: rec.origHash || rec.hash, daSua: !!rec.kpsFix, thuTu: 'mũi, mắt T, mắt P, tai T, tai P, vai T, vai P, khuỷu T, khuỷu P, cổ tay T, cổ tay P, hông T, hông P, gối T, gối P, cổ chân T, cổ chân P (T/P là bên của người mẫu); v: 2 thấy, 1 bị che, 0 ngoài khung', kps: s.map(([x, y, v]) => [+x.toFixed(3), +y.toFixed(3), v]) });
      await copyText(txt); copyBtn.textContent = 'Đã chép, dán vào chat với Claude'; setTimeout(() => { copyBtn.textContent = 'Chép khung xương để gửi Claude'; }, 2500);
    };
    const resetBtn = el('button', { class: 'btn small', text: 'Bỏ chỗ đã sửa' });
    resetBtn.onclick = async () => { delete rec.kpsFix; delete rec.kpsFixAt; delete rec.kpsFixFor; await dbPut(STORE, [rec]); fitPad(); draw(); refreshFix(); refreshEdits(); };
    refreshFix();
    const tg = (label, key) => el('button', { class: 'tog', 'aria-pressed': String(overlay[key]), onclick: (e) => { overlay[key] = !overlay[key]; e.currentTarget.setAttribute('aria-pressed', String(overlay[key])); draw(); }, text: label });
    const stdBtn = tg('Khung xương chuẩn', 'std');
    const field = ([key, label, opts]) => {
      const s = rec.sugg[key], v = rec.fields[key];
      const note = el('small');
      const shownote = () => {
        const v = rec.fields[key], changed = s && v && v !== s.value, mine = truth && rec.edits?.fields && key in rec.edits.fields;
        note.className = changed || mine ? 'fixed' : 'muted';
        note.textContent = (s ? `AI: ${s.value} (${s.from})${changed ? ' · khác AI' : ''}` : 'AI chưa đọc được ô này') + (mine ? ` · bạn sửa, đáp án đang ghi: ${truth.fields?.[key] ?? 'trống'}` : '');
      };
      const set = (val) => { rec.fields[key] = val || undefined; if (truth) { editField(key, val || null); shownote(); } };
      let ctl;
      if (opts === 'color') ctl = el('input', { type: 'color', value: v || s?.value || '#888888', onchange: (e) => set(e.target.value) });
      else if (opts === 'text') ctl = el('input', { type: 'text', value: v || '', placeholder: key === 'extras' ? 'ví dụ: vòng tay ngọc, giỏ hoa ly' : 'ví dụ: chậu cây, lan can, xe đạp', onchange: (e) => set(e.target.value), style: { width: '100%' } });
      else ctl = el('select', { onchange: (e) => set(e.target.value) }, el('option', { value: '', text: '— chưa chọn —' }), ...opts.map(o => el('option', { value: o, text: o, selected: v === o || null })),
        ...(v && !opts.includes(v) ? [el('option', { value: v, text: v, selected: true })] : []));
      shownote();
      return el('label', { class: 'audit-field' }, el('span', { text: label }), ctl, note);
    };
    // edits to a learning-set photo: kept in this browser, copied to Claude in one go
    const editField = (key, val) => {
      const ed = rec.edits ||= {}; ed.fields ||= {};
      if ((truth.fields?.[key] ?? null) === val) delete ed.fields[key]; else ed.fields[key] = val;
      dbPut(STORE, [rec]); refreshEdits();
    };
    const editInfo = el('small', { class: 'muted' });
    const editCopy = el('button', { class: 'btn primary', text: 'Chép chỗ sửa để gửi Claude' });
    const editReset = el('button', { class: 'btn', text: 'Bỏ mọi chỗ đã sửa' });
    const relearnBtn = el('button', { class: 'btn small' });
    const refreshEdits = () => {
      if (!truth) return;
      const c = editCount(rec, truth);
      editInfo.textContent = rec.relearn ? 'Bạn đã yêu cầu xoá phân tích này để Claude học lại; dán yêu cầu đã chép vào chat.'
        : c.total ? `Bạn đã sửa: ${c.parts.join(', ')}. Chưa gửi Claude.` : 'Chưa sửa gì. Đổi ô nào, ghi chú hay kéo khung xương thì chỗ sửa được giữ lại ở đây.';
      editCopy.disabled = !c.total && !rec.relearn; editReset.style.display = c.total || rec.relearn ? '' : 'none';
      relearnBtn.textContent = rec.relearn ? 'Thôi, không học lại' : 'Xoá phân tích để học lại';
      drawList();
    };
    editCopy.onclick = async () => { await copyText(editPayload(rec, truth, label)); editCopy.textContent = 'Đã chép, dán vào chat với Claude'; setTimeout(() => { editCopy.textContent = 'Chép chỗ sửa để gửi Claude'; }, 2500); };
    editReset.onclick = async () => { delete rec.edits; delete rec.relearn; delete rec.kpsFix; delete rec.kpsFixAt; delete rec.kpsFixFor; await dbPut(STORE, [rec]); await open(rec); };
    relearnBtn.onclick = async () => {
      if (rec.relearn) delete rec.relearn;
      else {
        rec.relearn = { at: Date.now(), for: truthSig(truth) };
        await copyText(editPayload(rec, truth, label)); C.toast('Đã chép yêu cầu học lại: dán vào chat, Claude xoá phân tích cũ và đọc lại ảnh từ đầu.');
      }
      await dbPut(STORE, [rec]); refreshEdits();
    };
    const label = (k) => ALL_FIELDS().find(f => f[0] === k)?.[1] || k;
    const fields = PART_FIELDS[part]();
    const ag = agreement(rec, fields.map(f => f[0]));
    const summary = truth || rec.ok ? el('div', { class: 'ai-box' },
      el('b', { text: `AI của game khớp ${ag.ok}/${ag.total} ô ở phần này` }),
      ag.wrong.length ? el('small', { class: 'muted', text: 'AI đọc sai: ' + ag.wrong.map(k => `${label(k)} (AI: ${rec.sugg[k].value} · đúng: ${rec.fields[k]})`).join('; ') }) : null,
      ag.none.length ? el('small', { class: 'muted', text: 'AI chưa đọc được: ' + ag.none.map(label).join(', ') }) : null,
      rec.fromChat ? el('small', { class: 'muted', text: `Đáp án: ${rec.fromChat}.` }) : null) : null;
    // Claude's reading of this part, beside the photo so each point can be checked against it
    const notes = (truth?.learned || []).filter(sec => notePart(sec) === part);
    if (part === 'scene' && truth?.scene?.reading && !notes.length) notes.push({ title: 'Bối cảnh', items: truth.scene.reading });
    const learnedBox = notes.length ? el('div', { class: 'ai-box', style: { marginTop: '10px' } },
      el('b', { text: truth.redoOf ? 'Claude đọc lại ảnh này, chờ bạn duyệt' : truth.pending ? 'Claude đọc ảnh này như sau, chờ bạn duyệt' : 'Claude đọc ảnh này như sau (bạn đã chốt)' }),
      truth.redoOf ? el('small', { class: 'muted', text: 'Màn Chụp lại vẫn dựng theo bản bạn đã chốt trước đây cho tới khi bạn duyệt bản đọc lại này.' }) : null,
      truth.pending ? el('small', { class: 'muted', text: 'Đối chiếu từng ý với ảnh; chỗ nào sai thì nói trong chat, Claude sửa rồi mới dựng.' }) : null,
      ...notes.flatMap(sec => [el('h3', { text: sec.title, style: { margin: '10px 0 4px' } }), el('ul', { style: { margin: 0, paddingLeft: '18px' } }, ...sec.items.map(t => el('li', { text: t })))])) : null;
    const clipTxt = rec.ev.clip ? Object.entries(rec.ev.clip).map(([k, x]) => `${k}: ${x.key} ${Math.round(x.p * 100)}%`).join(' · ') : 'CLIP chưa đọc được ảnh này';
    const notesBox = el('textarea', { rows: 3, placeholder: 'Ghi chú: AI sai ở đâu, nên nhìn vào chi tiết nào…', onchange: (e) => {
      rec.notes = e.target.value;
      if (truth) { const ed = rec.edits ||= {}; if (e.target.value === (truth.notes || '')) delete ed.notes; else ed.notes = e.target.value; dbPut(STORE, [rec]); refreshEdits(); }
    } }); notesBox.value = rec.notes || '';
    const rerun = el('button', { class: 'btn small', text: 'Chạy lại AI của game trên ảnh này' });
    rerun.onclick = async () => { rerun.disabled = true; rerun.textContent = 'AI đang đọc lại…'; rec.ev = await gatherEvidence(rec.blob, (t) => { rerun.textContent = t; }); rec.sugg = suggestions(rec.ev); rec.evAt = Date.now(); await dbPut(STORE, [rec]); open(rec); };
    const save = async (ok) => { rec.ok = ok; if (ok) rec.okAt = Date.now(); await dbPut(STORE, [rec]); await drawList(); C.toast(ok ? 'Đã lưu ảnh này là OK.' : 'Đã lưu nháp.'); };
    const tabs = el('div', { class: 'audit-parts', role: 'tablist' }, ...PARTS.map(([k, t]) => el('button', { role: 'tab', 'aria-selected': String(part === k), onclick: () => { part = k; render(rec, truth); }, text: t })));
    detail.replaceChildren(
      el('div', { class: 'audit-head' }, el('b', { text: rec.name }), truth?.category ? el('small', { class: 'muted', text: `Bộ học: ${catName(truth.category)}${truth.file ? ' · ' + truth.file : ''}` }) : null),
      tabs,
      el('div', { class: 'audit-grid' },
        el('div', {}, cv,
          part === 'person' ? el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
            ...(std() ? [stdBtn, editBtn] : []), tg('Khung xương MoveNet', 'skeleton'), ...(kn?.moved.length ? [tg('Gối module', 'knees')] : []), tg('Vùng lấy màu', 'colors')) : null,
          part === 'person' ? el('p', { class: 'note', text: (std() ? 'Khung chuẩn: vàng là bên trái của người mẫu, cam là bên phải; nét đứt và chấm rỗng là khớp bị váy, tay hay đồ vật che nên được ước đoán. Bật "Sửa khung xương" rồi kéo chấm về đúng chỗ, bấm đúp để đổi thấy hoặc bị che; khi sửa, ảnh có thêm viền tối để kéo các khớp nằm ngoài khung ảnh (thường là cổ chân). ' : '') + 'Khung MoveNet: chấm xanh là khớp thấy rõ, chấm đỏ là khớp không chắc. Hình thoi tím là gối do module gối bị che đặt lại (nét chấm nối từ chỗ MoveNet đoán, nét liền nối từ hông). Ô vuông cạnh mỗi vòng tròn là màu lấy được ở vùng đó.' }) : null,
          part === 'person' && std() ? fixInfo : null,
          part === 'person' && std() ? el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } }, copyBtn, resetBtn) : null,
          part === 'scene' ? el('p', { class: 'note mono', text: clipTxt }) : null,
          learnedBox),
        el('div', { class: 'audit-form' }, summary,
          ...fields.map(field),
          part === 'shot' ? shotBox(rec, truth) : null,
          el('label', { class: 'audit-field' }, el('span', { text: 'Ghi chú' }), notesBox),
          truth ? el('div', { class: 'ai-box' }, el('b', { text: 'Sửa hoặc học lại ảnh này' }), editInfo,
            el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px', flexWrap: 'wrap', marginTop: '6px' } }, editCopy, editReset, relearnBtn, rerun)) :
          el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px', flexWrap: 'wrap' } },
            el('button', { class: 'btn primary', onclick: () => save(true), text: 'OK, lưu ảnh này' }),
            el('button', { class: 'btn', onclick: () => save(false), text: 'Lưu nháp' }), rerun,
            el('button', { class: 'btn small', onclick: async () => { await dbDelete(STORE, [rec.id]); detail.replaceChildren(); current = null; drawList(); }, text: 'Xóa khỏi danh sách duyệt' })),
          el('p', { class: 'note', text: truth ? 'Ảnh của bộ học: đáp án nằm trong audits/truth.json, tab không tự ghi vào được. Chỗ bạn sửa được giữ trong trình duyệt tới khi Claude ghi vào đáp án; ảnh đã chốt cũng sửa lại được như vậy.' : 'Góp ý từng ảnh trong khung chat với Claude Code: Claude sửa phân tích tới khi bạn chốt, rồi mới dựng dáng và bối cảnh.' }))));
    refreshEdits();
  }
  // How the photo was taken: what the file says, Claude's estimate, the game's, and the photographer's own
  // settings when they share them, with how far each estimate is from those
  function shotBox(rec, truth) {
    const own = rec.owner;
    const keep = async () => { await dbPut(STORE, [rec]); render(rec, truth); };
    const rows = shotRows({ exif: rec.exif, claude: truth?.shot, game: rec.ev.shot, owner: own });
    const exifNote = rec.exif ? 'Cột EXIF đọc từ chính file ảnh.' : rec.exif === null ? 'File này không còn EXIF (ảnh tải từ mạng xã hội thường bị xóa thông số).' : 'Chưa đọc EXIF: thả lại file gốc vào tab để đọc.';
    const sensor = el('select', { onchange: (e) => { own.crop = e.target.value; keep(); } }, ...SENSORS.map(([v, t]) => el('option', { value: v, text: t, selected: (own.crop || '1') === v || null })));
    const cell = (r) => r.key ? el('td', {},
      el('input', { type: 'text', value: own[r.key] || '', placeholder: OWNER_PH[r.key], onchange: (e) => { own[r.key] = e.target.value.trim(); keep(); } }),
      r.key === 'focal' ? sensor : null,
      versus(r) ? el('small', { class: 'muted', text: 'Lệch: ' + versus(r) }) : null) : el('td', { text: '' });
    const copy = el('button', { class: 'btn small', text: 'Chép thông số chủ ảnh để gửi Claude', onclick: async () => {
      const txt = `Thông số chủ ảnh cung cấp cho "${rec.name}": ` + Object.entries(own).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ');
      try { await navigator.clipboard.writeText(txt); C.toast('Đã chép. Dán vào khung chat với Claude.'); } catch { C.toast(txt, 6000); }
    } });
    return el('div', { class: 'shot-box' },
      el('h3', { text: 'Thông số chụp' }),
      el('div', { class: 'shot-wrap' }, el('table', { class: 'shot-table' },
        el('thead', {}, el('tr', {}, ...['', 'EXIF trong file', 'Claude ước tính', 'AI game ước tính', 'Chủ ảnh cung cấp'].map(t => el('th', { text: t })))),
        el('tbody', {}, ...rows.map(r => el('tr', {}, el('th', { text: r.label }), el('td', { text: r.exif || '—' }), el('td', { text: r.claude || '—' }), el('td', { text: r.game || '—' }), cell(r)))))),
      el('small', { class: 'muted', text: exifNote + (truth?.shot?.note ? ' Claude: ' + truth.shot.note : '') }),
      el('small', { class: 'muted', text: 'Chủ ảnh có cho thông số thì điền vào cột cuối: tab tính độ lệch của từng ước tính. Bấm nút dưới để chép gửi Claude, Claude sẽ ghi vào bộ học và chỉnh lại cách ước tính.' }),
      copy);
  }
  body.append(el('div', { class: 'audit' }, el('div', {}, drop, status, list), detail));
  drawList();
}
