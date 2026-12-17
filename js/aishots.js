// "Ảnh mẫu AI": the game plays photographer on the current level. Each try picks a pose, one of the
// level's good spots and a settings variant; main.js shoots it with the real pipeline and the same judge
// as the player, and the best frames are kept. A built-in set per level ships as files in ai-shots/,
// and every batch shot in the browser is kept on this device (IndexedDB).

export const BATCH = { tries: 9, keep: 5, show: 5, min: 3 };

// poses that read well in each kind of scene; the level's own pose is always among the tries
const STANDING = ['stand', 'contrapposto', 'handHip', 'overShoulder', 'hairTouch', 'thinking', 'armsCrossed', 'joy', 'tuckHair', 'bouquetSide', 'bookChest', 'flowerHair', 'armUpHair', 'crossLegs', 'pockets', 'tiltLean', 'twirl', 'chinHands', 'nonLa', 'jump', 'sitGround'];
export function posePool(level, scene) {
  if (level.walking) return [];
  const obj = new Set(level.objectives.map(o => o.id));
  if (obj.has('silhouette')) return ['joy', 'jump', 'twirl', 'armUpHair', 'skyLook', 'handHip'];
  if (obj.has('headshot')) return ['stand', 'hairTouch', 'thinking', 'chinHands', 'tuckHair', 'flowerHair', 'overShoulder'];
  const list = [...STANDING];
  if (scene.sunDir) list.push('shadeSun', 'skyLook');
  if (scene.seat) list.push('sitBench');
  return list;
}

// Settings variants per spot style. Arrays are choices; a try draws one value from each.
const VARY = {
  classic: { canon: { N: [1.8, 2, 2.8], style: ['standard', 'portrait'] }, iphone: { depthN: [1.8, 2.8, 4], style: ['standard', 'warm'] } },
  tight: { canon: { N: [2.8, 3.2, 4] }, iphone: { depthN: [2.8, 4] } },
  fullLow: { canon: { N: [4, 5.6] }, iphone: { style: ['standard', 'vibrant'] } },
  // evaluative metering plus compensation: the spot meter sits mid-frame, the face sits on a third
  backlit: { canon: { N: [2, 2.8], meter: ['eval'], comp: [1, 1.33, 1.67] }, iphone: { comp: [0.67, 1, 1.33] } },
  foreground: { canon: { N: [1.8, 2] }, iphone: { depthN: [1.8, 2.8] } },
  environment: { canon: { N: [5.6, 8], style: ['standard', 'landscape'] }, iphone: { style: ['standard', 'vibrant'] } },
  silhouette: { canon: { comp: [-1.67, -2, -2.33], face: [false] }, iphone: { comp: [-1.33, -1.67, -2], face: [false] } },
  shortLight: { canon: {}, iphone: {} },
  broadLight: { canon: {}, iphone: {} },
  walk: { canon: { lens: ['kit'], focal: [28, 35], mode: ['Tv'], t: [1 / 800, 1 / 1000], isoAuto: [true], af: ['servo'] }, iphone: { zoom: [1, 2], mode: ['photo'] } },
};
export function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
export function choose(obj) { const o = {}; for (const [k, v] of Object.entries(obj || {})) o[k] = Array.isArray(v) ? pick(v) : v; return o; }
export function settingsFor(dev, style, base) {
  const v = choose(VARY[style]?.[dev]);
  // manual exposures (night, studio) were metered for one aperture: keep it
  if (base?.mode === 'M') delete v.N;
  return { ...base, ...v };
}
// the photographer's viewpoint on a walking subject: ahead of her and a little off her line of travel,
// so the path leads into the frame and the verge plants stay out of it
export function walkAngle() { return (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.45); }

// Keep the best frames but avoid near-duplicates (same style and pose) while there are alternatives.
export function pickBest(list, keep) {
  const sorted = [...list].sort((a, b) => b.R.total - a.R.total);
  const out = [], seen = new Set();
  for (const e of sorted) { const rc = e.recipe, k = `${rc.style}|${rc.pose}|${rc.settings.focal ?? rc.settings.zoom}`; if (!seen.has(k) && out.length < keep) { out.push(e); seen.add(k); } }
  for (const e of sorted) if (out.length < keep && !out.includes(e)) out.push(e);
  return out;
}
// A random handful from the level's pool, better frames drawn more often, no repeated recipe.
export function drawSet(pool, n) {
  const left = [...pool], out = [];
  while (left.length && out.length < n) {
    const w = left.map(e => Math.exp(((e.R?.total ?? 60) - 70) / 12));
    let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < left.length - 1 && (r -= w[i]) > 0) i++;
    const [e] = left.splice(i, 1);
    if (!out.some(o => o.recipe && e.recipe && o.recipe.style === e.recipe.style && o.recipe.pose === e.recipe.pose && left.length >= n - out.length)) out.push(e);
  }
  return out;
}

// What is worth keeping of a judged frame: enough to show the score card and to step into the shot.
export function slimR(R) {
  return { total: R.total, stars: R.stars, base: R.base, penalty: R.penalty, ai: R.ai ? { score: R.ai.score, advice: R.ai.advice } : null,
    parts: R.parts.map(p => ({ name: p.name, s: p.s, max: p.max, notes: p.notes })), checks: R.checks.map(c => ({ text: c.text, ok: c.ok, detail: c.detail })) };
}

// ------------------------------------------------------------------ built-in sets (files in the repo)
let libP = null;
export function loadLibrary() {
  return (libP ||= fetch('ai-shots/manifest.json').then(r => r.ok ? r.json() : { levels: {} }).catch(() => ({ levels: {} })));
}
export async function libraryFor(levelId) {
  const lib = await loadLibrary();
  return (lib.levels[levelId] || []).map(m => ({ ...m, url: 'ai-shots/' + m.file, builtIn: true }));
}

// ------------------------------------------------------------------ this device's batches
const DB = 'phoisang-ai', STORE = 'shots', PER_LEVEL = 24;
function idb() {
  return new Promise((ok, fail) => {
    try {
      const r = indexedDB.open(DB, 2);
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }); if (!db.objectStoreNames.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
    } catch (e) { fail(e); }
  });
}
export async function dbAll(store) {
  try { const db = await idb(); return await new Promise((ok, fail) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); }); } catch { return []; }
}
export async function dbPut(store, recs) {
  try { const db = await idb(); await new Promise((ok, fail) => { const tx = db.transaction(store, 'readwrite'); for (const r of recs) tx.objectStore(store).put(r); tx.oncomplete = ok; tx.onerror = () => fail(tx.error); }); return true; } catch { return false; }
}
export async function dbDelete(store, ids) {
  try { const db = await idb(); await new Promise((ok, fail) => { const tx = db.transaction(store, 'readwrite'); for (const id of ids) tx.objectStore(store).delete(id); tx.oncomplete = ok; tx.onerror = () => fail(tx.error); }); } catch { /* ignore */ }
}
const urls = new Map();
export async function savedFor(levelId) {
  const list = (await dbAll(STORE)).filter(r => r.level === levelId).sort((a, b) => b.at - a.at);
  return list.map(r => { if (!urls.has(r.id)) urls.set(r.id, URL.createObjectURL(r.blob)); return { ...r.meta, id: r.id, url: urls.get(r.id), blob: r.blob, saved: true }; });
}
export async function saveShots(levelId, entries) {
  const recs = [];
  for (const e of entries) {
    const blob = await new Promise(r => e.canvas.toBlob(r, 'image/jpeg', 0.9));
    if (blob) recs.push({ id: 'ai-' + e.id, level: levelId, at: Date.now(), blob, meta: metaOf(e) });
  }
  await dbPut(STORE, recs);
  // keep the best few dozen per level
  const all = (await dbAll(STORE)).filter(r => r.level === levelId).sort((a, b) => b.meta.R.total - a.meta.R.total || b.at - a.at);
  if (all.length > PER_LEVEL) await dbDelete(STORE, all.slice(PER_LEVEL).map(r => r.id));
}
export function metaOf(e) { return { R: slimR(e.R), exif: e.exif, recipe: e.recipe, title: e.recipe.title, why: e.recipe.why, dev: e.recipe.dev }; }
