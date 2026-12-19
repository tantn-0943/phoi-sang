// On-device scene recognition with CLIP (transformers.js, quantized ViT-B/32; about 90 MB the first time, then
// cached by the browser). Zero-shot questions about the whole photo (what place, what time of day, what the
// person wears, whether they sit, man or woman) and about regions outside the person (what stands behind,
// to the left, to the right, what the ground is) become the scene description the 3D map is built from.
import { clamp, drawToCanvas } from './util.js';

const TJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.1.2';
const MODEL = 'Xenova/clip-vit-base-patch32';
let clipP = null;
export function loadClip(onStatus) {
  if (clipP) return clipP;
  clipP = (async () => {
    onStatus?.('Đang nạp mô hình nhận dạng cảnh CLIP (khoảng 90 MB, chỉ tải lần đầu)…');
    const T = await import(/* @vite-ignore */ TJS);
    T.env.allowLocalModels = false;
    const [tok, proc, text, vision] = await Promise.all([
      T.AutoTokenizer.from_pretrained(MODEL), T.AutoProcessor.from_pretrained(MODEL),
      T.CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: 'q8' }), T.CLIPVisionModelWithProjection.from_pretrained(MODEL, { dtype: 'q8' }),
    ]);
    return { T, tok, proc, text, vision };
  })();
  clipP.catch(() => { clipP = null; });
  return clipP;
}
const norm = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map(x => x / s); };
async function embedTexts(C, texts) {
  const { text_embeds } = await C.text(C.tok(texts, { padding: true, truncation: true }));
  const D = text_embeds.dims[1], d = text_embeds.data;
  return texts.map((_, i) => norm(Array.from(d.slice(i * D, (i + 1) * D))));
}
async function embedImage(C, canvas) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92));
  const img = await C.T.RawImage.fromBlob(blob);
  const { image_embeds } = await C.vision(await C.proc(img));
  return norm(Array.from(image_embeds.data));
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const softmax = (xs, t = 100) => { const m = Math.max(...xs), e = xs.map(x => Math.exp((x - m) * t)); const s = e.reduce((a, b) => a + b, 0); return e.map(x => x / s); };

// Questions, each a set of answers that compete
const Q = {
  place: { beach: 'a photo of a person on a beach by the sea', park: 'a photo of a person in a park with trees and grass', garden: 'a photo of a person in a flower garden', stairs: 'a photo of a person on outdoor stone stairs', street: 'a photo of a person on a city street with buildings', alley: 'a photo of a person in an old town alley with old walls', room: 'a photo of a person inside a room at home', cafe: 'a photo of a person in a cafe', studio: 'a studio portrait in front of a plain backdrop', lake: 'a photo of a person by a lake with mountains', field: 'a photo of a person in a rice field or a meadow', temple: 'a photo of a person at a temple or pagoda' },
  time: { day: 'a photo in bright midday sunlight', golden: 'a photo in warm golden hour sunlight', overcast: 'a photo in soft light on an overcast day', night: 'a photo taken at night', indoor: 'a photo taken indoors with indoor lights' },
  outfit: { aodai: 'a woman wearing a Vietnamese ao dai', dressLong: 'a person wearing a long dress', dressShort: 'a person wearing a short dress', skirt: 'a person wearing a blouse and a skirt', jeans: 'a person wearing jeans', shorts: 'a person wearing shorts', suit: 'a person wearing a suit', casual: 'a person wearing a t-shirt and trousers' },
  hat: { none: 'a person with nothing on the head', nonla: 'a person wearing a conical hat', scarf: 'a woman wearing a round padded fabric head wrap like a halo, a Vietnamese khan van', shawl: 'a woman with a scarf draped over her head', sunhat: 'a person wearing a straw sun hat', flower: 'a flower tucked in the hair' },
  sleeve: { long: 'a person wearing long sleeves', short: 'a person wearing short sleeves', none: 'a person wearing a sleeveless top' },
  length: { floor: 'a long dress or tunic reaching the floor', midi: 'a dress below the knees', knee: 'a knee-length dress', short: 'a short dress above the knees', none: 'trousers and no skirt' },
  neck: { mandarin: 'a high mandarin collar', round: 'a round neckline', square: 'a square neckline', off: 'an off-the-shoulder top', v: 'a v-neck top', shirt: 'a shirt with a collar' },
  pattern: { plain: 'plain solid colour fabric', floral: 'fabric with a floral pattern', stripes: 'striped fabric', denim: 'denim fabric', lace: 'lace fabric' },
  hair: { short: 'a person with short hair', shoulder: 'a person with shoulder-length hair', long: 'a person with long loose hair', bun: 'a person with hair tied up in a bun', pony: 'a person with a ponytail' },
  head: { straight: 'a person holding the head straight', bowed: 'a person with the head bowed looking down', up: 'a person looking up at the sky', tilted: 'a person tilting the head to one side' },
  gaze: { camera: 'a person looking at the camera', side: 'a person looking away to the side', down: 'a person looking down', closed: 'a person with eyes closed' },
  facing: { front: 'a person facing the camera', three: 'a person turned three-quarters away from the camera', profile: 'a person seen in side profile', back: 'a person seen from behind' },
  arms: { lap: 'a person with hands resting on the lap', chin: 'a person resting the chin on a hand', hip: 'a person with a hand on the hip', hair: 'a person touching their hair', hold: 'a person holding flowers', book: 'a person reading a book on the lap', crossed: 'a person with arms crossed', raised: 'a person raising both arms', down: 'a person with arms hanging down' },
  legs: { straight: 'a person standing with straight legs', crossed: 'a person with legs crossed', bent: 'a person sitting with knees bent up', side: 'a person sitting with legs folded to one side', stretched: 'a person sitting with legs stretched out', step: 'a person walking' },
  posture: { stand: 'a person standing', sit: 'a person sitting', sitStairs: 'a person sitting on stairs', sitBench: 'a person sitting on a bench' },
  gender: { f: 'a photo of a woman', m: 'a photo of a man' },
  ground: { grass: 'grass on the ground', sand: 'sand on the ground', stone: 'stone pavement and stone steps', tiles: 'a tiled floor', asphalt: 'an asphalt road', wood: 'a wooden floor', dirt: 'a dirt path' },
};
// things that may stand around the person; each region is asked which of them it shows
const THINGS = { trees: 'trees', bushes: 'green bushes and plants', flowers: 'flowers', pots: 'a basket or pots of flowers', stairs: 'stone stairs', sea: 'the sea', lake: 'a lake', buildings: 'buildings', wall: 'an old wall', fence: 'a fence', railing: 'a railing', columns: 'columns', bench: 'a bench', 'lamp-posts': 'street lamps', lanterns: 'lanterns', mountains: 'mountains', sky: 'the sky', plain: 'a plain empty background' };
let textCache = null;
async function texts(C) {
  if (textCache) return textCache;
  const out = {};
  for (const [k, q] of Object.entries(Q)) out[k] = { keys: Object.keys(q), emb: await embedTexts(C, Object.values(q)) };
  out.things = { keys: Object.keys(THINGS), emb: await embedTexts(C, Object.values(THINGS).map(t => `a photo of ${t}`)) };
  return (textCache = out);
}
const pickOf = (img, q) => { const p = softmax(q.emb.map(e => dot(img, e))); const i = p.indexOf(Math.max(...p)); return { key: q.keys[i], p: p[i], all: Object.fromEntries(q.keys.map((k, j) => [k, p[j]])) }; };

// regions outside the person, as canvases
function crop(img, x0, y0, x1, y1) {
  const c = drawToCanvas(img, 640, 640), W = c.width, H = c.height;
  const o = document.createElement('canvas'), w = Math.max(16, Math.round((x1 - x0) * W)), h = Math.max(16, Math.round((y1 - y0) * H));
  o.width = w; o.height = h; o.getContext('2d').drawImage(c, x0 * W, y0 * H, w, h, 0, 0, w, h);
  return o;
}

export async function readScene(img, est, onStatus) {
  const C = await loadClip(onStatus);
  onStatus?.('CLIP đang nhìn ảnh…');
  const T = await texts(C);
  const whole = await embedImage(C, drawToCanvas(img, 640, 640));
  const res = {};
  for (const k of Object.keys(Q)) res[k] = pickOf(whole, T[k]);
  // regions: behind (above the person's shoulders across the frame), left, right, the ground at the bottom
  let bx = { x0: 0.35, x1: 0.65, y0: 0.15, y1: 1 };
  if (est.person && est.kps) { const ps = est.kps.filter(p => p.score > 0.3); bx = { x0: clamp(Math.min(...ps.map(p => p.x)) - 0.06, 0, 1), x1: clamp(Math.max(...ps.map(p => p.x)) + 0.06, 0, 1), y0: clamp(Math.min(...ps.map(p => p.y)) - 0.1, 0, 1), y1: 1 }; }
  const regions = [];
  if (bx.x0 > 0.12) regions.push(['left', crop(img, 0, 0, bx.x0, 1)]);
  if (bx.x1 < 0.88) regions.push(['right', crop(img, bx.x1, 0, 1, 1)]);
  if (bx.y0 > 0.12) regions.push(['behind', crop(img, 0, 0, 1, bx.y0)]);
  regions.push(['ground', crop(img, 0, 0.8, 1, 1)]);
  const found = [];
  for (const [where, cv] of regions) {
    const e = await embedImage(C, cv);
    const s = T.things.emb.map(t => dot(e, t)), p = softmax(s);
    T.things.keys.forEach((k, i) => { if (k !== 'sky' && k !== 'plain' && p[i] > 0.12) found.push({ kind: k, where: where === 'ground' ? 'front' : where, p: p[i] }); });
    if (where === 'ground') res.groundRegion = pickOf(e, T.ground);
  }
  // also things the whole picture is clearly about (a basket of lilies beside her, stairs she sits on)
  const sw = T.things.emb.map(t => dot(whole, t)), pw = softmax(sw);
  T.things.keys.forEach((k, i) => { if (k !== 'sky' && k !== 'plain' && pw[i] > 0.2 && !found.some(f => f.kind === k)) found.push({ kind: k, where: k === 'pots' ? 'right' : 'behind', p: pw[i] }); });
  return { res, found };
}

// CLIP answers → the map builder's description and changes to the reading (clothes, hat, sitting, who)
const muted = (hex) => { if (!hex) return null; const c = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255), mx = Math.max(...c), mn = Math.min(...c); return mx - mn > 0.16 ? null : hex; };
export function sceneSpec(v, est, base) {
  const { res, found } = v;
  const place = res.place.key, sea = place === 'beach' || found.some(f => f.kind === 'sea');
  const time = res.time.key === 'indoor' && !['room', 'cafe', 'studio'].includes(place) ? (est.kind === 'golden' ? 'golden' : 'day') : res.time.key;
  const els = [];
  const add = (e) => { if (!els.some(x => x.kind === e.kind && x.where === e.where)) els.push(e); };
  if (sea) add({ kind: 'sea', where: 'behind', dist: 10 });
  if (place === 'lake') add({ kind: 'lake', where: 'behind', dist: 12 }), add({ kind: 'mountains', where: 'behind' });
  const sitting = res.posture.key !== 'stand' || est.sitting;
  const onStairs = place === 'stairs' || res.posture.key === 'sitStairs' || found.some(f => f.kind === 'stairs');
  if (onStairs) add({ kind: 'stairs', where: 'behind', dist: 0.8, steps: 10, color: muted(base?.ground?.color) || '#8e8b86' });
  for (const f of found.sort((a, b) => b.p - a.p)) {
    if (['sea', 'lake', 'stairs'].includes(f.kind)) continue;
    const e = { kind: f.kind, where: f.where, amount: clamp(f.p * 2, 0.3, 1) };
    if (f.kind === 'flowers' || f.kind === 'pots') e.color = base?.elements?.find(x => x.kind === 'flowers')?.color || '#f2a2c4';
    if (f.kind === 'wall') { e.dist = 2.5; e.style = place === 'alley' || place === 'temple' ? 'stone' : 'plain'; }
    if (f.kind === 'buildings') e.dist = 14;
    if (f.kind === 'trees') e.dist = 6;
    add(e);
  }
  if ((place === 'park' || place === 'garden') && !els.some(e => e.kind === 'trees')) add({ kind: 'trees', where: 'behind', dist: 8, amount: 0.6 });
  if (place === 'garden' && !els.some(e => e.kind === 'flowers')) add({ kind: 'flowers', where: 'around', amount: 0.8, color: '#f2a2c4' });
  if (time === 'night' && !els.some(e => e.kind === 'lamp-posts')) add({ kind: 'lamp-posts', where: 'around' });
  const gKey = (res.groundRegion?.p ?? 0) > (res.ground.p ?? 0) ? res.groundRegion.key : res.ground.key;
  const spec = {
    place: onStairs ? 'stairs' : place === 'alley' || place === 'temple' ? 'street' : place === 'field' ? 'park' : place, time,
    ground: { type: onStairs ? 'stone' : sea ? 'sand' : gKey, color: muted(base?.ground?.color) || (onStairs ? '#8e8b86' : undefined) }, elements: els,
    subjectOn: sitting && onStairs ? 'stairs' : sitting && (res.posture.key === 'sitBench' || found.some(f => f.kind === 'bench')) ? 'bench' : 'ground',
    seed: base?.seed ?? 7, by: 'CLIP',
  };
  return { spec, sitting, gender: res.gender.key, outfit: res.outfit.key, hat: res.hat.key, notes: [`CLIP: ${res.place.key} ${Math.round(res.place.p * 100)}%, ${res.outfit.key} ${Math.round(res.outfit.p * 100)}%, ${res.posture.key} ${Math.round(res.posture.p * 100)}%, ${res.gender.key}`] };
}
