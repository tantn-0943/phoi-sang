// "Duyệt phân tích ảnh" (Phòng AI): the player checks, photo by photo, how the AI reads a person's pose and clothes.
// The AI's raw evidence is shown (MoveNet skeleton, the colour sampled in each body region, CLIP's answers) next to a
// form of fields; each field starts from the AI's suggestion, the player corrects it and adds notes, then marks the
// photo OK. Approved readings are kept in the browser and exported as JSON (without the photo) for the repo's
// test set; the "Chụp lại" levels use an approved reading of the same photo instead of guessing.
import { el, clamp, drawToCanvas } from './util.js';
import { loadPoseModel, detectPose, SKELETON } from './ai.js';
import { dbAll, dbPut, dbDelete } from './aishots.js';
import { shrink, decodeAll, listCollections } from './photoscene.js';

const STORE = 'audits';
export const FIELDS = {
  pose: [
    ['posture', 'Tư thế', ['đứng', 'ngồi trên bậc hoặc ghế', 'ngồi bệt', 'quỳ', 'nằm', 'đang bước']],
    ['seat', 'Ngồi trên', ['không ngồi', 'bậc thang', 'ghế', 'mặt đất', 'bờ tường thấp']],
    ['torso', 'Thân người', ['thẳng', 'nghiêng sang trái', 'nghiêng sang phải', 'cúi về trước', 'ngả ra sau', 'xoay người']],
    ['head', 'Đầu', ['thẳng', 'nghiêng trái', 'nghiêng phải', 'cúi', 'ngẩng']],
    ['facing', 'Hướng người', ['chính diện', 'nghiêng 3/4 sang trái', 'nghiêng 3/4 sang phải', 'nghiêng hẳn', 'quay lưng']],
    ['gaze', 'Mắt', ['nhìn máy', 'nhìn sang trái', 'nhìn sang phải', 'nhìn xuống', 'nhắm mắt']],
    ['armL', 'Tay trái (của người trong ảnh)', ['buông xuôi', 'chống hông', 'chống cằm', 'chạm tóc hoặc đầu', 'đặt lên gối hoặc đùi', 'khoanh tay', 'cầm đồ', 'giơ cao', 'đặt lên vật bên cạnh', 'để sau lưng']],
    ['armR', 'Tay phải (của người trong ảnh)', ['buông xuôi', 'chống hông', 'chống cằm', 'chạm tóc hoặc đầu', 'đặt lên gối hoặc đùi', 'khoanh tay', 'cầm đồ', 'giơ cao', 'đặt lên vật bên cạnh', 'để sau lưng']],
    ['legs', 'Chân', ['đứng thẳng', 'dồn trụ một chân', 'bắt chéo', 'co gối', 'duỗi thẳng', 'xếp sang một bên', 'bước chân']],
  ],
  outfit: [
    ['kind', 'Kiểu', ['áo dài', 'váy liền', 'áo + chân váy', 'áo + quần dài', 'áo + quần short', 'com-lê', 'đồ thể thao', 'khác']],
    ['sleeve', 'Tay áo', ['không tay', 'ngắn', 'lửng', 'dài']],
    ['length', 'Độ dài váy, tà áo', ['không có', 'ngắn', 'ngang gối', 'quá gối', 'chạm đất']],
    ['neck', 'Cổ áo', ['cổ tròn', 'cổ cao', 'cổ vuông', 'trễ vai', 'cổ V', 'có cổ như sơ mi']],
    ['pattern', 'Họa tiết', ['trơn', 'hoa', 'kẻ', 'jean', 'ren']],
    ['color1', 'Màu chính', 'color'], ['color2', 'Màu phụ (quần, chân váy)', 'color'],
    ['headwear', 'Trên đầu', ['không', 'khăn vấn, mấn (vòng khăn tròn)', 'khăn quàng', 'nón lá', 'mũ', 'hoa cài']], ['headwearColor', 'Màu đồ trên đầu', 'color'],
    ['hairColor', 'Màu tóc', 'color'], ['hairLength', 'Tóc', ['ngắn', 'ngang vai', 'dài', 'búi', 'buộc đuôi ngựa']],
    ['extras', 'Phụ kiện, đồ cầm theo', 'text'],
  ],
};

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
  if (ok(1) && ok(2)) { const t = Math.atan2(kps[2].y - kps[1].y, (kps[2].x - kps[1].x) * aspect) * 180 / Math.PI, a = Math.abs(t) > 90 ? 180 - Math.abs(t) : Math.abs(t); if (a > 12) s.head = { value: (t > 0) === (kps[2].x > kps[1].x) ? 'nghiêng phải' : 'nghiêng trái', from: `MoveNet: hai mắt lệch ${Math.round(a)}°` }; }
  return s;
}
export async function gatherEvidence(blob, onStatus) {
  const img = (await decodeAll([blob]))[0];
  let kps = null;
  try { await loadPoseModel(onStatus); kps = await detectPose(img); } catch (e) { console.warn('MoveNet', e); }
  const ev = { kps, colors: sampleColors(img, kps, img.width / img.height), clip: null, w: img.width, h: img.height };
  try {
    const V = await import('./vision.js');
    const v = await V.readScene(img, { person: !!kps, kps, kind: 'day' }, onStatus);
    ev.clip = Object.fromEntries(Object.entries(v.res).map(([k, x]) => [k, { key: x.key, p: +x.p.toFixed(3) }]));
  } catch (e) { console.warn('CLIP', e); }
  return ev;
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
  const col = (n) => ev.colors.find(r => r.name === n)?.color;
  if (col('thân')) s.color1 = { value: col('thân'), from: 'màu vùng thân' };
  const legs = col('đùi trái') || col('đùi phải'); if (legs) s.color2 = { value: legs, from: 'màu vùng đùi' };
  if (col('tóc')) s.hairColor = { value: col('tóc'), from: 'màu vùng trên trán' };
  return s;
}

export function agreement(rec) {
  const keys = Object.keys(rec.fields).filter(k => rec.fields[k] && !['extras'].includes(k));
  const same = (k) => { const a = rec.sugg[k]?.value, b = rec.fields[k]; if (!a) return false; if (/^#/.test(b)) { const d = [1, 3, 5].reduce((s, i) => s + Math.abs(parseInt(a.substr(i, 2), 16) - parseInt(b.substr(i, 2), 16)), 0); return d < 90; } return a === b; };
  const ok = keys.filter(same), wrong = keys.filter(k => !same(k));
  return { ok: ok.length, total: keys.length, wrong };
}
// The player's answers, given in the Claude Code chat and written to audits/truth.json, keyed by the SHA-1 of
// the original photo file. The tab shows the AI against them; nothing has to be typed in the browser.
let truthP = null;
export function loadTruth() { return (truthP ||= fetch('audits/truth.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : { photos: [] }).catch(() => ({ photos: [] }))); }
async function truthFor(hash) { return (await loadTruth()).photos.find(p => p.sha1 === hash) || null; }
// ------------------------------------------------------------------ storage and export
export async function listAudits() { return (await dbAll(STORE)).sort((a, b) => b.at - a.at); }
export async function hashBlob(blob) { const b = await crypto.subtle.digest('SHA-1', await blob.arrayBuffer()); return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join(''); }
export async function auditFor(blob) { const h = await hashBlob(blob); return (await dbAll(STORE)).find(a => a.hash === h && a.ok) || null; }
function exportJSON(list) {
  const data = list.filter(a => a.ok).map(a => ({ name: a.name, hash: a.hash, approvedAt: new Date(a.okAt).toISOString(), fields: a.fields, notes: a.notes, ai: { suggestions: a.sugg, clip: a.ev.clip, colors: a.ev.colors, keypoints: a.ev.kps?.map(p => [+p.x.toFixed(3), +p.y.toFixed(3), +p.score.toFixed(2)]) } }));
  const blob = new Blob([JSON.stringify({ version: 1, audits: data }, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `phoi-sang-duyet-${new Date().toISOString().slice(0, 10)}.json` }); document.body.append(a); a.click(); a.remove();
}

// ------------------------------------------------------------------ the tab
export function auditTab(body, C) {
  let current = null;
  const list = el('div', { class: 'audit-list' }), detail = el('div', { class: 'audit-detail' }), status = el('p', { class: 'muted', style: { margin: 0 } });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { addFiles([...e.target.files]); e.target.value = ''; } });
  const drop = el('div', { class: 'drop' }, el('b', { text: 'Thêm ảnh để duyệt phân tích dáng và quần áo' }), el('span', { text: 'Kéo thả vào đây hoặc' }), el('button', { class: 'btn small', onclick: () => input.click(), text: 'Chọn ảnh' }), input);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
  async function addBlob(blob, name, origHash) {
    const hash = await hashBlob(blob);
    const have = (await dbAll(STORE)).find(a => a.hash === hash);
    if (have) return have;
    status.textContent = `AI đang đọc ${name}…`;
    const ev = await gatherEvidence(blob, (t) => { status.textContent = `${t} (${name})`; });
    const sugg = suggestions(ev), fields = Object.fromEntries(Object.entries(sugg).map(([k, v]) => [k, v.value]));
    const rec = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, hash, origHash, at: Date.now(), blob, ev, sugg, fields, notes: '', ok: false };
    await dbPut(STORE, [rec]); status.textContent = '';
    return rec;
  }
  async function addFiles(files) {
    let last = null;
    for (const f of files.filter(f => f.type.startsWith('image/'))) last = await addBlob(await shrink(f), f.name, await hashBlob(f));
    await drawList(); if (last) open(last);
  }
  async function drawList() {
    const all = await listAudits();
    list.replaceChildren(el('div', { class: 'lbl', text: `Ảnh đang duyệt (${all.filter(a => a.ok).length}/${all.length} đã OK)` }),
      ...all.map(a => el('button', { class: 'item', 'aria-pressed': String(current?.id === a.id), onclick: () => open(a) },
        el('img', { src: URL.createObjectURL(a.blob), alt: '', style: { width: '56px', height: '42px', objectFit: 'cover', borderRadius: '3px' } }),
        el('span', { class: 'grow' }, el('b', { text: a.name }), el('small', { text: a.ok ? `✓ OK · AI khớp ${agreement(a).ok}/${agreement(a).total} ô` : 'chưa duyệt' })))),
      ...(all.some(a => a.ok) ? [el('button', { class: 'btn small', onclick: () => exportJSON(all), text: 'Xuất bộ duyệt (JSON, không kèm ảnh)' })] : []));
    // photos already used in "Chụp lại" levels can be sent here
    const sets = await listCollections();
    const fromSets = sets.flatMap(c => c.files.map((b, i) => ({ b, name: `${c.name} · ảnh ${i + 1}` })));
    if (fromSets.length) list.append(el('div', { class: 'lbl', style: { marginTop: '10px' }, text: 'Ảnh từ màn Chụp lại' }),
      ...fromSets.map(x => el('button', { class: 'btn small', style: { justifyContent: 'flex-start' }, onclick: async () => { const r = await addBlob(x.b, x.name); await drawList(); open(r); }, text: `Đưa vào duyệt: ${x.name}` })));
  }
  async function open(rec) {
    current = rec;
    // answers from the chat take the place of the form
    const truth = rec.origHash ? await truthFor(rec.origHash) : null;
    if (truth) { rec.fields = { ...truth.fields }; rec.notes = truth.notes || ''; rec.ok = true; rec.okAt = Date.parse(truth.at) || Date.now(); rec.fromChat = truth.status || 'đã xác nhận'; }
    for (const b of list.querySelectorAll('.item')) b.setAttribute('aria-pressed', 'false');
    const url = URL.createObjectURL(rec.blob);
    const cv = el('canvas', { class: 'audit-canvas' });
    const overlay = { skeleton: true, colors: true };
    const draw = () => {
      const im = new Image(); im.onload = () => {
        const W = Math.min(720, im.width), H = Math.round(im.height * W / im.width); cv.width = W; cv.height = H;
        const g = cv.getContext('2d'); g.drawImage(im, 0, 0, W, H);
        const k = rec.ev.kps;
        if (overlay.skeleton && k) {
          g.lineWidth = 3; g.strokeStyle = '#3cf';
          for (const [a, b] of SKELETON) { if (k[a].score < 0.3 || k[b].score < 0.3) continue; g.beginPath(); g.moveTo(k[a].x * W, k[a].y * H); g.lineTo(k[b].x * W, k[b].y * H); g.stroke(); }
          for (const p of k) { g.fillStyle = p.score > 0.3 ? '#3cf' : 'rgba(255,80,80,.8)'; g.beginPath(); g.arc(p.x * W, p.y * H, 4, 0, 7); g.fill(); }
        }
        if (overlay.colors) for (const r of rec.ev.colors) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(r.x * W, r.y * H, Math.max(6, r.r * W), 0, 7); g.stroke(); g.fillStyle = r.color; g.fillRect(r.x * W + 8, r.y * H - 8, 16, 16); g.strokeRect(r.x * W + 8, r.y * H - 8, 16, 16); }
      }; im.src = url;
    };
    draw();
    const tg = (label, key) => el('button', { class: 'tog', 'aria-pressed': 'true', onclick: (e) => { overlay[key] = !overlay[key]; e.currentTarget.setAttribute('aria-pressed', String(overlay[key])); draw(); }, text: label });
    const field = ([key, label, opts]) => {
      const s = rec.sugg[key], v = rec.fields[key];
      let ctl;
      if (opts === 'color') ctl = el('input', { type: 'color', value: v || s?.value || '#888888', onchange: (e) => { rec.fields[key] = e.target.value; } });
      else if (opts === 'text') ctl = el('input', { type: 'text', value: v || '', placeholder: 'ví dụ: vòng tay ngọc, giỏ hoa ly', onchange: (e) => { rec.fields[key] = e.target.value; }, style: { width: '100%' } });
      else ctl = el('select', { onchange: (e) => { rec.fields[key] = e.target.value || undefined; } }, el('option', { value: '', text: '— chưa chọn —' }), ...opts.map(o => el('option', { value: o, text: o, selected: v === o || null })));
      const changed = s && v && v !== s.value;
      return el('label', { class: 'audit-field' }, el('span', { text: label }), ctl,
        el('small', { class: changed ? 'fixed' : 'muted', text: s ? `AI: ${s.value} (${s.from})${changed ? ' · bạn đã sửa' : ''}` : 'AI chưa có gợi ý' }));
    };
    const notes = el('textarea', { rows: 4, placeholder: 'Ghi chú cho mình: AI sai ở đâu, nên nhìn vào chi tiết nào…', onchange: (e) => { rec.notes = e.target.value; } }); notes.value = rec.notes || '';
    const clipTxt = rec.ev.clip ? Object.entries(rec.ev.clip).map(([k, x]) => `${k}: ${x.key} ${Math.round(x.p * 100)}%`).join(' · ') : 'CLIP chưa đọc được ảnh này';
    const label = (k) => [...FIELDS.pose, ...FIELDS.outfit].find(f => f[0] === k)?.[1] || k;
    const ag = agreement(rec);
    const summary = rec.ok ? el('div', { class: 'ai-box' }, el('b', { text: `AI khớp với bạn ${ag.ok}/${ag.total} ô đã duyệt` }),
      rec.fromChat ? el('small', { class: 'muted', text: `Đáp án lấy từ góp ý trong chat (${rec.fromChat}).` }) : null,
      el('small', { class: 'muted', text: ag.wrong.length ? 'Còn sai: ' + ag.wrong.map(k => `${label(k)} (AI: ${rec.sugg[k]?.value || 'chưa có'} · bạn: ${rec.fields[k]})`).join('; ') : 'Tất cả các ô đã duyệt đều khớp.' }),
      rec.evAt ? el('small', { class: 'muted', text: `Phân tích lúc ${new Date(rec.evAt).toLocaleString('vi-VN')}` }) : null) : null;
    const rerun = el('button', { class: 'btn', text: 'Chạy lại phân tích bằng bản mới' });
    rerun.onclick = async () => { rerun.disabled = true; rerun.textContent = 'AI đang đọc lại…'; rec.ev = await gatherEvidence(rec.blob, (t) => { rerun.textContent = t; }); rec.sugg = suggestions(rec.ev); rec.evAt = Date.now(); await dbPut(STORE, [rec]); open(rec); };
    const save = async (ok) => { rec.ok = ok; if (ok) rec.okAt = Date.now(); await dbPut(STORE, [rec]); await drawList(); C.toast(ok ? 'Đã lưu ảnh này là OK.' : 'Đã lưu nháp.'); };
    detail.replaceChildren(
      el('div', { class: 'audit-grid' },
        el('div', {}, cv, el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '6px', marginTop: '6px' } }, tg('Khung xương MoveNet', 'skeleton'), tg('Vùng lấy màu', 'colors')),
          el('p', { class: 'note', text: 'Chấm xanh: khớp MoveNet thấy rõ; chấm đỏ: khớp không chắc. Ô vuông cạnh mỗi vòng tròn là màu lấy được ở vùng đó.' }),
          el('p', { class: 'note mono', text: clipTxt })),
        el('div', { class: 'audit-form' }, summary, rerun,
          el('h3', { text: 'Dáng' }), ...FIELDS.pose.map(field),
          el('h3', { text: 'Quần áo' }), ...FIELDS.outfit.map(field),
          el('label', { class: 'audit-field' }, el('span', { text: 'Ghi chú' }), notes),
          el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px', flexWrap: 'wrap' } },
            el('button', { class: 'btn primary', onclick: () => save(true), text: 'OK, lưu ảnh này' }),
            el('button', { class: 'btn', onclick: () => save(false), text: 'Lưu nháp' }),
            el('button', { class: 'btn small', onclick: async () => { await dbDelete(STORE, [rec.id]); detail.replaceChildren(); current = null; drawList(); }, text: 'Xóa khỏi danh sách duyệt' })),
          el('p', { class: 'note', text: 'Trao đổi chi tiết từng ảnh với Claude Code trong khung chat: gửi ảnh chụp màn hình tab này hoặc file JSON đã xuất. Mình sửa bộ phân tích tới khi bạn bảo ổn mới commit.' }))));
    drawList();
  }
  body.append(el('div', { class: 'audit' }, el('div', {}, drop, status, list), detail));
  drawList();
}
