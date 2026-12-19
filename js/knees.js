// Knees hidden under a long skirt or an áo dài. Pose models trained on bare legs put such a knee where the cloth
// falls: low in the empty front drape, on the wrong side of the hips, or tucked under the hip as if the thigh pointed
// at the camera. This module gives a second opinion from MediaPipe's BlazePose (full), and has both models read the
// photo a second time mirrored: for a hidden joint the two readings are nearly independent guesses, so their mean is
// steadier (half the spread between a GPU and a CPU run) and the worst misses shrink. Then it applies the reviewer's
// rules for a seated body (rules 6 and 7 of the pose analysis; measured on the reviewed sitting photos in hoc/ngoi):
//   - a knee MoveNet is sure of, or one held by a shin it can see down to the ankle, stays where it is;
//   - the two models' guesses are averaged, unless one of them puts the knee on the other side of the hips from where
//     most guesses say the thighs go; then only the other model counts;
//   - both thighs go the same way from the hips: an unsure knee on the other side is turned over to that side;
//   - the thighs lie along the seat, so an unsure knee is never far below the hip line (the drape below it is empty);
//   - knees sit side by side: an unsure knee that barely leaves the hips joins the other one at the end of the lap;
//   - except with both hands together on the lap or knees (clasped, hugging the knees, chin on a hand with the elbow on
//     the knee): the legs are then in front of the body under the hands, often pointing at the camera, and the last two
//     rules (made for legs crossed or folded to one side) do not hold.
// Every moved knee keeps the reasons, shown in the review tab.
const TASKS = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
// BlazePose's 33 landmarks in MoveNet's (COCO) order
const COCO = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

let blazeP = null;
export function loadBlazePose(onStatus) {
  if (blazeP) return blazeP;
  blazeP = (async () => {
    onStatus?.('Đang nạp BlazePose (9 MB) để đoán gối bị che…');
    const V = await import(`${TASKS}/vision_bundle.mjs`);
    const files = await V.FilesetResolver.forVisionTasks(`${TASKS}/wasm`);
    const make = (delegate) => V.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', numPoses: 1 });
    try { return await make('GPU'); } catch { return await make('CPU'); }
  })();
  blazeP.catch(() => { blazeP = null; });
  return blazeP;
}
// the photo mirrored left to right, for the second reading
export function mirrorImage(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.translate(img.width, 0); g.scale(-1, 1); g.drawImage(img, 0, 0);
  return c;
}
// joints read on the mirrored photo, put back on the photo: x turned over, and each left joint swapped with its right one
const SWAP = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15];
export function unmirrorJoints(k) { return k ? SWAP.map(j => ({ x: 1 - k[j].x, y: k[j].y, score: k[j].score })) : null; }
// the mean of two readings of the same joints (either may be missing)
export function meanJoints(a, b) {
  if (!a || !b) return a || b || null;
  return a.map((p, i) => ({ x: (p.x + b[i].x) / 2, y: (p.y + b[i].y) / 2, score: (p.score + b[i].score) / 2 }));
}
// BlazePose's joints in MoveNet's shape ({x, y, score} per COCO joint, x and y as fractions of the image), or null
export async function detectBlazePose(img, onStatus) {
  const lm = await loadBlazePose(onStatus);
  const L = lm.detect(img).landmarks?.[0];
  return L ? COCO.map(i => ({ x: L[i].x, y: L[i].y, score: L[i].visibility ?? 0 })) : null;
}

// ankle 0.4: MoveNet often "finds" an ankle at about 0.3 in the hem of a long skirt (ngồi 18), which is no visible shin
// clasp 0.4: wrists closer than 0.4 torso lengths count as hands together (ngồi 12, 13, 14)
export const KNEE_RULES = { unsure: 0.45, ankle: 0.4, low: 0.3, together: 0.6, keep: 0.9, clasp: 0.4 };
const WHY = {
  sure: 'MoveNet chắc chỗ này nên giữ',
  shin: 'thấy ống chân xuống tới cổ chân nên giữ',
  blend: 'lấy trung bình MoveNet và BlazePose',
  onlyMn: 'BlazePose đặt gối này sai phía hông nên chỉ lấy MoveNet',
  onlyBz: 'MoveNet đặt gối này sai phía hông nên lấy BlazePose',
  clasp: 'hai tay đặt cùng nhau trên đùi hoặc gối: chân ở ngay trước người dưới tay nên không nhấc lên mép ghế, không chụm sang bên',
  side: 'lật sang cùng phía với gối kia (hai đùi cùng chạy về một phía)',
  lift: 'nhấc lên ngang mép ghế (đùi nằm theo mặt ghế, vạt rủ bên dưới là vải rỗng)',
  join: 'chụm cạnh gối kia ở cuối đùi (gối khép sát nhau)',
};
// mn: MoveNet joints; bz: BlazePose joints or null; aspect: image width / height. Returns MoveNet's joints with the
// knees placed, and per knee the reasons ({13: [...], 14: [...]}) or null when the hips and shoulders are not sure
export function placeKnees(mn, bz, aspect, R = KNEE_RULES) {
  const ok = (i) => (mn?.[i]?.score ?? 0) > 0.25;
  if (!mn || ![5, 6, 11, 12].every(ok)) return null;
  // in torso lengths from the hip centre (x to the right of the photo, y down), so photos of any size compare
  const hx = (mn[11].x + mn[12].x) / 2 * aspect, hy = (mn[11].y + mn[12].y) / 2;
  const T = Math.hypot((mn[5].x + mn[6].x) / 2 * aspect - hx, (mn[5].y + mn[6].y) / 2 - hy) || 0.2;
  const rel = (p) => [(p.x * aspect - hx) / T, (p.y - hy) / T];
  const r = {}, why = { 13: [], 14: [] }, held = new Set();
  // which way the thighs go: the side of the hips most of the two models' knee guesses are on
  const sgn = (v) => (v < 0 ? -1 : 1);
  const votes = [13, 14].flatMap(i => [rel(mn[i])[0], ...(bz?.[i] ? [rel(bz[i])[0]] : [])]);
  const side = sgn(votes.reduce((s, v) => s + sgn(v), 0) || votes[0]);
  for (const i of [13, 14]) {
    const m = rel(mn[i]);
    if (mn[i].score >= R.unsure) { r[i] = m; held.add(i); why[i].push(WHY.sure); continue; }
    const a = rel(mn[i + 2]), shin = Math.hypot(a[0] - m[0], a[1] - m[1]);
    if (mn[i + 2].score >= R.ankle && a[1] > m[1] + 0.3 && shin >= 0.5 && shin <= 1.3) { r[i] = m; held.add(i); why[i].push(WHY.shin); continue; }
    if (!bz?.[i]) { r[i] = m; continue; }
    const b = rel(bz[i]);
    if (sgn(b[0]) === sgn(m[0]) || Math.abs(b[0]) < 0.15) { r[i] = [(m[0] + b[0]) / 2, (m[1] + b[1]) / 2]; why[i].push(WHY.blend); }
    else if (sgn(m[0]) !== side) { r[i] = b; why[i].push(WHY.onlyBz); }
    else { r[i] = m; why[i].push(WHY.onlyMn); }
  }
  const w9 = rel(mn[9]), w10 = rel(mn[10]), shY = ((mn[5].y + mn[6].y) / 2 - hy) / T;
  const clasped = R.clasp && Math.hypot(w9[0] - w10[0], w9[1] - w10[1]) < R.clasp && Math.min(w9[1], w10[1]) > shY + 0.3;
  const free = [13, 14].filter(i => !held.has(i));
  if (free.length && Math.sign(r[13][0]) !== Math.sign(r[14][0])) {
    const i = free.reduce((a, b) => (Math.abs(r[b][0]) < Math.abs(r[a][0]) ? b : a));
    r[i][0] = -r[i][0]; why[i].push(WHY.side);
  }
  if (clasped) for (const i of free) why[i].push(WHY.clasp);
  else {
    for (const i of free) if (r[i][1] > R.low) { r[i][1] = R.low; why[i].push(WHY.lift); }
    const [near, far] = Math.abs(r[13][0]) <= Math.abs(r[14][0]) ? [13, 14] : [14, 13];
    if (R.together && free.includes(near) && Math.abs(r[near][0]) < R.together * Math.abs(r[far][0])) { r[near][0] = r[far][0] * R.keep; why[near].push(WHY.join); }
  }
  const kps = mn.map(p => ({ ...p }));
  for (const i of free) kps[i] = { x: (hx + r[i][0] * T) / aspect, y: hy + r[i][1] * T, score: mn[i].score, placed: true };
  return { kps, why, moved: free };
}
