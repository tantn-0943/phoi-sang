// Phòng AI: aesthetic learners, photo-to-avatar, clip-to-pose and the saved library. All on-device.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { el, uid, loadImageFile, drawToCanvas, clamp } from './util.js';
import { FEATURES, extractFeatures, Learner, thumbOf, loadPoseModel, detectPose, liftTo3D, analyzeAvatar, SKELETON, poseModelLoaded } from './ai.js';
import { Character, DEFAULT_PARAMS, PRESET_MODELS, retarget } from './character.js';
import { TIPS, TIP_GROUPS } from './tips.js';

let C = null;
let tab = 'aesthetic';
const $ = (id) => document.getElementById(id);
const topName = (t) => ({ tshirt: 'áo thun', shirt: 'sơ mi', jacket: 'áo khoác', dress: 'đầm', aodai: 'áo dài', tank: 'áo ba lỗ' }[t] || t);

import { auditTab } from './audit.js';
export function initLab(ctx) {
  C = ctx;
  $('lab-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) openLab(b.dataset.tab); });
}
export function openLab(t) {
  if (t) tab = t;
  for (const b of $('lab-tabs').querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  const body = $('lab-body'); body.replaceChildren();
  preview.detach();
  ({ aesthetic: () => learnerTab('aesthetic'), landscape: () => learnerTab('landscape'), avatar: avatarTab, pose: poseTab, library: libraryTab, tips: tipsTab, audit: () => auditTab(body, C) })[tab]();
}

// ------------------------------------------------------------------ 3D preview (own renderer)
const preview = (() => {
  let r = null, scene, cam, model = null, host = null, raf = 0, yaw = 0, dragging = null, auto = true;
  function init() {
    r = new THREE.WebGLRenderer({ antialias: true });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0c0e);
    const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    cam = new THREE.PerspectiveCamera(28, 0.8, 0.05, 50);
    const key = new THREE.DirectionalLight(0xfff1e0, 2.6); key.position.set(-2, 3, 3); key.castShadow = true; scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfd6ff, 1.6); rim.position.set(2, 2.5, -3); scene.add(rim);
    scene.add(new THREE.HemisphereLight(0x9aa6b8, 0x2a2622, 0.9));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const c = r.domElement; c.className = 'preview3d';
    c.addEventListener('pointerdown', (e) => { dragging = e.clientX; auto = false; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => { if (dragging != null) { yaw += (e.clientX - dragging) * 0.01; dragging = e.clientX; } });
    c.addEventListener('pointerup', () => { dragging = null; });
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (!host || !model) return;
    const w = host.clientWidth, h = Math.round(Math.min(460, w * 1.25));
    if (r.domElement.width !== Math.round(w * devicePixelRatio) || r.domElement.height !== Math.round(h * devicePixelRatio)) { r.setPixelRatio(devicePixelRatio); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    if (auto) yaw += 0.006;
    model.root.rotation.y = yaw;
    const H = model.params.height;
    cam.position.set(0, H * 0.58, H * 2.35); cam.lookAt(0, H * 0.52, 0);
    model.update(t / 1000, 1 / 60, cam.position);
    r.render(scene, cam);
  }
  return {
    attach(parent, params, pose) {
      if (!r) init();
      host = parent; parent.append(r.domElement);
      this.setParams(params); if (pose) this.setPose(pose);
      if (!raf) raf = requestAnimationFrame(frame);
    },
    setParams(params) {
      if (model) { scene.remove(model.root); model.dispose(); }
      model = new Character(params); model.lookAtCam = false; model.gaze = 'camera';
      scene.add(model.root);
      if (this.pose) model.setPose(this.pose, true);
    },
    setPose(pose) { this.pose = pose; if (model) { model.setPose(pose, true); model.lookAtCam = false; } auto = true; yaw = pose?.yawOffset ? pose.yawOffset * Math.PI / 180 : 0; },
    detach() { cancelAnimationFrame(raf); raf = 0; host = null; this.pose = null; },
  };
})();

function fileDrop({ accept, multiple, label, onFiles, id }) {
  const input = el('input', { type: 'file', id, accept, multiple: multiple || null, hidden: true, onchange: (e) => { onFiles([...e.target.files]); e.target.value = ''; } });
  const box = el('div', { class: 'drop' },
    el('b', { text: label }),
    el('span', { text: 'Kéo thả tệp vào đây hoặc' }),
    el('button', { class: 'btn small', onclick: () => input.click(), text: 'Chọn tệp' }), input);
  box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('over'); });
  box.addEventListener('dragleave', () => box.classList.remove('over'));
  box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('over'); onFiles([...e.dataTransfer.files]); });
  return box;
}

// ------------------------------------------------------------------ learners
function learnerTab(kind) {
  const isL = kind === 'landscape';
  const body = $('lab-body');
  const samples = () => C.getSave().learners[kind];
  const prog = el('div', { class: 'prog' }, el('i'));
  const thumbs = el('div', { class: 'thumbs' });
  const profile = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
  const testOut = el('div', { class: 'ai-box', hidden: true });
  const renderThumbs = () => {
    thumbs.replaceChildren(...samples().map((s, i) => el('div', { class: 't' }, el('img', { src: s.thumb, alt: '' }),
      el('button', { 'aria-label': 'Xóa ảnh này khỏi bộ học', onclick: () => { C.save(d => d.learners[kind].splice(i, 1)); renderAll(); }, text: '×' }))));
  };
  const renderProfile = () => {
    const L = new Learner(samples()); const st = L.stats();
    profile.replaceChildren();
    if (!st || L.n < 3) { profile.append(el('p', { class: 'muted', style: { margin: 0 }, text: `Cần ít nhất 3 ảnh để AI bắt đầu chấm (hiện có ${L.n}). Khoảng 15–30 ảnh cùng một gu cho kết quả ổn định.` })); return; }
    const keys = isL ? ['bright', 'contrast', 'sat', 'warmth', 'horizonY', 'topBottom', 'thirds', 'symmetry', 'highlights', 'vignette'] : ['bright', 'contrast', 'sat', 'warmth', 'bokeh', 'cx', 'cy', 'thirds', 'spread', 'shadows'];
    for (const k of keys) {
      const i = FEATURES.findIndex(f => f.key === k); const F = FEATURES[i];
      const sc = (v) => clamp((v - F.lo) / (F.hi - F.lo), 0, 1) * 100;
      const lo = sc(st.mu[i] - st.sig[i]), hi = sc(st.mu[i] + st.sig[i]);
      profile.append(el('div', { class: 'feat' }, el('span', { text: F.name }),
        el('div', { class: 'rng' }, el('i', { style: { left: lo + '%', width: Math.max(2, hi - lo) + '%' } }), el('b', { style: { left: sc(st.mu[i]) + '%' } })),
        el('span', { class: 'mono muted', text: `±${(st.sig[i] / (F.hi - F.lo) * 100).toFixed(0)}%` })));
    }
    profile.append(el('div', { class: 'lbl', style: { marginTop: '6px' }, text: 'Gợi ý cài đặt rút ra từ gu của bạn' }), el('ul', { class: 'objectives' }, ...suggest(st, isL).map(t => el('li', { text: t }))));
  };
  const renderAll = () => { renderThumbs(); renderProfile(); };
  const onFiles = async (files) => {
    const imgs = files.filter(f => f.type.startsWith('image/'));
    if (!imgs.length) { C.toast('Hãy chọn tệp ảnh (JPG, PNG, WebP).'); return; }
    let done = 0;
    for (const f of imgs) {
      try {
        const { img, url } = await loadImageFile(f);
        const fe = extractFeatures(img);
        const th = thumbOf(img);
        URL.revokeObjectURL(url);
        C.save(d => { d.learners[kind].push({ f: fe.vec, thumb: th, src: 'upload', at: Date.now() }); if (d.learners[kind].length > 60) d.learners[kind].shift(); });
      } catch (e) { C.toast(e.message); }
      done++; prog.firstChild.style.width = (done / imgs.length * 100) + '%';
      await new Promise(r => setTimeout(r, 0));
    }
    C.toast(`AI đã học thêm ${done} ảnh.`);
    renderAll();
  };
  const onTest = async (files) => {
    const f = files[0]; if (!f) return;
    const { img, url } = await loadImageFile(f);
    const L = new Learner(samples());
    const fe = extractFeatures(img);
    const res = L.score(fe.vec);
    testOut.hidden = false;
    testOut.replaceChildren(el('div', { class: 'row' }, el('img', { src: url, alt: '', style: { width: '96px', borderRadius: '3px' } }),
      el('div', { style: { flex: 1, minWidth: 0 } }, el('b', { text: res ? `Gu AI: ${res.score}/100` : 'Chưa đủ dữ liệu để chấm' }),
        el('div', { class: 'txt', text: res ? (res.advice.join('\n') || 'Rất giống bộ ảnh bạn thích.') : 'Thêm ít nhất 3 ảnh mẫu trước.' }))));
  };
  body.append(el('div', { class: 'lab-grid' },
    el('section', { class: 'card' },
      el('h3', { text: isL ? 'Dạy AI ảnh phong cảnh bạn thích' : 'Dạy AI ảnh đẹp bạn thích' }),
      el('p', { class: 'note', style: { margin: 0 }, text: isL ? 'Đưa vào những ảnh phong cảnh bạn muốn chụp được: vị trí đường chân trời, màu trời, độ tương phản, độ nét sâu. AI dùng bộ này để chấm các màn phong cảnh.' : 'Đưa vào ảnh chân dung bạn thấy đẹp. AI học độ sáng, màu, mức tách nền và vị trí chủ thể, rồi chấm điểm Gu AI cho các màn chân dung.' }),
      fileDrop({ accept: 'image/*', multiple: true, label: 'Thêm ảnh mẫu', onFiles, id: 'learn-' + kind }), prog, thumbs,
      el('div', { class: 'row' }, el('span', { class: 'note', text: 'Ảnh được phân tích ngay trên máy, không gửi đi đâu. Chỉ lưu ảnh thu nhỏ và số liệu đặc trưng.' }),
        el('button', { class: 'btn small', onclick: () => { C.save(d => { d.learners[kind] = []; }); renderAll(); }, text: 'Xóa bộ học' }))),
    el('section', { class: 'card' },
      el('h3', { text: 'Gu đã học' }), profile,
      el('div', { class: 'grp' }, el('span', { class: 'lbl', text: 'Thử chấm một ảnh bất kỳ' }), fileDrop({ accept: 'image/*', label: 'Ảnh cần chấm', onFiles: onTest, id: 'test-' + kind }), testOut),
      el('p', { class: 'note', style: { margin: 0 }, text: 'Cách hoạt động: mỗi ảnh được rút thành 18 đặc trưng. AI học trung bình và độ phân tán của từng đặc trưng, đặc trưng nào bạn giữ đều tay thì được coi là quan trọng, cộng thêm so khớp với 3 ảnh gần nhất. Khi chụp, ảnh càng gần gu đã học thì điểm Gu AI càng cao.' }))));
  renderAll();
}
function suggest(st, isL) {
  const v = (k) => st.mu[FEATURES.findIndex(f => f.key === k)];
  const out = [];
  if (v('bright') > 0.55) out.push('Bạn thích ảnh sáng, trong (high-key): bù sáng +⅓ đến +1 EV.');
  else if (v('bright') < 0.33) out.push('Bạn thích ảnh tối, trầm (low-key): bù sáng −⅔ EV, chọn nền tối.');
  if (v('warmth') > 0.06) out.push('Gu màu ấm: WB Bóng râm/Trời mây hoặc 6000–7000K.');
  else if (v('warmth') < -0.02) out.push('Gu màu lạnh, trong: WB Nắng hoặc 4500–5200K, phong cách Mát.');
  if (v('sat') > 0.42) out.push('Màu đậm: Picture Style Landscape hoặc phong cách Rực rỡ.');
  else if (v('sat') < 0.22) out.push('Màu nhạt, nhẹ: Picture Style Neutral/Portrait.');
  if (!isL && v('bokeh') > 0.8) out.push('Hậu cảnh rất mờ: mở khẩu f/1.8–f/2.8, tiêu cự 50mm trở lên.');
  if (!isL && v('bokeh') < 0.3) out.push('Ảnh nét đều: khép f/5.6–f/8, giữ nhiều bối cảnh.');
  if (isL && v('horizonY') < 0.45) out.push('Đường chân trời thường ở 1/3 trên: nhường chỗ cho tiền cảnh.');
  if (isL && v('horizonY') > 0.55) out.push('Đường chân trời thường ở 1/3 dưới: ưu tiên bầu trời.');
  if (v('contrast') > 0.24) out.push('Tương phản mạnh: tìm ánh sáng xiên, Rich Contrast.');
  if (!out.length) out.push('Gu khá cân bằng: phơi sáng chuẩn, màu tự nhiên.');
  return out;
}

// ------------------------------------------------------------------ avatar
function avatarTab() {
  const body = $('lab-body');
  let params = JSON.parse(JSON.stringify(PRESET_MODELS[1]));
  params.name = 'Mẫu mới';
  const status = el('div', { class: 'note', text: 'Chưa có ảnh. Bản xem trước đang dùng mẫu Minh.' });
  const frame = el('div', { class: 'frame-wrap', hidden: true });
  const prevHost = el('div');
  const editor = el('div', { class: 'kv' });
  const renderEditor = () => {
    const set = (fn) => (e) => { fn(e.target.value); preview.setParams(params); };
    const sel = (id, opts, v, fn) => { const s = el('select', { class: 'sel', id, onchange: set(fn) }); for (const [k, t] of opts) s.append(el('option', { value: k, selected: k === v ? true : null, text: t })); return s; };
    editor.replaceChildren(
      el('label', { for: 'av-name', text: 'Tên mẫu' }), el('input', { type: 'text', id: 'av-name', value: params.name, maxlength: 24, oninput: (e) => { params.name = e.target.value; } }),
      el('label', { for: 'av-g', text: 'Dáng cơ thể' }), sel('av-g', [['f', 'Nữ'], ['m', 'Nam']], params.gender, v => { params.gender = v; }),
      el('label', { for: 'av-h', text: `Chiều cao` }), el('input', { type: 'range', id: 'av-h', min: 1.45, max: 1.95, step: 0.01, value: params.height, onchange: set(v => { params.height = +v; }) }),
      el('label', { for: 'av-b', text: 'Vóc dáng' }), el('input', { type: 'range', id: 'av-b', min: 0.82, max: 1.25, step: 0.01, value: params.build, onchange: set(v => { params.build = +v; }) }),
      el('label', { for: 'av-skin', text: 'Màu da' }), el('input', { type: 'color', id: 'av-skin', value: params.skin, onchange: set(v => { params.skin = v; }) }),
      el('label', { for: 'av-hs', text: 'Kiểu tóc' }), el('span', { class: 'row' }, sel('av-hs', [['long', 'Dài'], ['bob', 'Ngang vai'], ['short', 'Ngắn'], ['ponytail', 'Buộc đuôi ngựa'], ['bun', 'Búi'], ['buzz', 'Cắt sát'], ['bald', 'Không tóc']], params.hair.style, v => { params.hair.style = v; }), el('input', { type: 'color', id: 'av-hc', 'aria-label': 'Màu tóc', value: params.hair.color, onchange: set(v => { params.hair.color = v; }) })),
      el('label', { for: 'av-top', text: 'Áo' }), el('span', { class: 'row' }, sel('av-top', ['tshirt', 'shirt', 'jacket', 'dress', 'aodai', 'tank'].map(t => [t, topName(t)]), params.top.type, v => { params.top.type = v; }), el('input', { type: 'color', id: 'av-tc', 'aria-label': 'Màu áo', value: params.top.color, onchange: set(v => { params.top.color = v; }) })),
      el('label', { for: 'av-bot', text: 'Quần / váy' }), el('span', { class: 'row' }, sel('av-bot', [['pants', 'Quần dài'], ['shorts', 'Quần short'], ['skirt', 'Chân váy']], params.bottom.type, v => { params.bottom.type = v; }), el('input', { type: 'color', id: 'av-bc', 'aria-label': 'Màu quần', value: params.bottom.color, onchange: set(v => { params.bottom.color = v; }) })),
      el('label', { for: 'av-shoe', text: 'Giày' }), el('input', { type: 'color', id: 'av-shoe', value: params.shoes, onchange: set(v => { params.shoes = v; }) }),
    );
  };
  const onFiles = async (files) => {
    const f = files.find(x => x.type.startsWith('image/')); if (!f) { C.toast('Hãy chọn một ảnh chụp người (thấy rõ mặt, tốt nhất là toàn thân).'); return; }
    status.textContent = 'Đang phân tích…';
    try {
      const { img, url } = await loadImageFile(f);
      const res = await analyzeAvatar(img, (t) => { status.textContent = t; C.aiStatus('AI trên máy: ' + t, false); });
      URL.revokeObjectURL(url);
      C.aiStatus('AI trên máy: MoveNet sẵn sàng', true);
      params = { ...res.params, name: params.name === 'Mẫu mới' ? 'Mẫu từ ảnh' : params.name };
      drawAnalysis(frame, res);
      frame.hidden = false;
      status.textContent = `Phân tích bằng ${res.method}. ${res.kps ? res.kps.filter(k => k.score > 0.3).length + '/17 khớp cơ thể tìm thấy. ' : ''}Chỉnh lại các thông số bên dưới nếu cần.`;
      if (res.kps) {
        const { kp3, away } = liftTo3D(res.kps, res.W, res.H);
        const p = retarget(kp3); p.yawOffset = away ? 180 : 0; p.id = 'photo';
        preview.setPose(p);
      }
      renderEditor(); preview.setParams(params);
    } catch (e) { status.textContent = 'Không phân tích được: ' + e.message; }
  };
  body.append(el('div', { class: 'lab-grid' },
    el('section', { class: 'card' },
      el('h3', { text: 'Ảnh người mẫu' }),
      el('p', { class: 'note', style: { margin: 0 }, text: 'MoveNet tìm 17 khớp cơ thể; từ đó AI lấy mẫu màu da, tóc, áo, quần, giày, đoán kiểu tóc, loại áo và tỉ lệ vai–hông, rồi dựng mẫu 3D tham số. Mọi thứ chạy trong trình duyệt.' }),
      fileDrop({ accept: 'image/*', label: 'Ảnh một người, thấy rõ mặt', onFiles, id: 'avatar-file' }), status, frame,
      el('h3', { text: 'Thông số mẫu 3D' }), editor),
    el('section', { class: 'card' },
      el('h3', { text: 'Xem trước 3D' }), prevHost,
      el('p', { class: 'note', style: { margin: 0 }, text: 'Kéo để xoay. Tư thế xem trước lấy theo dáng trong ảnh.' }),
      el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px' } },
        el('button', { class: 'btn primary', onclick: () => {
          const item = { ...JSON.parse(JSON.stringify(params)), id: 'c-' + uid(), name: (params.name || 'Mẫu').slice(0, 24) };
          C.save(d => { d.characters.push(item); if (d.characters.length > 20) d.characters.shift(); });
          C.toast(`Đã lưu mẫu "${item.name}". Chọn mẫu trong nút "Mẫu & tạo dáng" khi chụp.`);
        }, text: 'Lưu vào thư viện mẫu' })))));
  renderEditor();
  preview.attach(prevHost, params);
}
function drawAnalysis(frame, res) {
  const c = document.createElement('canvas'); c.width = res.W; c.height = res.H;
  const g = c.getContext('2d'); g.drawImage(res.canvas, 0, 0);
  g.lineWidth = Math.max(2, res.W / 250);
  if (res.kps) drawSkeleton(g, res.kps, res.W, res.H);
  g.font = `${Math.max(11, res.W / 45)}px "Be Vietnam Pro", sans-serif`;
  for (const b of res.boxes) {
    g.strokeStyle = '#f2b23e'; g.setLineDash([5, 4]); g.strokeRect(b.x, b.y, b.w, b.h); g.setLineDash([]);
    if (b.color) { g.fillStyle = `rgb(${b.color.join(',')})`; g.fillRect(b.x, b.y - 18, 16, 16); g.strokeStyle = '#fff'; g.strokeRect(b.x, b.y - 18, 16, 16); }
    g.fillStyle = '#fff'; g.fillText(b.label, b.x + 20, b.y - 5);
  }
  frame.replaceChildren(c);
}
function drawSkeleton(g, kps, W, H) {
  g.strokeStyle = '#86d4e4';
  for (const [a, b] of SKELETON) { if (kps[a].score < 0.25 || kps[b].score < 0.25) continue; g.beginPath(); g.moveTo(kps[a].x * W, kps[a].y * H); g.lineTo(kps[b].x * W, kps[b].y * H); g.stroke(); }
  for (const p of kps) { if (p.score < 0.25) continue; g.fillStyle = p.score > 0.5 ? '#5ec98e' : '#eaa43b'; g.beginPath(); g.arc(p.x * W, p.y * H, Math.max(3, W / 160), 0, Math.PI * 2); g.fill(); }
}

// ------------------------------------------------------------------ pose from clip
function poseTab() {
  const body = $('lab-body');
  const status = el('div', { class: 'note', text: 'Chưa có clip. MoveNet sẽ được nạp khi bạn đưa clip hoặc ảnh vào (khoảng 6 MB, chỉ một lần mỗi phiên).' });
  const frameWrap = el('div', { class: 'frame-wrap', hidden: true });
  const strip = el('div', { class: 'thumbs', style: { gridTemplateColumns: 'repeat(auto-fill,minmax(80px,1fr))' } });
  const prevHost = el('div');
  const video = el('video', { muted: true, playsinline: true, preload: 'auto', hidden: true });
  video.muted = true;
  const scrub = el('input', { type: 'range', id: 'pose-scrub', min: 0, max: 1, step: 0.001, value: 0, hidden: true });
  const nameIn = el('input', { type: 'text', id: 'pose-name', value: 'Tư thế từ clip', maxlength: 32 });
  const notes = el('textarea', { id: 'pose-notes', rows: 3, style: { background: 'var(--raise)', border: '1px solid var(--line)', borderRadius: '4px', padding: '6px 8px', color: 'inherit', font: 'inherit', resize: 'vertical' }, placeholder: 'Ghi chú hướng dẫn tạo dáng, mỗi dòng một ý' });
  let frames = [], cur = null;
  const showFrame = (fr) => {
    cur = fr;
    const c = document.createElement('canvas'); c.width = fr.canvas.width; c.height = fr.canvas.height;
    const g = c.getContext('2d'); g.drawImage(fr.canvas, 0, 0); g.lineWidth = Math.max(2, c.width / 220);
    drawSkeleton(g, fr.kps, c.width, c.height);
    frameWrap.replaceChildren(c); frameWrap.hidden = false;
    const { kp3, away, quality } = liftTo3D(fr.kps, fr.canvas.width, fr.canvas.height);
    const p = retarget(kp3); p.yawOffset = away ? 180 : 0; p.id = 'clip';
    fr.pose = p;
    preview.setPose(p);
    status.textContent = `Khung ${fr.label}: tìm thấy ${fr.kps.filter(k => k.score > 0.3).length}/17 khớp${away ? ', người quay lưng' : ''}. Độ tin cậy ${Math.round(quality * 100)}%.`;
    [...strip.children].forEach((n, i) => n.style.outline = frames[i] === fr ? '2px solid var(--amber)' : 'none');
  };
  const analyseCanvas = async (canvas, label) => {
    await loadPoseModel((t) => { status.textContent = t; C.aiStatus('AI trên máy: ' + t, false); });
    C.aiStatus('AI trên máy: MoveNet sẵn sàng', true);
    const kps = await detectPose(canvas);
    return { canvas, kps, label };
  };
  const seek = (t) => new Promise((res) => { const h = () => { video.removeEventListener('seeked', h); res(); }; video.addEventListener('seeked', h); video.currentTime = t; });
  const onFiles = async (files) => {
    const f = files[0]; if (!f) return;
    frames = []; strip.replaceChildren();
    try {
      if (f.type.startsWith('image/')) {
        const { img, url } = await loadImageFile(f);
        const c = drawToCanvas(img, 640, 640); URL.revokeObjectURL(url);
        const fr = await analyseCanvas(c, 'ảnh'); frames = [fr]; addThumb(fr); showFrame(fr); scrub.hidden = true; return;
      }
      if (!f.type.startsWith('video/')) { C.toast('Hãy chọn clip (MP4, WebM, MOV) hoặc ảnh.'); return; }
      status.textContent = 'Đang mở clip…';
      video.src = URL.createObjectURL(f);
      await new Promise((res, rej) => { video.onloadeddata = res; video.onerror = () => rej(new Error('Trình xem này không mở được clip. Hãy chụp màn hình khung hình có tư thế đẹp và tải ảnh đó lên.')); });
      const dur = video.duration || 1;
      const N = clamp(Math.round(dur * 2), 6, 12);
      for (let i = 0; i < N; i++) {
        const t = dur * (i + 0.5) / N; await seek(t);
        const c = drawToCanvas(video, 640, 640);
        const fr = await analyseCanvas(c, `${t.toFixed(1)}s`); fr.t = t; frames.push(fr); addThumb(fr);
        status.textContent = `Đã phân tích ${i + 1}/${N} khung…`;
      }
      // pick the frame with the most confident skeleton
      const best = frames.reduce((a, b) => (score(b) > score(a) ? b : a));
      showFrame(best);
      scrub.hidden = false; scrub.max = dur; scrub.step = 0.01; scrub.value = best.t;
    } catch (e) { status.textContent = e.message || String(e); }
  };
  const score = (fr) => fr.kps.reduce((a, k) => a + k.score, 0);
  const addThumb = (fr) => { const b = el('button', { class: 't', style: { padding: 0, border: 0 }, onclick: () => showFrame(fr) }, el('img', { src: fr.canvas.toDataURL('image/jpeg', 0.6), alt: fr.label })); strip.append(b); };
  scrub.addEventListener('change', async () => {
    const t = +scrub.value; await seek(t);
    const c = drawToCanvas(video, 640, 640);
    const fr = await analyseCanvas(c, `${t.toFixed(2)}s`); fr.t = t; frames.push(fr); addThumb(fr); showFrame(fr);
  });
  body.append(el('div', { class: 'lab-grid' },
    el('section', { class: 'card' },
      el('h3', { text: 'Clip hoặc ảnh tư thế' }),
      el('p', { class: 'note', style: { margin: 0 }, text: 'MoveNet Lightning (Google, chạy bằng TensorFlow.js trên máy) tìm 17 khớp ở mỗi khung. Phần nâng tư thế 2D lên 3D dùng chiều dài xương chuẩn để suy ra độ sâu, rồi gán vào bộ xương của mẫu.' }),
      fileDrop({ accept: 'video/*,image/*', label: 'Clip tạo dáng hoặc ảnh', onFiles, id: 'pose-file' }), status, frameWrap,
      el('label', { class: 'lbl', for: 'pose-scrub', text: 'Chọn khung khác trong clip' }), scrub, strip, video),
    el('section', { class: 'card' },
      el('h3', { text: 'Tư thế 3D' }), prevHost,
      el('div', { class: 'kv' }, el('label', { for: 'pose-name', text: 'Tên tư thế' }), nameIn, el('label', { for: 'pose-notes', text: 'Hướng dẫn' }), notes),
      el('button', { class: 'btn primary', onclick: () => {
        if (!cur?.pose) { C.toast('Chưa có tư thế nào được phân tích.'); return; }
        const item = { id: 'p-' + uid(), name: (nameIn.value || 'Tư thế').slice(0, 32), joints: cur.pose.joints, hipsDrop: cur.pose.hipsDrop, yawOffset: cur.pose.yawOffset, guide: notes.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 6), best: 'Rút từ clip', thumb: thumbOf(cur.canvas, 96) };
        C.save(d => { d.poses.push(item); if (d.poses.length > 40) d.poses.shift(); });
        C.toast(`Đã lưu tư thế "${item.name}". Mở "Mẫu & tạo dáng" khi chụp để dùng.`);
      }, text: 'Lưu tư thế vào thư viện' }))));
  preview.attach(prevHost, PRESET_MODELS[4], null);
  if (poseModelLoaded()) status.textContent = 'MoveNet đã sẵn sàng. Đưa clip hoặc ảnh vào.';
}

// ------------------------------------------------------------------ library
function libraryTab() {
  const body = $('lab-body');
  const d = C.getSave();
  const prevHost = el('div');
  const chars = el('div', { class: 'list' });
  const poses = el('div', { class: 'list' });
  const render = () => {
    const S = C.getSave();
    chars.replaceChildren(...(S.characters.length ? S.characters.map((c, i) => el('div', { class: 'item' },
      el('span', { class: 'sw' }, ...[c.skin, c.hair.color, c.top.color, c.bottom.color].map(x => el('i', { style: { background: x } }))),
      el('span', { class: 'grow' }, el('b', { text: c.name }), el('small', { text: `${c.height.toFixed(2)} m · ${topName(c.top.type)}` })),
      el('button', { class: 'btn small', onclick: () => preview.setParams(c), text: 'Xem' }),
      el('button', { class: 'btn small', onclick: () => { C.save(x => x.characters.splice(i, 1)); render(); }, text: 'Xóa' }))) : [el('p', { class: 'muted', text: 'Chưa có mẫu nào tạo từ ảnh.' })]));
    poses.replaceChildren(...(S.poses.length ? S.poses.map((p, i) => el('div', { class: 'item' },
      p.thumb ? el('img', { src: p.thumb, alt: '', style: { width: '40px', height: '40px', objectFit: 'cover', borderRadius: '3px' } }) : null,
      el('span', { class: 'grow' }, el('b', { text: p.name }), el('small', { text: p.guide?.[0] || 'Rút từ clip' })),
      el('button', { class: 'btn small', onclick: () => preview.setPose(p), text: 'Xem' }),
      el('button', { class: 'btn small', onclick: () => { C.save(x => x.poses.splice(i, 1)); render(); }, text: 'Xóa' }))) : [el('p', { class: 'muted', text: 'Chưa có tư thế nào rút từ clip.' })]));
  };
  body.append(el('div', { class: 'lab-grid' },
    el('section', { class: 'card' }, el('h3', { text: 'Mẫu đã tạo' }), chars, el('h3', { text: 'Tư thế đã lưu' }), poses,
      el('p', { class: 'note', style: { margin: 0 }, text: `Bộ học ảnh đẹp: ${d.learners.aesthetic.length} ảnh · Bộ học phong cảnh: ${d.learners.landscape.length} ảnh. Dữ liệu lưu riêng cho bạn.` })),
    el('section', { class: 'card' }, el('h3', { text: 'Xem trước' }), prevHost)));
  render();
  preview.attach(prevHost, d.characters[0] || PRESET_MODELS[0]);
}

// ------------------------------------------------------------------ handbook
function tipsTab() {
  const body = $('lab-body');
  const intro = el('p', { class: 'muted', style: { margin: 0, maxWidth: '70ch' }, text: `${TIPS.length} mẹo do nhiếp ảnh gia, Canon, Apple và các trang dạy nhiếp ảnh chia sẻ. Mỗi mẹo có link nguồn. Mẹo đánh dấu "chưa mô phỏng" là kiến thức nên biết nhưng game chưa tái hiện. Sau mỗi tấm chụp, game tự chọn mẹo hợp với lỗi vừa mắc.` });
  const grid = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: '14px' } });
  for (const [g, name] of TIP_GROUPS) {
    const list = TIPS.filter(t => t.g === g);
    grid.append(el('section', { class: 'card' }, el('h3', { text: name }),
      el('div', { class: 'tip-list' }, ...list.map(t => el('div', { class: 'tip' }, el('p', { text: t.t }),
        el('div', { class: 'meta' }, t.sim === false ? 'Chưa mô phỏng · ' : '', el('a', { href: t.src, target: '_blank', rel: 'noopener', text: new URL(t.src).hostname.replace('www.', '') })))))));
  }
  body.append(intro, grid);
}
