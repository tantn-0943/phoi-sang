// Canon EOS 800D body controls, following the Instruction Manual (EOS Rebel T7i / 800D, Canon, v1.0):
// Mode Dial order, Main Dial / Av+/- behaviour per mode, ISO button, Quick Control screen,
// cross keys (▲ WB, ▼ Picture Style, ◀ Drive, ▶ AF operation), 45-point AF in three 3×5 blocks,
// AF area modes, AE lock, depth-of-field preview, optical viewfinder (95%, ±2 scale) vs Live View (±3).
import { el, nearestIndex, fmtShutter, fmtN } from './util.js';
import { AP_STOPS, ISO_CANON, SHUTTER_CANON, WB_PRESETS, STYLES, EV_COMP, lensMinN } from './devices.js';

export const DIAL = [
  { id: 'P', label: 'P', mode: 'P' }, { id: 'Tv', label: 'Tv', mode: 'Tv' }, { id: 'Av', label: 'Av', mode: 'Av' }, { id: 'M', label: 'M', mode: 'M' },
  { id: 'filter', label: 'Bộ lọc', mode: 'A+', basic: true, note: 'Bộ lọc sáng tạo chưa mô phỏng; máy chạy như A+.' },
  { id: 'SCN', label: 'SCN', mode: 'A+', basic: true, note: 'Cảnh đặc biệt chưa mô phỏng; máy chạy như A+.' },
  { id: 'sports', label: 'Thể thao', mode: 'Tv', basic: true, preset: { t: 1 / 1000, af: 'servo', isoAuto: true } },
  { id: 'closeup', label: 'Cận cảnh', mode: 'Av', basic: true, preset: { N: 5.6, isoAuto: true } },
  { id: 'landscape', label: 'Phong cảnh', mode: 'Av', basic: true, preset: { N: 8, style: 'landscape', isoAuto: true } },
  { id: 'portrait', label: 'Chân dung', mode: 'Av', basic: true, preset: { N: 1, style: 'portrait', isoAuto: true } },
  { id: 'CA', label: 'CA', mode: 'Av', basic: true, preset: { isoAuto: true } },
  { id: 'flashoff', label: 'Tắt flash', mode: 'A+', basic: true },
  { id: 'A+', label: 'A+', mode: 'A+', basic: true },
];
const AF_OPS = [['one', 'ONE SHOT'], ['aifocus', 'AI FOCUS'], ['servo', 'AI SERVO']];
const AF_AREAS = [['single', 'Một điểm'], ['zone', 'Vùng AF'], ['large', 'Vùng AF lớn'], ['auto', 'Tự động chọn']];
const DRIVES = [['single', 'Chụp đơn'], ['cont', 'Liên tục'], ['t10', 'Hẹn giờ 10 giây'], ['t2', 'Hẹn giờ 2 giây']];
const METERS = [['eval', 'Đánh giá'], ['partial', 'Một phần 6%'], ['spot', 'Điểm 3.5%'], ['center', 'Trung tâm']];

// 45 points: left, centre and right blocks of 3 columns × 5 rows (centre rows slightly wider spaced)
export const AF_POINTS = (() => {
  const pts = [];
  for (const [bx, dy] of [[0.335, 0.072], [0.5, 0.082], [0.665, 0.072]])
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) pts.push({ x: bx + (c - 1) * 0.045, y: 0.5 + (r - 2) * dy, block: bx, r, c });
  return pts;
})();

export function create800D(api) {
  const S = { liveView: false, av: false, isoMode: false, q: null, menu: null, afArea: 'auto', afIdx: 22, drive: 'single', aeLock: null, dof: false, info: 0, programShift: 0, meterActive: 0 };
  const st = () => api.settings();
  const dialIdx = () => Math.max(0, DIAL.findIndex(d => d.id === (st().dial || st().mode)));
  const isBasic = () => !!DIAL[dialIdx()].basic;

  function setDial(i) {
    const d = DIAL[(i + DIAL.length) % DIAL.length];
    const s = st(); s.dial = d.id; s.mode = d.mode;
    if (d.preset) { Object.assign(s, d.preset); if (d.preset.N === 1) s.N = api.optics().nMin; }
    if (d.basic) { s.wb = 'auto'; S.afArea = 'auto'; if (!d.preset?.style) s.style = 'auto'; }
    api.msg(`Vòng xoay chế độ: ${d.label}${d.note ? ' — ' + d.note : ''}`, d.note ? 3000 : 1300);
    api.changed();
  }
  const step = (list, v, dir) => list[Math.max(0, Math.min(list.length - 1, nearestIndex(list, v) + dir))];
  const apList = () => { const o = api.optics(); return AP_STOPS.filter(a => a >= o.nMin - 0.01 && a <= o.nMax + 0.01); };

  // ---------------------------------------------------------------- Main Dial
  function mainDial(dir) {
    const s = st(), ex = api.exposure();
    if (S.q !== null) return qAdjust(dir);
    if (S.menu) return menuMove(dir);
    if (S.isoMode) { s.isoAuto = false; s.iso = step(ISO_CANON, ex.iso, dir); api.msg('ISO ' + s.iso); return api.changed(); }
    if (S.afSelect) return moveAF(dir, 0);
    const m = s.dial || s.mode;
    if (DIAL[dialIdx()].basic) { if (m === 'CA') { s.N = step(apList(), s.N, dir); api.msg('Làm mờ hậu cảnh: ' + fmtN(s.N)); api.changed(); } else api.msg('Chế độ cơ bản: máy tự chọn thông số'); return; }
    if (S.av) {
      if (m === 'M') { s.N = step(apList(), ex.N, dir); api.msg('Khẩu ' + fmtN(s.N)); }
      else { s.comp = step(EV_COMP.filter(v => Math.abs(v) <= (S.liveView ? 3 : 5)), s.comp, dir); api.msg('Bù sáng ' + (s.comp > 0 ? '+' : '') + s.comp.toFixed(1)); }
      return api.changed();
    }
    if (m === 'Tv' || m === 'M') { s.t = step(SHUTTER_CANON, ex.t, dir); api.msg(fmtShutter(s.t)); }
    else if (m === 'Av') { s.N = step(apList(), ex.N, dir); api.msg(fmtN(s.N)); }
    else if (m === 'P') {
      if (performance.now() - S.meterActive > 4000) { api.msg('P: nhấn nửa chừng (F) trước, rồi xoay để dịch chương trình'); return; }
      S.programShift += dir; s.N = step(apList(), ex.N, dir); s.mode = 'Av'; s.dial = 'P'; api.msg('Dịch chương trình ' + fmtN(s.N) + ' *');
    }
    api.changed();
  }

  // ---------------------------------------------------------------- AF points
  function moveAF(dx, dy) {
    if (S.afArea === 'auto') return api.msg('Đang ở Tự động chọn điểm AF: nhấn nút vùng AF (N) để đổi sang Một điểm');
    const p = AF_POINTS[S.afIdx];
    let best = S.afIdx, bd = 9;
    AF_POINTS.forEach((q, i) => {
      const ddx = q.x - p.x, ddy = q.y - p.y;
      if (dx && Math.sign(ddx) !== Math.sign(dx)) return; if (dy && Math.sign(ddy) !== Math.sign(dy)) return;
      if (i === S.afIdx) return;
      const d = dx ? Math.abs(ddx) + Math.abs(ddy) * 3 : Math.abs(ddy) + Math.abs(ddx) * 3;
      if (d < bd) { bd = d; best = i; }
    });
    S.afIdx = best; api.setAFPoint(AF_POINTS[best]);
  }

  // ---------------------------------------------------------------- Quick Control (standard layout, creative zone)
  const qItems = () => [
    { k: 'Tốc độ', get: () => fmtShutter(api.exposure().t), adj: (d) => { if (['Tv', 'M'].includes(st().mode)) st().t = step(SHUTTER_CANON, api.exposure().t, d); } },
    { k: 'Khẩu độ', get: () => fmtN(api.exposure().N), adj: (d) => { if (['Av', 'M'].includes(st().mode)) st().N = step(apList(), api.exposure().N, d); } },
    { k: 'ISO', get: () => (st().isoAuto ? 'AUTO' : st().iso), adj: (d) => { const s = st(); if (s.isoAuto && d > 0) { s.isoAuto = false; s.iso = 100; } else if (!s.isoAuto && s.iso <= 100 && d < 0) s.isoAuto = true; else s.iso = step(ISO_CANON, s.iso, d); } },
    { k: 'Bù sáng', get: () => (st().comp > 0 ? '+' : '') + st().comp.toFixed(1), adj: (d) => { st().comp = step(EV_COMP, st().comp, d); } },
    { k: 'Picture Style', get: () => (STYLES.canon.find(x => x.id === st().style) || STYLES.canon[0]).name, adj: (d) => { const l = STYLES.canon; st().style = l[(l.findIndex(x => x.id === st().style) + d + l.length) % l.length].id; } },
    { k: 'WB', get: () => (WB_PRESETS.find(w => w.id === st().wb) || WB_PRESETS[0]).name, adj: (d) => { const l = WB_PRESETS.filter(w => w.id !== 'kelvin'); st().wb = l[(l.findIndex(x => x.id === st().wb) + d + l.length) % l.length].id; } },
    { k: 'Chế độ AF', get: () => AF_OPS.find(a => a[0] === (st().af === 'mf' ? 'one' : st().afOp || st().af))?.[1] || 'ONE SHOT', adj: (d) => cycleAFOp(d) },
    { k: 'Vùng AF', get: () => AF_AREAS.find(a => a[0] === S.afArea)[1], adj: (d) => { const i = AF_AREAS.findIndex(a => a[0] === S.afArea); S.afArea = AF_AREAS[(i + d + 4) % 4][0]; } },
    { k: 'Đo sáng', get: () => METERS.find(m => m[0] === st().meter)[1], adj: (d) => { const i = METERS.findIndex(m => m[0] === st().meter); st().meter = METERS[(i + d + 4) % 4][0]; } },
    { k: 'Chế độ chụp', get: () => DRIVES.find(x => x[0] === S.drive)[1], adj: (d) => { const i = DRIVES.findIndex(x => x[0] === S.drive); S.drive = DRIVES[(i + d + 4) % 4][0]; } },
  ];
  function cycleAFOp(d) {
    const s = st(); const cur = s.afOp || (s.af === 'servo' ? 'servo' : 'one');
    const i = AF_OPS.findIndex(a => a[0] === cur); const nx = AF_OPS[(i + d + 3) % 3][0];
    s.afOp = nx; s.af = nx === 'servo' ? 'servo' : 'one';
    api.msg(AF_OPS.find(a => a[0] === nx)[1]);
  }
  function qAdjust(d) { if (isBasic()) return api.msg('Màn Q ở chế độ cơ bản bị giới hạn'); qItems()[S.q].adj(d); api.changed(); render(); }

  // ---------------------------------------------------------------- cross-key screens (▲ WB, ▼ Picture Style, ◀ Drive, ▶ AF operation)
  function openMenu(kind) {
    if (isBasic() && kind !== 'drive') { api.msg('Phím này chỉ dùng ở P, Tv, Av, M'); return; }
    const lists = {
      wb: { title: 'Cân bằng trắng', items: WB_PRESETS.filter(w => w.id !== 'kelvin').map(w => [w.id, w.name]), get: () => st().wb, set: (v) => { st().wb = v; } },
      style: { title: 'Picture Style', items: STYLES.canon.map(x => [x.id, x.name]), get: () => st().style, set: (v) => { st().style = v; } },
      drive: { title: 'Chế độ chụp', items: DRIVES, get: () => S.drive, set: (v) => { S.drive = v; } },
      af: { title: 'Chế độ AF', items: AF_OPS, get: () => st().afOp || (st().af === 'servo' ? 'servo' : 'one'), set: (v) => { st().afOp = v; st().af = v === 'servo' ? 'servo' : 'one'; } },
      iso: { title: 'ISO', items: [['auto', 'AUTO'], ...ISO_CANON.map(v => [String(v), String(v)])], get: () => (st().isoAuto ? 'auto' : String(st().iso)), set: (v) => { if (v === 'auto') st().isoAuto = true; else { st().isoAuto = false; st().iso = +v; } } },
    };
    const L = lists[kind];
    S.menu = { ...L, idx: Math.max(0, L.items.findIndex(i => i[0] === L.get())) };
    render();
  }
  function menuMove(d) { const m = S.menu; m.idx = (m.idx + d + m.items.length) % m.items.length; m.set(m.items[m.idx][0]); api.changed(); render(); }
  function closeAll() { S.q = null; S.menu = null; S.isoMode = false; S.afSelect = false; render(); }

  // ---------------------------------------------------------------- buttons
  const actions = {
    modeL: () => setDial(dialIdx() - 1), modeR: () => setDial(dialIdx() + 1),
    dialL: () => mainDial(-1), dialR: () => mainDial(1),
    iso: () => { if (isBasic()) return api.msg('ISO tự động ở chế độ cơ bản'); openMenu('iso'); },
    disp: () => { S.info = (S.info + 1) % 2; api.msg(S.info ? 'Tắt màn hình thông tin' : 'Bật màn hình thông tin'); render(); },
    afArea: () => { const i = AF_AREAS.findIndex(a => a[0] === S.afArea); S.afArea = AF_AREAS[(i + 1) % 4][0]; S.afSelect = true; api.msg('Vùng AF: ' + AF_AREAS.find(a => a[0] === S.afArea)[1]); render(); },
    afPoint: () => { S.afSelect = !S.afSelect; api.msg(S.afSelect ? (S.afArea === 'auto' ? 'Tự động chọn điểm AF — nhấn N để chọn Một điểm' : 'Chọn điểm AF: phím mũi tên / vòng xoay; SET về giữa') : 'Xong chọn điểm AF'); render(); },
    q: () => { if (S.q !== null) { S.q = null; render(); return; } S.menu = null; S.q = 0; render(); },
    info: () => { api.toggleLevel(); },
    live: () => { S.liveView = !S.liveView; api.msg(S.liveView ? 'Live View: ảnh trên màn hình mô phỏng phơi sáng' : 'Kính ngắm quang học: không mô phỏng phơi sáng, thấy cảnh ở khẩu mở hết'); api.changed(); render(); },
    ae: () => { S.aeLock = api.meterEV(); api.msg('Khóa phơi sáng *'); render(); },
    set: () => {
      if (S.menu) { closeAll(); return; }
      if (S.q !== null) { qAdjust(1); return; }
      if (S.afSelect && S.afArea !== 'auto') { S.afIdx = 22; api.setAFPoint(AF_POINTS[22]); return; }
    },
    up: () => (S.q !== null ? qNav(-4) : S.afSelect ? moveAF(0, -1) : S.menu ? menuMove(-1) : openMenu('wb')),
    down: () => (S.q !== null ? qNav(4) : S.afSelect ? moveAF(0, 1) : S.menu ? menuMove(1) : openMenu('style')),
    left: () => (S.q !== null ? qNav(-1) : S.afSelect ? moveAF(-1, 0) : S.menu ? menuMove(-1) : openMenu('drive')),
    right: () => (S.q !== null ? qNav(1) : S.afSelect ? moveAF(1, 0) : S.menu ? menuMove(1) : openMenu('af')),
    menu: () => { closeAll(); api.msg('MENU: dùng bảng bên phải để chỉnh các mục ít dùng'); },
    play: () => api.gallery(), erase: () => api.msg('Mẹo: nút Xóa ở màn hướng dẫn cho xem mẹo chụp — mở "Gợi ý khi bí" (H)'),
  };
  function qNav(d) { const n = qItems().length; S.q = (S.q + d + n) % n; render(); }

  // ---------------------------------------------------------------- keyboard & wheel
  function onKey(e, down) {
    const k = e.key.toLowerCase();
    if (k === 'v') { S.av = down; render(); return true; }
    if (k === '\\') { S.dof = down; if (down) api.msg('Xem trước độ sâu trường ảnh'); api.changed(); return true; }
    if (!down) return false;
    const map = { o: 'iso', q: 'q', enter: 'set', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', b: 'afPoint', n: 'afArea', l: 'live', i: 'info', '*': 'ae', '8': 'ae', p: 'play', ',': 'modeL', '.': 'modeR', escape: 'menu' };
    if (map[k]) { e.preventDefault(); actions[map[k]](); return true; }
    if (k === 'f') S.meterActive = performance.now();
    return false;
  }
  function onWheel(dir) { mainDial(dir); }

  // ---------------------------------------------------------------- overlays
  let ovl = null;
  function render() {
    if (!ovl) return;
    ovl.replaceChildren();
    if (!S.liveView) {
      const g = el('div', { class: 'af45' });
      AF_POINTS.forEach((p, i) => g.append(el('i', { class: (i === S.afIdx && S.afArea === 'single') || (S.afArea === 'zone' && Math.abs(p.block - AF_POINTS[S.afIdx].block) < 0.01 && Math.abs(p.r - AF_POINTS[S.afIdx].r) <= 1) || (S.afArea === 'large' && Math.abs(p.block - AF_POINTS[S.afIdx].block) < 0.01) ? 'on' : '', style: { left: p.x * 100 + '%', top: p.y * 100 + '%' } })));
      ovl.append(g);
    }
    if (S.q !== null) {
      const items = qItems();
      ovl.append(el('div', { class: 'q-screen' },
        el('div', { class: 'q-head', text: `Q · ${DIAL[dialIdx()].label}` }),
        el('div', { class: 'q-grid' }, ...items.map((it, i) => el('div', { class: 'q-cell' + (i === S.q ? ' sel' : '') }, el('small', { text: it.k }), el('b', { text: String(it.get()) })))),
        el('div', { class: 'q-foot', text: 'Mũi tên: chọn mục · Vòng xoay: đổi giá trị · Q: thoát' })));
    } else if (S.menu) {
      const m = S.menu;
      ovl.append(el('div', { class: 'q-screen small' }, el('div', { class: 'q-head', text: m.title }),
        el('div', { class: 'q-list' }, ...m.items.map((it, i) => el('div', { class: 'q-cell' + (i === m.idx ? ' sel' : ''), text: it[1] }))),
        el('div', { class: 'q-foot', text: '◀ ▶ hoặc vòng xoay · SET: xong' })));
    }
    if (S.av) ovl.append(el('div', { class: 'av-hold', text: st().mode === 'M' ? 'Av± + vòng xoay: khẩu độ' : 'Av± + vòng xoay: bù sáng' }));
    api.panelRefresh?.();
  }
  function mount(container) { ovl = container; render(); }

  // the camera back, laid out like the real 800D (top plate above, back below)
  function panel() {
    const B = (id, label, key, cls = '') => el('button', { class: 'cbtn ' + cls, title: key ? `Phím ${key}` : label, onclick: () => actions[id]() }, el('span', { text: label }), key ? el('kbd', { text: key }) : null);
    const hold = (label, key, on, off) => { const b = el('button', { class: 'cbtn', title: `Giữ phím ${key}` }, el('span', { text: label }), el('kbd', { text: key })); b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); return b; };
    return el('div', { class: 'body800' },
      el('div', { class: 'lbl', text: 'Mặt trên' }),
      el('div', { class: 'top-plate' },
        el('div', { class: 'mdial' }, el('button', { class: 'cbtn sm', onclick: actions.modeL, 'aria-label': 'Xoay vòng chế độ ngược', text: '◀' }), el('div', { class: 'mval' }, el('b', { text: DIAL[dialIdx()].label }), el('small', { text: 'vòng chế độ , .' })), el('button', { class: 'cbtn sm', onclick: actions.modeR, 'aria-label': 'Xoay vòng chế độ xuôi', text: '▶' })),
        B('disp', 'DISP'), B('iso', 'ISO', 'O'), B('afArea', 'Vùng AF', 'N'),
        el('div', { class: 'mdial' }, el('button', { class: 'cbtn sm', onclick: actions.dialL, 'aria-label': 'Vòng xoay chính trái', text: '◀' }), el('div', { class: 'mval' }, el('b', { text: 'Vòng xoay' }), el('small', { text: 'cuộn chuột' })), el('button', { class: 'cbtn sm', onclick: actions.dialR, 'aria-label': 'Vòng xoay chính phải', text: '▶' }))),
      el('div', { class: 'lbl', text: 'Mặt sau' }),
      el('div', { class: 'back' },
        el('div', { class: 'col' }, B('menu', 'MENU', 'Esc'), B('info', 'INFO', 'I'), B('play', '▶ Xem', 'P'), B('erase', 'Xóa')),
        el('div', { class: 'col' },
          el('div', { class: 'rowb' }, B('live', 'Live View', 'L', S.liveView ? 'on' : ''), B('ae', '✱', '*'), B('afPoint', 'Điểm AF', 'B', S.afSelect ? 'on' : '')),
          el('div', { class: 'rowb' }, hold('Av±', 'V', () => { S.av = true; render(); }, () => { S.av = false; render(); }), B('q', 'Q', 'Q', S.q !== null ? 'on' : '')),
          el('div', { class: 'cross' },
            el('span'), B('up', '▲ WB', '↑'), el('span'),
            B('left', '◀ Drive', '←'), B('set', 'SET', '↵', 'set'), B('right', 'AF ▶', '→'),
            el('span'), B('down', '▼ Style', '↓'), el('span')))),
      el('div', { class: 'lbl', text: 'Mặt trước' }),
      el('div', { class: 'rowb' }, hold('Xem trước DOF', '\\', () => { S.dof = true; api.changed(); }, () => { S.dof = false; api.changed(); })),
      el('div', { class: 'note', text: `${S.liveView ? 'Live View' : 'Kính ngắm quang học'} · ${DIAL[dialIdx()].label} · Vùng AF: ${AF_AREAS.find(a => a[0] === S.afArea)[1]} · ${DRIVES.find(d => d[0] === S.drive)[1]}${S.aeLock != null ? ' · ✱ khóa AE' : ''}` }));
  }

  return {
    state: S, onKey, onWheel, mount, panel, render, actions,
    isBasic, dialLabel: () => DIAL[dialIdx()].label,
    afPointFor: (nx, ny) => { // click in OVF selects the nearest of the 45 points
      if (S.afArea === 'auto') return null;
      let bi = 0, bd = 9; AF_POINTS.forEach((p, i) => { const d = Math.hypot(p.x - nx, p.y - ny); if (d < bd) { bd = d; bi = i; } });
      S.afIdx = bi; render(); return AF_POINTS[bi];
    },
    lensWideOpen: () => lensMinN(api.optics().lens, api.optics().f),
  };
}
