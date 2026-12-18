import * as THREE from 'three';
import { clamp, lerp, el, fmtShutter, fmtN, kelvinLinear, wbGains, estimateKelvin, nearestIndex, drawToCanvas } from './util.js';
import { DEVICES, STYLES, WB_PRESETS, EV_COMP, AP_STOPS, MODE_NAMES, defaultSettings, optics, verticalFov, resolveExposure, shakeRate } from './devices.js';
import { PhotoPipeline } from './render.js';
import { buildScene, SCENES, STUDIO_LIGHTS, applyEnvironment, applySky, registerMapScene, hasMapScene } from './scenes.js';
import { MAX_PHOTOS, readCollection, panorama, shrink, decodeAll, listCollections, saveCollection, deleteCollection } from './photoscene.js';
import { analyseTarget, refObjectives, refHints, recipeSettings, toFrame, cropLike, likeness, guessMap, describeMap, reframe, describeEst, fitPerson, EYE_H } from './recreate.js';
import { auditFor, loadTruth, hashBlob } from './audit.js';
import { Character, PRESET_MODELS } from './character.js';
import { PRESET_POSES, POSE_SHORT_GUIDE } from './poses.js';
import { PHOTO_POSES } from './photolib.js';
import { LEVELS, FREE_LEVELS, HINT_COST, STAR_AT, SPOT_HINT } from './levels.js';
import { computeSpots, buildMarkers, drawSpotMap, HEIGHT_NAMES } from './spots.js';
import { BATCH, posePool, settingsFor, choose, pick, walkAngle, pickBest, drawSet, loadLibrary, libraryFor, savedFor, saveShots, metaOf, dbAll, dbDelete } from './aishots.js';
import { create800D, AF_POINTS } from './body800d.js';
import { REAL_MODELS, createRealCharacter, preloadReal, PROXY_LAYER, setLidRenderer } from './realmodel.js';
import { coachTips } from './tips.js';
import { OUTFITS, HATS, dressModel, setProps, setHat, faceDecal, clearFace } from './outfits.js';
import { ANIME_MODELS, createVRMCharacter, preloadVRM, parseVRM, vrmMetaText, saveImportedVRM, listImportedVRM } from './vrmmodel.js';
import { imageStats, judge } from './scoring.js';
import { extractFeatures, Learner, thumbOf, loadPoseModel, poseModelLoaded, detectPose, KP, SKELETON } from './ai.js';
import { initStore, getSave, save, onSaveChange } from './store.js';
import { shutterSound, focusBeep } from './audio.js';
import { initLab, openLab } from './lab.js';
import { readScene, sceneSpec } from './vision.js';

const $ = (id) => document.getElementById(id);
initStore();

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setLidRenderer(renderer);
renderer.setClearColor(0x000000, 1);
const canvas = renderer.domElement;
const pipe = new PhotoPipeline(renderer);
const cam = new THREE.PerspectiveCamera(40, 1.5, 0.05, 4000);
cam.rotation.order = 'YXZ';
const raycaster = new THREE.Raycaster();
raycaster.layers.enable(PROXY_LAYER); // realistic models are hit through their invisible proxy body

// ------------------------------------------------------------------ state
const G = {
  screen: 'menu', level: null, scene: null, sceneId: null, model: null,
  dev: getSave().device || 'canon',
  settings: { canon: { ...defaultSettings('canon'), ...(getSave().settings.canon || {}) }, iphone: { ...defaultSettings('iphone'), ...(getSave().settings.iphone || {}) } },
  player: { pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, height: 0, tripod: false },
  view: { grid: true, level: true, hist: true },
  af: { point: { x: 0.5, y: 0.5 }, target: 3, lock: null, ok: false, beeped: false, meterPoint: null },
  meter: { ev: 12, k: 5200, hist: new Float32Array(32), frame: 0 },
  modelState: { spot: new THREE.Vector3(), yaw: 0, yawOffset: 0, faceCam: true, visible: true, poseId: 'stand', walking: false, outfit: savedOutfit() },
  attempt: { hints: 0, shots: [] },
  gallery: [], refLevels: [], refPoses: [],
  time: 0, busy: false, moveModel: false,
  ex: null,
};
const HEIGHTS = [{ name: 'Đứng', eye: 1.58 }, { name: 'Quỳ', eye: 1.02 }, { name: 'Sát đất', eye: 0.42 }];
const st = () => G.settings[G.dev];
// Real 800D controls (mode dial, main dial, Av±, Q screen, cross keys, viewfinder vs Live View)
let panelQueued = false;
const body = create800D({
  settings: () => G.settings.canon,
  optics: () => optics(G.settings.canon),
  exposure: () => G.ex || resolveExposure(G.settings.canon, optics(G.settings.canon), G.meter.ev, { tripod: G.player.tripod }),
  msg: (t, ms) => vfMsg(t, ms),
  changed: () => { persistSettings(); queuePanel(); },
  setAFPoint: (p) => { G.af.point = { x: p.x, y: p.y }; focusAt(p.x, p.y, false); },
  toggleLevel: () => { G.view.level = !G.view.level; vfMsg(G.view.level ? 'INFO: thước cân bằng điện tử' : 'INFO: tắt thước cân bằng'); },
  meterEV: () => G.meter.ev,
  gallery: () => showGallery(),
  panelRefresh: () => queuePanel(),
});
function queuePanel() { if (panelQueued) return; panelQueued = true; requestAnimationFrame(() => { panelQueued = false; if (G.screen === 'shoot') buildPanel(); }); }
const realBody = () => G.dev === 'canon' && G.settings.canon.real;
const ovf = () => realBody() && !body.state.liveView;

function persistSettings() { save(d => { d.settings = { canon: G.settings.canon, iphone: G.settings.iphone }; d.device = G.dev; }); }

// ------------------------------------------------------------------ helpers
let toastT = 0;
export function toast(msg, ms = 2600) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = el('div', { class: 'toast', role: 'status', text: msg }); document.body.append(t);
  clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms);
}
let vfMsgT = 0;
function vfMsg(msg, ms = 1400) { const m = $('vf-msg'); m.textContent = msg; m.classList.add('show'); clearTimeout(vfMsgT); vfMsgT = setTimeout(() => m.classList.remove('show'), ms); }
function modal(title, content, { wide = true, onClose } = {}) {
  const bg = el('div', { class: 'modal-bg' });
  const close = () => { bg.remove(); onClose?.(); };
  const box = el('div', { class: 'modal', role: 'dialog', 'aria-label': title, style: { maxWidth: wide ? '1100px' : '620px' } },
    el('header', {}, el('h2', { style: { fontSize: '18px' }, text: title }), el('button', { class: 'btn small', onclick: close, text: 'Đóng' })),
    el('div', { class: 'content' }, content));
  bg.append(box);
  bg.addEventListener('pointerdown', (e) => { if (e.target === bg) close(); });
  document.body.append(bg);
  return { close, box };
}
// an outfit saved before the old wardrobe was removed falls back to the model's own clothes
function savedOutfit() { const o = getSave().outfit; return o && OUTFITS.some(x => x.id === o.id) && (!o.hat || HATS[o.hat]) ? o : { id: 'goc', colors: null, hat: 'none' }; }
const allPoses = () => [...PRESET_POSES, ...PHOTO_POSES, ...getSave().poses.map(p => ({ ...p, custom: true })), ...G.refPoses];
const allModels = () => [...ANIME_MODELS, ...(G.importedVRM || []), ...REAL_MODELS, ...PRESET_MODELS, ...getSave().characters.map(c => ({ ...c, custom: true }))];

// ------------------------------------------------------------------ scene management
function setScene(id) {
  if (G.sceneId === id && G.scene) return;
  if (G.scene) { G.scene.scene.remove(G.model?.root); G.scene.dispose(); }
  G.scene = buildScene(id); G.sceneId = id;
  G.scene.calib = 1;
  applyEnvironment(renderer, G.scene);
  enhanceScene(G.scene);
  skyScene(G.scene);
  if (G.model) G.scene.scene.add(G.model.root);
}
let modelReq = 0;
function setModel(params) {
  const req = ++modelReq;
  if (params.real || params.anime) {
    // show a stand-in until the avatar file has loaded, then swap it in place
    if (!G.model) swapModel(new Character(PRESET_MODELS[0]));
    (params.anime ? createVRMCharacter(params) : createRealCharacter(params)).then(m => { if (req === modelReq) { swapModel(m); refreshModelDrawer(); } else m.dispose(); })
      .catch(e => { if (req === modelReq) toast('Không nạp được mẫu tả thực (' + (e.message || e) + '). Đang dùng mẫu dựng tham số.'); });
    return;
  }
  swapModel(new Character(params));
}
function swapModel(m) {
  if (G.model) { G.model.root.parent?.remove(G.model.root); G.model.dispose(); }
  G.model = m;
  m.root.visible = G.modelState.visible !== false;
  m.walking = !!G.modelState.walking;
  G.scene?.scene.add(m.root);
  dressModel(m, G.modelState.outfit);
  applyPose(G.modelState.poseId, true);
  if (G.scene) modelTick(G.time, 0);
  if (G.level?.ref?.person) setTimeout(() => refFace(), 350);
}
// Outfit, hat and the pose's hand props. A pose may suggest a hat (nón lá, hoa cài tóc) when none is chosen.
function wearHat(p) {
  const want = G.modelState.outfit.hat && G.modelState.outfit.hat !== 'none' ? G.modelState.outfit.hat : (p?.hat || 'none');
  const col = G.modelState.outfit.hatColor || null;
  if (G.model.hatKind !== want || G.model.hatColor !== col || (want !== 'none' && !G.model.hat)) { setHat(G.model, want, col); G.model.hatKind = want; G.model.hatColor = col; }
}
function changeOutfit(patch) {
  const ms = G.modelState; ms.outfit = { ...ms.outfit, ...patch };
  save(d => { d.outfit = ms.outfit; });
  const keep = G.model.root, vis = keep.visible;
  dressModel(G.model, ms.outfit); G.model.hatKind = ms.outfit.hat;
  // procedural models rebuild themselves for a new outfit: re-attach the pose
  if (G.model.root !== keep) { G.model.root.visible = vis; applyPose(ms.poseId, true); }
  else { const p = allPoses().find(x => x.id === ms.poseId); setProps(G.model, p?.props); wearHat(p); }
  refreshModelDrawer();
}
function applyPose(id, instant = false) {
  const p = allPoses().find(x => x.id === id) || PRESET_POSES[0];
  G.modelState.poseId = p.id;
  G.model.setPose(p, instant);
  setProps(G.model, p.props); wearHat(p);
  G.modelState.yawOffset = ((p.yawOffset || 0) + (G.level?.ref ? G.level.yawExtra || 0 : 0)) * Math.PI / 180;
  G.model.lookAtCam = p.lookCamera !== false && !G.level?.ref;
  G.model.gaze = p.gaze || 'camera';
  G.model.eyesMode = G.modelState.eyes || 'auto';
  G.modelState.seated = !!p.seat;
  G.model.seatH = p.seat && G.scene?.seat ? G.scene.seat.h : null;
  G.model.groundAt = G.scene?.groundAt || null; // what cloth lying on the ground rests on
  G.model.solidAt = G.scene?.solidAt || null; // and what it cannot pass into
  if (p.seat) {
    const seat = G.scene?.seat;
    if (seat) {
      if (seat.stool) seat.stool.visible = true;
      G.modelState.spot.copy(seat.pos); G.modelState.seatYaw = seat.yaw;
      G.model.targetDrop = G.model.rest.hipY - (seat.h + 0.085 * G.model.s);
    } else toast('Bối cảnh này không có ghế. Thử dáng "Ngồi bệt ôm gối".');
  } else if (G.scene?.seat?.stool) G.scene.seat.stool.visible = false;
  refreshModelDrawer();
}

// swap in the photographed sky when it has loaded, then re-measure the scene's brightness
async function skyScene(S) {
  if (!S.hdri) return;
  try { if (await applySky(renderer, S) && G.scene === S) calibrate(false); }
  catch (e) { console.warn('sky', e); }
}
// swap in the realistic vegetation when it has been generated (a few seconds on first use)
async function enhanceScene(S) {
  if (!S.enhance) return;
  try {
    vfMsg('Đang trồng cây thật…', 2500);
    const r = await S.enhance({ renderer });
    if (G.scene !== S) return;
    // the simple plants stay as invisible stand-ins for focus and line-of-sight rays (cheap to test);
    // the detailed vegetation is only drawn
    for (const o of r.proxy) o.traverse(c => c.layers.set(PROXY_LAYER));
    for (const o of r.add) S.scene.add(o);
    S.registerUpdates?.();
    spotObjs = null;
  } catch (e) { console.warn('vegetation', e); toast('Không tải được cây thật, đang dùng cây đơn giản.'); }
}
const calCam = new THREE.PerspectiveCamera(40, 1.5, 0.05, 4000);
function calibrate(movePlayer = true) {
  const S = G.scene;
  if (movePlayer) { placePlayer(S.spawn); updateCamera(); }
  // the reference view is always the spawn point, so re-calibrating mid-level does not depend on where you stand
  calCam.rotation.order = 'YXZ';
  calCam.position.set(S.spawn.pos.x, S.groundAt(S.spawn.pos.x, S.spawn.pos.z) + HEIGHTS[0].eye, S.spawn.pos.z);
  calCam.rotation.set(S.spawn.pitch, S.spawn.yaw, 0); calCam.updateMatrixWorld();
  S.update(G.time, cam);
  modelTick(G.time, 0);
  const o = optics(st());
  calCam.fov = verticalFov(o); calCam.aspect = o.aspect; calCam.updateProjectionMatrix();
  const P = baseP(st(), o, { evCam: S.sceneEV, N: o.nMin, t: 1 / 125, iso: 100 }, 5200);
  P.exposure = 1;
  pipe.renderLive(S.scene, calCam, P, 480, Math.round(480 / o.aspect));
  const m = pipe.readMeter();
  let s = 0, n = 0;
  for (let i = 0; i < m.w * m.h; i++) { const l = 0.2126 * m.data[i * 4] + 0.7152 * m.data[i * 4 + 1] + 0.0722 * m.data[i * 4 + 2]; s += Math.log2(Math.max(l, 1e-5)); n++; }
  S.calib = 0.18 / Math.pow(2, s / n);
  G.meter.ev = S.sceneEV; G.meter.k = S.kelvin;
}

// turn the photographer toward the model's chest so every portrait level opens on the subject
function aimAtModel() {
  const p = G.player, m = G.modelState.spot;
  const eye = G.scene.groundAt(p.pos.x, p.pos.z) + HEIGHTS[p.height].eye;
  const dx = m.x - p.pos.x, dz = m.z - p.pos.z;
  p.yaw = Math.atan2(-dx, -dz);
  p.pitch = Math.atan2(m.y + 1.2 - eye, Math.hypot(dx, dz));
  updateCamera();
}
function placePlayer(sp) {
  G.player.pos.copy(sp.pos); G.player.yaw = sp.yaw; G.player.pitch = sp.pitch; G.player.roll = 0; G.player.tripod = false;
  if (sp.height != null) G.player.height = sp.height;
}
function updateCamera() {
  const p = G.player, S = G.scene;
  const gy = S.groundAt(p.pos.x, p.pos.z);
  cam.position.set(p.pos.x, gy + HEIGHTS[p.height].eye, p.pos.z);
  cam.rotation.set(p.pitch, p.yaw, p.roll);
  cam.updateMatrixWorld();
}

// ------------------------------------------------------------------ levels
function levelById(id) { return LEVELS.find(l => l.id === id) || FREE_LEVELS.find(l => l.id === id) || G.refLevels.find(l => l.id === id); }
function isUnlocked(l) {
  if (l.free || l.ref) return true;
  const list = LEVELS.filter(x => x.cat === l.cat);
  const i = list.indexOf(l);
  return i === 0 || (getSave().progress[list[i - 1].id]?.stars || 0) >= 1;
}
function startLevel(id) {
  const L = levelById(id); if (!L) return;
  // a level from the player's own photo is rebuilt from the stored file and the AI's reading of it
  if (L.ref && !hasMapScene(L.scene)) {
    toast('Đang dựng bản đồ 3D từ ảnh gốc…', 2200);
    prepareRefScene(L).then(() => startLevel(id)).catch(e => { console.error(e); toast('Không mở được ảnh này: ' + (e.message || e)); });
    return;
  }
  // the pose check on shots needs MoveNet: warm it up while the player frames
  if (L.ref?.person) loadPoseModel().catch(() => {});
  G.level = L;
  G.attempt = { hints: 0, opened: [], shots: [] };
  clearMarkers();
  setScene(L.scene);
  const mp = (L.model && allModels().find(m => m.id === L.model)) || ANIME_MODELS[0];
  G.modelState.poseId = L.pose || 'stand';
  G.modelState.walking = !!L.walking;
  G.modelState.visible = !!L.model;
  G.modelState.faceCam = !L.ref;
  G.modelState.spot.copy(G.scene.modelSpot.pos);
  // a recreated photo keeps the person turned toward where the photographer stood, whatever the player does
  G.modelState.yaw = L.ref ? Math.atan2(-G.modelState.spot.x, -G.modelState.spot.z) : G.scene.modelSpot.yaw;
  G.modelState.outfit = L.ref?.outfit && L.useOutfit !== false ? { ...L.ref.outfit } : (getSave().outfit || { id: 'goc', colors: null, hat: 'none' });
  if (G.model?.faceDecal) clearFace(G.model);
  setModel(mp);
  G.model.root.visible = G.modelState.visible;
  G.model.walking = G.modelState.walking;
  calibrate();
  if (L.model && !L.ref) aimAtModel();
  G.af = { point: { x: 0.5, y: 0.5 }, target: st().focusDist, lock: null, ok: false, beeped: false, meterPoint: null };
  if (L.model) { const kp = G.model.keypoints(); st().focusDist = cam.position.distanceTo(kp.eyeL); G.af.target = st().focusDist; }
  else { st().focusDist = 12; G.af.target = 12; }
  showScreen('shoot');
  mountCanvas($('vf-stage'));
  $('sh-title').textContent = L.free ? `Chụp tự do · ${G.scene.meta.name}` : L.title;
  $('sh-sub').textContent = `${G.scene.meta.name} · EV ${G.scene.sceneEV} · ${G.scene.kelvin}K`;
  $('sh-model').hidden = !L.model && !L.free;
  updateHintCost(); updateCount();
  buildPanel();
  layoutVF();
  if (st().nd) toast(`Kính lọc ND ${st().nd} stop vẫn đang gắn trên ống kính.`, 4000);
  if (!getSave().seenHelp) { showHelp(); save(d => { d.seenHelp = true; }); }
  else showObjectives();
}

// ------------------------------------------------------------------ screens
function showScreen(name) {
  G.screen = name;
  for (const s of ['menu', 'shoot', 'lab']) $(s).classList.toggle('active', s === name);
  $('brand-sub').textContent = name === 'shoot' ? (G.level?.title || '') : name === 'lab' ? 'Phòng AI · chạy trên máy' : 'Mô phỏng nhiếp ảnh 3D';
  if (name !== 'shoot') closeDrawer();
  if (name === 'menu') { renderMenu(); startHero(); }
}
function mountCanvas(parent) { parent.append(canvas); }

// ------------------------------------------------------------------ menu
function devIcon(id) {
  const svg = id === 'canon'
    ? '<svg viewBox="0 0 54 54" class="ico"><rect x="4" y="15" width="46" height="30" rx="5" fill="#2a2e33" stroke="#555"/><rect x="16" y="10" width="16" height="8" rx="2" fill="#2a2e33" stroke="#555"/><circle cx="27" cy="31" r="11" fill="#111" stroke="#666" stroke-width="2"/><circle cx="27" cy="31" r="6" fill="#1d2a36"/><circle cx="43" cy="21" r="2" fill="#e8604f"/></svg>'
    : '<svg viewBox="0 0 54 54" class="ico"><rect x="13" y="3" width="28" height="48" rx="6" fill="#3a3b3f" stroke="#666"/><rect x="16" y="6" width="14" height="14" rx="4" fill="#222"/><circle cx="20" cy="10" r="3" fill="#111" stroke="#777"/><circle cx="26" cy="13" r="3" fill="#111" stroke="#777"/><circle cx="20" cy="16" r="3" fill="#111" stroke="#777"/></svg>';
  const s = el('span'); s.innerHTML = svg; return s.firstChild;
}
function renderMenu() {
  const dv = $('devices'); dv.replaceChildren();
  for (const id of ['canon', 'iphone']) {
    const d = DEVICES[id];
    dv.append(el('button', { class: 'dev', 'aria-pressed': String(G.dev === id), onclick: () => { G.dev = id; persistSettings(); renderMenu(); } },
      devIcon(id), el('b', { text: d.name }), el('span', { class: 'specs', text: d.specs }),
      el('span', { class: 'muted', style: { fontSize: '12.5px' }, text: id === 'canon' ? '4 ống kính: 18-55, 50mm f/1.8, 10-18, 55-250 · kính lọc ND · 5 chế độ chụp' : 'Ảnh, Chân dung (độ sâu giả lập), Ban đêm, Pro · Smart HDR · Phơi sáng dài' })));
  }
  const prog = getSave().progress;
  const card = (L, i) => {
    const sc = L.sceneInfo || SCENES.find(s => s.id === L.scene);
    const p = prog[L.id];
    const locked = !isUnlocked(L);
    const stars = el('span', { class: 'stars' }); for (let k = 0; k < 3; k++) stars.append(el('span', { class: k < (p?.stars || 0) ? '' : 'off', text: '★' }));
    // the cover is the best built-in AI frame of the level when there is one
    const cover = L.cover || G.lib?.levels[L.id]?.[0]?.file && 'ai-shots/' + G.lib.levels[L.id][0].file;
    return el('button', { class: 'lvl' + (locked ? ' locked' : ''), disabled: locked, onclick: () => startLevel(L.id) },
      el('div', { class: 'thumb' + (cover ? ' photo' : ''), style: { background: cover ? `url("${cover}"), linear-gradient(160deg, ${sc.tone[0]}, ${sc.tone[1]})` : `linear-gradient(160deg, ${sc.tone[0]}, ${sc.tone[1]})` } },
        el('span', { class: 'tag', text: L.ref ? 'Chụp lại' : L.free ? 'Tự do' : L.cat === 'portrait' ? 'Chân dung' : 'Phong cảnh' }),
        el('span', { class: 'num', text: L.free ? '∞' : String(i + 1).padStart(2, '0') })),
      el('div', { class: 'body' },
        el('b', { text: L.free ? sc.name : L.title }),
        el('small', { text: L.ref ? L.ref.lines[L.ref.person ? 1 : 0] : L.free ? sc.sub : L.brief }),
        el('div', { class: 'meta' }, el('span', { class: 'muted', text: L.free || L.ref ? (p ? `Cao nhất ${p.best}` : 'Chưa chụp') : (p ? `Cao nhất ${p.best}/100` : sc.name) }), L.free ? null : stars)));
  };
  $('lv-portrait').replaceChildren(...LEVELS.filter(l => l.cat === 'portrait').map(card));
  $('lv-landscape').replaceChildren(...LEVELS.filter(l => l.cat === 'landscape').map(card));
  $('lv-free').replaceChildren(...FREE_LEVELS.map(card));
  $('lv-ref').replaceChildren(...G.refLevels.map((L, i) => {
    const del = el('button', { class: 'lvl-del', 'aria-label': 'Xóa ảnh mẫu này', title: 'Xóa ảnh mẫu này', text: '×' });
    confirmClick(del, () => deleteTarget(L), 'Xóa?');
    return el('div', { class: 'lvl-wrap' }, card(L, i), del);
  }),
    el('button', { class: 'lvl', onclick: showRefModal },
      el('div', { class: 'thumb new' }, el('span', { class: 'tag', text: 'Ảnh của bạn' }), el('span', { class: 'num', text: '+' })),
      el('div', { class: 'body' }, el('b', { text: 'Thêm ảnh mẫu' }),
        el('small', { text: `Đưa vào 1–${MAX_PHOTOS} ảnh đẹp bạn thích. AI đoán chỗ đứng, dáng, tầm máy, ống kính, ánh sáng rồi dựng lại để bạn chụp ra tấm giống hệt.` }))));
  const tools = [
    ['aesthetic', 'Học ảnh đẹp', `Đưa ảnh chân dung bạn thích vào, AI học gu và chấm thêm điểm. Đã học ${getSave().learners.aesthetic.length} ảnh.`],
    ['landscape', 'Học phong cảnh', `Bộ học riêng cho ảnh phong cảnh. Đã học ${getSave().learners.landscape.length} ảnh.`],
    ['avatar', 'Mẫu 3D từ ảnh', `Phân tích ảnh một người thành mẫu 3D có thể tạo dáng. Đã tạo ${getSave().characters.length} mẫu.`],
    ['pose', 'Tư thế từ clip', `Đưa clip hoặc ảnh vào, MoveNet rút ra tư thế và lưu vào thư viện. Đã lưu ${getSave().poses.length} tư thế.`],
  ];
  $('tools').replaceChildren(...tools.map(([tab, t, d]) => el('button', { class: 'tool', onclick: () => { showScreen('lab'); openLab(tab); } }, el('b', { text: t }), el('small', { text: d }))));
}

// hero: the park at golden hour, slowly drifting
let heroOn = false;
function startHero() {
  heroOn = true;
  if (G.sceneId !== 'park' || !G.model) {
    setScene('park');
    G.modelState.spot.copy(G.scene.modelSpot.pos); G.modelState.poseId = 'stand'; G.modelState.walking = false; G.modelState.visible = true; G.modelState.faceCam = true;
    setModel(ANIME_MODELS[0]); G.model.root.visible = true; G.model.walking = false;
    calibrate();
  }
  mountCanvas($('hero-stage'));
}

// ------------------------------------------------------------------ exposure / pipeline params
function currentWBK(s) { return wbOf(s, G.meter.k); }
function wbOf(s, kMeter) {
  if (s.dev === 'iphone' && s.mode !== 'pro') return kMeter;
  if (s.wb === 'auto') return kMeter;
  if (s.wb === 'kelvin') return s.kelvin;
  return WB_PRESETS.find(w => w.id === s.wb)?.K || 5200;
}
function styleOf(s) { const list = STYLES[s.dev === 'canon' ? 'canon' : 'iphone']; return list.find(x => x.id === s.style) || list[0]; }
function baseP(s, o, ex, K) {
  const dev = DEVICES[s.dev];
  const g = wbGains(K);
  const portrait = s.dev === 'iphone' && s.mode === 'portrait';
  const iso = ex.iso;
  let noise = 0.011 * Math.sqrt(iso / 100) * (o.noise || 1) * (s.dev === 'iphone' ? 0.55 : 1);
  if (s.dev === 'iphone' && s.mode === 'night') noise *= 0.5;
  if (s.dev === 'iphone' && s.liveLong) noise *= 0.6;
  const stopsDown = Math.log2(ex.N / o.nMin) * 2;
  return {
    exposure: (G.scene?.calib || 1) * Math.pow(2, (G.scene?.sceneEV ?? 12) - ex.evCam),
    wb: g, clip: 0.18 * Math.pow(2, dev.clipStops), hdr: dev.hdr,
    style: styleOf(s), vignette: o.vignette * (1 - clamp(stopsDown / 2, 0, 0.8)),
    bloom: G.sceneId === 'night' ? 0.1 : 0.05, noise, chroma: s.dev === 'iphone' ? 0.15 : 0.35,
    focusDist: s.focusDist, dofFocal: portrait ? o.eq : o.f, dofN: portrait ? s.depthN : ex.N, dofSensorW: portrait ? 36 : o.sensorW,
    soft: clamp((o.digital - 1) / 3, 0, 0.8),
  };
}

function meterUpdate() {
  const m = pipe.readMeter(); if (!m) return;
  const s = st();
  const r = meterRead(m, s, s.dev === 'iphone' ? (G.af.meterPoint || G.af.point) : { x: 0.5, y: 0.5 }, faceScreen(), !!G.af.meterPoint, G.meter.hist);
  G.meter.ev = G.meter.frame < 2 ? r.ev : lerp(G.meter.ev, r.ev, 0.35);
  if (r.k) G.meter.k = G.meter.frame < 2 ? r.k : lerp(G.meter.k, r.k, 0.25);
  G.meter.frame++;
}
// EV the meter asks for and the auto white balance, from one coarse frame of scene radiance
function meterRead(m, s, pt, faceP, tapped, hist) {
  const mode = s.dev === 'iphone' ? 'eval' : s.meter;
  let sw = 0, sl = 0, rs = 0, gs = 0, bs = 0, ws = 0;
  const calib = G.scene.calib;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const i = (y * m.w + x) * 4;
    const r = m.data[i] * calib, g = m.data[i + 1] * calib, b = m.data[i + 2] * calib;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const u = (x + 0.5) / m.w, v = 1 - (y + 0.5) / m.h;
    const d = Math.hypot((u - pt.x) * 1.5, v - pt.y);
    let w;
    if (mode === 'spot') w = d < 0.06 ? 1 : 0.0001;
    else if (mode === 'partial') w = d < 0.12 ? 1 : 0.0001;
    else if (mode === 'center') w = 0.25 + Math.exp(-(d * d) / 0.06);
    else {
      w = 0.45 + Math.exp(-(Math.hypot(u - 0.5, v - 0.5) ** 2) / 0.08) + (s.dev === 'iphone' && tapped ? 1.5 * Math.exp(-(d * d) / 0.01) : 0);
      if (faceP && s.face) w += 2.2 * Math.exp(-(((u - faceP.x) * 1.5) ** 2 + (v - faceP.y) ** 2) / 0.006);
    }
    const ll = Math.min(Math.log2(Math.max(l, 1e-5) / 0.18), mode === 'eval' ? 2.2 : 6);
    sw += w; sl += w * ll;
    if (l > 0.01 && l < 4) { rs += r; gs += g; bs += b; ws++; }
    if (hist) hist[Math.floor(clamp(toneApprox(l * G.lastExposureMul), 0, 0.999) * 32)] += 1;
  }
  const k = ws ? clamp(lerp(estimateKelvin(rs / ws, bs / ws), 5200, s.dev === 'iphone' ? 0.38 : 0.45), 2500, 10000) : null;
  return { ev: G.scene.sceneEV + sl / sw, k };
}
function toneApprox(x) { const a = (x * 0.82 * (2.51 * x * 0.82 + 0.03)) / (x * 0.82 * (2.43 * x * 0.82 + 0.59) + 0.14); return Math.pow(clamp(a, 0, 1), 1 / 2.2); }

// ------------------------------------------------------------------ focus
function project(v) {
  const p = v.clone().project(cam);
  const behind = v.clone().applyMatrix4(cam.matrixWorldInverse).z > 0;
  return { x: (p.x + 1) / 2, y: (1 - p.y) / 2, behind, inFrame: !behind && p.x >= -1 && p.x <= 1 && p.y >= -1 && p.y <= 1 };
}
function faceScreen() {
  if (!G.model || !G.model.root.visible) return null;
  const kp = G.model.keypoints();
  const p = project(kp.face);
  if (!p.inFrame) return null;
  const fwd = kp.nose.clone().sub(kp.face).normalize();
  const toCam = cam.position.clone().sub(kp.face).normalize();
  if (fwd.dot(toCam) < 0.1) return null;
  return { ...p, kp };
}
function raycastAt(nx, ny, excludeModel = false) {
  raycaster.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), cam);
  const objs = [...G.scene.raycast];
  if (G.model && G.model.root.visible && !excludeModel) objs.push(G.model.root);
  const hit = raycaster.intersectObjects(objs, true).find(h => h.object.visible !== false && h.object.material?.visible !== false && !h.object.material?.transparent);
  return hit ? hit.distance : 2000;
}
function raycastHit(nx, ny, excludeModel = false) {
  raycaster.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), cam);
  const objs = [...G.scene.raycast];
  if (G.model && G.model.root.visible && !excludeModel) objs.push(G.model.root);
  const hit = raycaster.intersectObjects(objs, true).find(h => h.object.visible !== false && h.object.material?.visible !== false && !h.object.material?.transparent);
  if (!hit) return { d: 2000, ground: false, sky: true };
  let o = hit.object, ground = false, model = false;
  while (o) { if (o.userData.ground || o.userData.terrain) ground = true; if (o.userData.model || o.name === 'model') model = true; o = o.parent; }
  return { d: hit.distance, ground, model, sky: false };
}
function eyeDistance(kp) {
  const dl = cam.position.distanceTo(kp.eyeL), dr = cam.position.distanceTo(kp.eyeR);
  return Math.min(dl, dr);
}
function focusAt(nx, ny, userClick = true) {
  const s = st();
  const dev = DEVICES[s.dev];
  if (s.dev === 'canon') { nx = clamp(nx, 0.14, 0.86); ny = clamp(ny, 0.16, 0.84); }
  G.af.point = { x: nx, y: ny };
  if (s.dev === 'iphone') G.af.meterPoint = { x: nx, y: ny };
  const f = s.face ? faceScreen() : null;
  if (f && Math.hypot((f.x - nx) * 1.5, f.y - ny) < 0.12) { G.af.lock = 'eye'; G.af.target = eyeDistance(f.kp); }
  else { G.af.lock = null; G.af.target = raycastAt(nx, ny); }
  G.af.ok = false; G.af.beeped = false;
  if (s.af === 'mf' && s.dev === 'canon') { vfMsg('Đang ở MF: xoay vòng lấy nét bằng thanh trượt'); return; }
  if (userClick) vfMsg(G.af.lock === 'eye' ? 'Lấy nét theo mắt' : `Lấy nét ${fmtDist(G.af.target)}`, 900);
  void dev;
}
function fmtDist(d) { return d > 900 ? '∞' : d >= 10 ? Math.round(d) + ' m' : d.toFixed(d < 1 ? 2 : 1) + ' m'; }
function focusTick(dt) {
  const s = st(); const o = optics(s);
  const continuous = (s.dev === 'canon' && s.af === 'servo') || s.dev === 'iphone';
  if (continuous && (G.meter.frame % 1 === 0)) {
    const f = s.face ? faceScreen() : null;
    if (f && (G.af.lock === 'eye' || s.dev === 'iphone' && !G.af.meterPoint)) { G.af.lock = 'eye'; G.af.point = { x: f.x, y: f.y }; G.af.target = eyeDistance(f.kp); }
    else if (frameN % 6 === 0) G.af.target = raycastAt(G.af.point.x, G.af.point.y);
  }
  if (s.dev === 'canon' && s.af === 'mf') { G.af.ok = false; return; }
  const target = Math.max(G.af.target, o.minFocus);
  const lowLight = G.meter.ev < 6 ? 0.45 : 1;
  const rate = 9 * DEVICES[s.dev].afSpeed * lowLight;
  const a = Math.log(s.focusDist), b = Math.log(target);
  const na = a + clamp(b - a, -rate * dt, rate * dt);
  s.focusDist = Math.exp(na);
  const ok = Math.abs(na - b) < 0.02;
  if (ok && !G.af.ok) { G.af.ok = true; if (s.dev === 'canon' && !G.af.beeped) { focusBeep(); G.af.beeped = true; } }
  if (!ok && Math.abs(na - b) > 0.08) G.af.ok = false;
}

// ------------------------------------------------------------------ input
const keys = new Set();
let frameN = 0;
window.addEventListener('keydown', (e) => {
  if (G.screen !== 'shoot' || e.target.closest('input,select,textarea') || document.querySelector('.modal-bg')) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); capture(); return; }
  if (realBody() && body.onKey(e, true)) return;
  keys.add(k);
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (k === 't') toggleTripod();
  if (k === 'g') { G.view.grid = !G.view.grid; refreshPanel(); }
  if (k === 'l') { G.view.level = !G.view.level; refreshPanel(); }
  if (k === 'c') { G.player.height = (G.player.height + 1) % 3; vfMsg('Tầm máy: ' + HEIGHTS[G.player.height].name); refreshPanel(); }
  if (k === 'r') { G.player.roll = 0; }
  if (k === 'v') { st().vertical = !st().vertical; layoutVF(); vfMsg(st().vertical ? 'Khung dọc (xoay máy đứng)' : 'Khung ngang'); refreshPanel(); }
  if (k === 'f') { if (ovf() && body.state.afArea === 'auto') autoSelectAF(); else focusAt(G.af.point.x, G.af.point.y); }
  if (k === 'h') showHints();
  if (k === 'm') { G.moveModel = !G.moveModel; vfMsg(G.moveModel ? 'Click lên mặt đất để đặt mẫu' : 'Đã tắt di chuyển mẫu'); }
  if (k === 'z') zoomBy(-1); if (k === 'x') zoomBy(1);
});
window.addEventListener('keyup', (e) => { keys.delete(e.key.toLowerCase()); if (realBody()) body.onKey(e, false); });
window.addEventListener('blur', () => keys.clear());

function toggleTripod(force) {
  G.player.tripod = force ?? !G.player.tripod;
  vfMsg(G.player.tripod ? 'Đã đặt chân máy' : 'Cầm tay'); refreshPanel();
}

const vf = $('vf');
let drag = null;
vf.addEventListener('pointerdown', (e) => {
  if (G.screen !== 'shoot') return;
  vf.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: 0 };
});
vf.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.moved < 4) return;
  const r = vf.getBoundingClientRect();
  const k = (cam.fov * Math.PI / 180) / r.height;
  G.player.yaw += dx * k * Math.cos(G.player.roll) + dy * k * Math.sin(G.player.roll) * 0;
  G.player.pitch = clamp(G.player.pitch + dy * k, -1.45, 1.45);
  if (G.player.tripod && drag.moved > 4) { /* a tripod head still pans */ }
});
vf.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const r = vf.getBoundingClientRect();
  if (drag.moved < 6 && performance.now() - drag.t < 600) {
    const nx = (e.clientX - r.left) / r.width, ny = (e.clientY - r.top) / r.height;
    if (G.moveModel) placeModelAt(nx, ny);
    else if (ovf()) { const pt = body.afPointFor(nx, ny); if (pt) focusAt(pt.x, pt.y); else autoSelectAF(); }
    else focusAt(nx, ny);
  }
  drag = null;
});
vf.addEventListener('wheel', (e) => {
  if (G.screen !== 'shoot') return; e.preventDefault();
  const dir = e.deltaY < 0 ? 1 : -1;
  // real-body mode: the wheel is the Main Dial; Shift + wheel turns the zoom ring
  if (realBody() && !e.shiftKey) body.onWheel(dir); else zoomBy(dir);
}, { passive: false });
// "Automatic selection": the 800D picks the nearest subject (a face if one is in the AF area)
function autoSelectAF() {
  const f = st().face ? faceScreen() : null;
  if (f && f.x > 0.25 && f.x < 0.75 && f.y > 0.28 && f.y < 0.72) { focusAt(f.x, f.y, false); vfMsg('Tự động chọn điểm AF: khuôn mặt', 900); return; }
  let best = null;
  for (const p of AF_POINTS) { const d = raycastAt(p.x, p.y); if (!best || d < best.d) best = { p, d }; }
  focusAt(best.p.x, best.p.y, false); vfMsg('Tự động chọn điểm AF: vật gần nhất', 900);
}

function zoomBy(dir) {
  const s = st();
  if (s.dev === 'canon') {
    const lens = DEVICES.canon.lenses.find(l => l.id === s.lens);
    if (lens.fMin === lens.fMax) { vfMsg('Ống fix 50mm: hãy bước tới hoặc lui'); return; }
    s.focal = clamp(Math.round(s.focal * Math.pow(1.06, dir)), lens.fMin, lens.fMax);
  } else s.zoom = clamp(Math.round(s.zoom * Math.pow(1.08, dir) * 10) / 10, 0.5, 15);
  refreshPanel(); persistSettings();
}

function placeModelAt(nx, ny) {
  raycaster.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), cam);
  const hit = raycaster.intersectObjects(G.scene.raycast, true)[0];
  if (!hit || hit.distance > 60) { vfMsg('Chọn một điểm trên mặt đất gần hơn'); return; }
  const p = hit.point;
  if (G.scene.walkable && !G.scene.walkable(p.x, p.z)) { vfMsg('Mẫu không đứng dưới nước được'); return; }
  G.modelState.spot.set(p.x, G.scene.groundAt(p.x, p.z), p.z);
  if (G.modelState.seated) applyPose('stand');
  G.moveModel = false; vfMsg('Đã đặt mẫu'); refreshModelDrawer();
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G.busy) return;
  if (G.screen === 'shoot') tickShoot(dt);
  else if (G.screen === 'menu' && heroOn) tickHero(dt);
}
requestAnimationFrame(loop);

function modelTick(t, dt) {
  const M = G.model; if (!M) return;
  const ms = G.modelState;
  if (ms.walking && G.scene.walk) {
    const w = G.scene.walk(t); M.root.position.copy(w.pos); M.root.rotation.y = w.yaw; M.walking = true;
  } else {
    M.walking = false;
    M.root.position.copy(ms.spot);
    // a seated model faces along the seat; a recreated photo also turns the way the person in it does
    if (ms.seated && G.scene.seat) M.root.rotation.y = ms.seatYaw + (G.level?.ref ? ms.yawOffset : 0);
    else {
      const want = ms.faceCam ? Math.atan2(cam.position.x - ms.spot.x, cam.position.z - ms.spot.z) + ms.yawOffset : ms.yaw + ms.yawOffset;
      let d = want - M.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      M.root.rotation.y += dt > 0 ? d * Math.min(1, dt * 1.6) : d;
    }
  }
  M.update(t, dt, cam.position);
}

function tickShoot(dt) {
  frameN++;
  G.time += dt;
  const p = G.player, s = st(), S = G.scene;
  // movement
  let mx = 0, mz = 0;
  if (keys.has('w')) mz -= 1; if (keys.has('s')) mz += 1; if (keys.has('a')) mx -= 1; if (keys.has('d')) mx += 1;
  if (mx || mz) {
    if (p.tripod) toggleTripod(false);
    const sp = (keys.has('shift') ? 5 : 2) * dt;
    const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
    const nx = p.pos.x + (mx * c + mz * sn) * sp, nz = p.pos.z + (-mx * sn + mz * c) * sp;
    const b = S.bounds;
    const tx = clamp(nx, b.minX, b.maxX), tz = clamp(nz, b.minZ, b.maxZ);
    if (!S.walkable || S.walkable(tx, tz)) { p.pos.x = tx; p.pos.z = tz; }
  }
  const look = 0.9 * (cam.fov / 40) * dt;
  if (keys.has('arrowleft')) p.yaw += look; if (keys.has('arrowright')) p.yaw -= look;
  if (keys.has('arrowup')) p.pitch = clamp(p.pitch + look, -1.45, 1.45); if (keys.has('arrowdown')) p.pitch = clamp(p.pitch - look, -1.45, 1.45);
  if (keys.has('q') || keys.has('[')) p.roll += 0.35 * dt; if (keys.has('e') || keys.has(']')) p.roll -= 0.35 * dt;
  const o = optics(s);
  cam.fov = verticalFov(o); cam.aspect = o.aspect;
  // the 800D pentamirror shows about 95% of the frame
  if (ovf()) cam.fov = 2 * Math.atan(0.95 * Math.tan(cam.fov * Math.PI / 360)) * 180 / Math.PI;
  cam.updateProjectionMatrix();
  updateCamera();
  S.update(G.time, cam);
  modelTick(G.time, dt);
  focusTick(dt);
  // exposure
  const meterUsed = realBody() && body.state.aeLock != null ? body.state.aeLock : G.meter.ev;
  G.ex = resolveExposure(s, o, meterUsed, { tripod: p.tripod });
  const K = currentWBK(s);
  const P = baseP(s, o, G.ex, K);
  if (ovf()) {
    // through the optical finder you see the scene itself: no exposure simulation, no WB or style,
    // and the lens stays wide open until the DOF preview button is held
    P.exposure = G.scene.calib * Math.pow(2, G.scene.sceneEV - G.meter.ev);
    P.wb = wbGains(G.meter.k); P.style = { contrast: 0, sat: 0, warm: 0, sharp: 0.15 };
    P.noise = 0; P.hdr = 1; P.clip = 0.18 * Math.pow(2, 6);
    P.dofN = body.state.dof ? G.ex.N : o.nMin;
  }
  G.lastExposureMul = baseP(s, o, G.ex, K).exposure / G.scene.calib;
  // live view is a camera shake preview too: a subtle handheld wobble
  if (!p.tripod && s.dev === 'canon') {
    const w = shakeRate(s, o, false) * 0.12;
    cam.rotation.x += Math.sin(G.time * 7.3) * w; cam.rotation.y += Math.sin(G.time * 5.1 + 1) * w; cam.updateMatrixWorld();
  }
  const { w, h } = vfSize;
  pipe.renderLive(S.scene, cam, P, w, h);
  if (frameN % 8 === 0) { G.meter.hist.fill(0); meterUpdate(); }
  if (frameN % 3 === 0) refreshHUD();
}

function tickHero(dt) {
  G.time += dt;
  const S = G.scene; if (!S || G.sceneId !== 'park') return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t = reduce ? 0 : G.time * 0.05;
  const r = $('hero-stage').getBoundingClientRect();
  if (r.width < 10) return;
  const ms = G.modelState;
  // the model sits on the right third so the title has room on the left
  const gy = S.groundAt(ms.spot.x, ms.spot.z);
  cam.position.set(ms.spot.x + Math.sin(t) * 6.2, gy + 1.35, ms.spot.z + Math.cos(t) * 6.2);
  const side = new THREE.Vector3(Math.cos(t), 0, -Math.sin(t));
  cam.lookAt(ms.spot.x - side.x * 1.3, gy + 1.0, ms.spot.z - side.z * 1.3);
  const asp = r.width / r.height, kk = Math.min(1, 1.5 / asp) < 0.75 ? 1 : Math.min(1, 1.5 / asp);
  cam.fov = 2 * Math.atan(14.9 * kk / (2 * 50)) * 180 / Math.PI;
  cam.aspect = asp; cam.updateProjectionMatrix();
  S.update(G.time, cam);
  modelTick(G.time, dt);
  const s = { ...defaultSettings('canon'), mode: 'Av', N: 2, focal: 50 };
  const o = optics(s);
  const kp = G.model.keypoints();
  s.focusDist = cam.position.distanceTo(kp.eyeL);
  const ex = { N: 2, t: 1 / 800, iso: 100, evCam: S.sceneEV };
  const P = baseP(s, o, ex, 4600);
  const pr = Math.min(window.devicePixelRatio || 1, 1.25);
  const W = Math.round(r.width * pr), H = Math.round(r.height * pr);
  if (canvas.width !== W || canvas.height !== H) renderer.setSize(W, H, false);
  P.dofSensorW = 14.9 * kk * asp;
  pipe.renderLive(S.scene, cam, P, W, H);
}

// ------------------------------------------------------------------ viewfinder layout
let vfSize = { w: 960, h: 640 };
function layoutVF() {
  if (G.screen !== 'shoot') return;
  const wrap = $('vf-wrap').getBoundingClientRect();
  const a = optics(st()).aspect;
  let w = wrap.width - 20, h = wrap.height - 20;
  if (w / h > a) w = h * a; else h = w / a;
  vf.style.width = Math.floor(w) + 'px'; vf.style.height = Math.floor(h) + 'px';
  const pr = Math.min(window.devicePixelRatio || 1, 1.25);
  vfSize = { w: Math.max(64, Math.round(w * pr)), h: Math.max(43, Math.round(h * pr)) };
  renderer.setSize(vfSize.w, vfSize.h, false);
}
window.addEventListener('resize', () => { layoutVF(); });
new ResizeObserver(() => layoutVF()).observe($('vf-wrap'));

// ------------------------------------------------------------------ HUD
function refreshHUD() {
  const s = st(), ex = G.ex, o = optics(s);
  if (!ex) return;
  $('ov-grid').style.display = G.view.grid ? '' : 'none';
  $('ov-hist').style.display = G.view.hist ? '' : 'none';
  const lv = $('ov-level'); lv.style.display = G.view.level ? '' : 'none';
  lv.style.transform = `rotate(${(-G.player.roll * 180 / Math.PI).toFixed(2)}deg)`;
  lv.classList.toggle('ok', Math.abs(G.player.roll) < 0.5 * Math.PI / 180);
  const box = $('af-box');
  box.className = 'afbox' + (s.dev === 'iphone' ? ' phone' : '') + (G.af.ok ? ' ok' : '') + ((s.dev === 'canon' && s.af === 'servo') ? ' servo' : '');
  box.style.left = (G.af.point.x * 100) + '%'; box.style.top = (G.af.point.y * 100) + '%';
  box.style.display = s.dev === 'canon' && s.af === 'mf' ? 'none' : '';
  $('af-area').style.display = s.dev === 'canon' ? '' : 'none';
  const info = $('vf-info'); info.replaceChildren();
  const warn = ex.warn ? ' warn' : '';
  vf.classList.toggle('ovf', ovf());
  $('ov-body').classList.toggle('afok', G.af.ok);
  if (ovf()) box.style.display = 'none';
  if (ovf()) {
    // the viewfinder info line, in the order the 800D shows it: shutter, aperture, ±2 scale, ISO, burst, focus confirmation
    const off = s.mode === 'M' && !s.isoAuto ? G.meter.ev - ex.evCam : s.comp;
    info.append(...[body.state.aeLock != null ? el('span', { text: '✱' }) : null, el('span', { class: warn.trim(), text: fmtShutter(ex.t) }), el('span', { class: warn.trim(), text: fmtN(ex.N).replace('f/', '') }), meterScale(off, 2), el('span', { text: 'ISO ' + ex.iso }), el('span', { text: '[9]' }), el('span', { text: G.af.ok ? '●' : ' ' })].filter(Boolean));
  } else if (s.dev === 'canon') {
    const off = (s.mode === 'M' ? G.meter.ev - ex.evCam : G.meter.ev - s.comp - ex.evCam + (s.mode === 'M' ? 0 : s.comp));
    const shown = s.mode === 'M' && !s.isoAuto ? off : s.comp;
    info.append(el('span', { text: realBody() ? body.dialLabel() : s.mode }), el('span', { class: warn.trim(), text: fmtShutter(ex.t) }), el('span', { class: warn.trim(), text: fmtN(ex.N).replace('f/', 'F') }), meterScale(shown), el('span', { text: 'ISO ' + ex.iso }), el('span', { text: s.af === 'servo' ? 'AI SERVO' : s.af === 'mf' ? 'MF' : 'ONE SHOT' }));
  } else {
    info.append(el('span', { text: MODE_NAMES[s.mode].toUpperCase() }), el('span', { text: s.mode === 'night' ? `Ban đêm ${Math.round(ex.nightT)}″` : fmtShutter(ex.t) }), el('span', { text: s.mode === 'portrait' ? `ƒ${s.depthN}` : `ƒ${o.nMin}` }), el('span', { text: 'ISO ' + ex.iso }), el('span', { text: (s.comp > 0 ? '+' : '') + s.comp.toFixed(1) + ' EV' }));
  }
  const tags = $('ov-tags'); tags.replaceChildren();
  if (s.dev === 'canon') tags.append(el('span', { text: `${Math.round(o.f)}mm · ≈${Math.round(o.eq)}mm` }), el('span', { text: '⟷ ' + fmtDist(s.focusDist) }));
  else tags.append(el('span', { class: 'y', text: (Math.round(s.zoom * 10) / 10) + '×' }), el('span', { text: 'HDR' }), el('span', { text: '⟷ ' + fmtDist(s.focusDist) }));
  if (G.player.tripod) tags.append(el('span', { text: 'Chân máy' }));
  if (s.nd) tags.append(el('span', { text: 'ND ' + s.nd + ' stop' }));
  if (s.dev === 'iphone' && s.liveLong) tags.append(el('span', { class: 'y', text: 'LIVE · PHƠI SÁNG DÀI' }));
  if (s.dev === 'iphone' && s.mode === 'portrait') {
    const d = s.focusDist; tags.append(el('span', { class: 'y', text: d < 0.5 ? 'Lùi ra xa hơn' : d > 4 ? 'Lại gần hơn (≤ 2.5 m)' : 'HIỆU ỨNG ĐỘ SÂU' }));
  }
  if (s.dev === 'iphone' && s.mode === 'photo' && G.meter.ev < 6.5) tags.append(el('span', { class: 'y', text: 'Gợi ý: chế độ Ban đêm' }));
  if (G.moveModel) tags.append(el('span', { class: 'y', text: 'Click mặt đất để đặt mẫu' }));
  drawHist();
  const ro = $('readout'); if (ro) ro.textContent = `${fmtShutter(ex.t)} · ${fmtN(ex.N)} · ISO ${ex.iso}`;
}
function meterScale(off, range = 3) {
  const m = el('span', { class: 'meter' });
  const n = range * 3;
  const pos = Math.round(clamp(off, -range - 0.4, range + 0.4) * 3);
  for (let i = -n; i <= n; i++) m.append(el('i', { class: i === 0 ? 'c' : (pos !== 0 && ((pos > 0 && i > 0 && i <= pos) || (pos < 0 && i < 0 && i >= pos)) ? 'on' : '') }));
  return m;
}
function drawHist() {
  const c = $('ov-hist'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  const h = G.meter.hist; const mx = Math.max(...h, 1);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  const bw = c.width / h.length;
  for (let i = 0; i < h.length; i++) { const v = Math.sqrt(h[i] / mx) * (c.height - 4); g.fillRect(i * bw, c.height - v, bw - 0.5, v); }
  if (h[31] > mx * 0.1) { g.fillStyle = '#e8604f'; g.fillRect(c.width - 4, 0, 4, c.height); }
}

// ------------------------------------------------------------------ control panel
function dial(label, value, onDec, onInc, { auto = false, disabled = false } = {}) {
  return el('div', { class: 'dial' },
    el('span', { class: 'lbl', text: label }),
    el('button', { 'aria-label': label + ' giảm', disabled: disabled || null, onclick: onDec, text: '◀' }),
    el('div', { class: 'v' + (auto ? ' auto' : ''), dataset: { dial: label }, text: value }),
    el('button', { 'aria-label': label + ' tăng', disabled: disabled || null, onclick: onInc, text: '▶' }));
}
function seg(options, current, onPick, label) {
  return el('div', { class: 'seg', role: 'group', 'aria-label': label }, ...options.map(([v, t]) => el('button', { 'aria-pressed': String(v === current), onclick: () => onPick(v), text: t })));
}
function selectEl(id, options, current, onPick) {
  const s = el('select', { class: 'sel', id, onchange: (e) => onPick(e.target.value) });
  for (const [v, t] of options) s.append(el('option', { value: v, selected: v === current ? true : null, text: t }));
  return s;
}
function tog(label, on, onClick, id) { return el('button', { class: 'tog', id, 'aria-pressed': String(!!on), onclick: onClick, text: label }); }
const stepList = (list, v, dir) => list[clamp(nearestIndex(list, v) + dir, 0, list.length - 1)];
function change(fn) { return () => { fn(st()); persistSettings(); buildPanel(); }; }

function buildPanel() {
  const s = st(), dev = DEVICES[s.dev], o = optics(s);
  const P = $('panel'); P.replaceChildren();
  const ex = G.ex || resolveExposure(s, o, G.meter.ev, { tripod: G.player.tripod });
  P.append(el('div', { class: 'dev-name' }, el('b', { text: dev.name }),
    selectEl('dev-pick', [['canon', 'Canon EOS 800D'], ['iphone', 'iPhone 15 Pro']], s.dev, (v) => { G.dev = v; persistSettings(); layoutVF(); buildPanel(); })));
  if (s.dev === 'canon') {
    P.append(el('div', { class: 'grp' },
      el('div', { class: 'toggles', style: { gridTemplateColumns: '1fr' } }, tog('Thao tác như máy thật (Canon 800D)', s.real, change(x => { x.real = !x.real; if (x.real && !x.dial) x.dial = x.mode; }), 't-real')),
      el('div', { class: 'note', text: s.real ? 'Cuộn chuột = vòng xoay chính · giữ V = nút Av± · O = ISO · Q = màn Quick Control · ↑↓←→ = phím WB/Style/Drive/AF · B/N = điểm/vùng AF · L = Live View · * = khóa AE · \\ = xem trước độ sâu · Shift+cuộn = vòng zoom' : 'Bật để tập đúng nút bấm, vòng xoay và kính ngắm của 800D trước khi mua máy.' })));
    const lens = o.lens;
    const g1 = el('div', { class: 'grp' },
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Ống kính' }), selectEl('lens', dev.lenses.map(l => [l.id, l.name]), s.lens, (v) => { const L = dev.lenses.find(x => x.id === v); s.lens = v; s.focal = clamp(s.focal, L.fMin, L.fMax); if (L.fMin === L.fMax) s.focal = L.fMin; persistSettings(); buildPanel(); })),
      lens.fMin !== lens.fMax ? el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Tiêu cự' }), el('input', { type: 'range', id: 'focal', min: lens.fMin, max: lens.fMax, step: 1, value: s.focal, oninput: (e) => { s.focal = +e.target.value; refreshPanel(); }, onchange: persistSettings })) : null,
      el('div', { class: 'note', id: 'focal-note', text: `${Math.round(o.f)}mm trên APS-C ≈ ${Math.round(o.eq)}mm full-frame · khẩu lớn nhất ${fmtN(o.nMin)} · lấy nét gần nhất ${o.minFocus} m` }));
    const g2 = el('div', { class: 'grp' },
      el('span', { class: 'lbl', text: 'Chế độ chụp · ' + MODE_NAMES[s.mode] }),
      seg(dev.modes.map(m => [m, m]), s.mode, (v) => { s.mode = v; if (v === 'A+') { s.wb = 'auto'; s.isoAuto = true; } persistSettings(); buildPanel(); }, 'Chế độ'),
      dial('Tốc độ', fmtShutter(ex.t), change(x => { x.t = stepList(dev.shutterList, ex.t, -1); }), change(x => { x.t = stepList(dev.shutterList, ex.t, 1); }), { auto: !['Tv', 'M'].includes(s.mode), disabled: !['Tv', 'M'].includes(s.mode) }),
      dial('Khẩu độ', fmtN(ex.N), change(x => { x.N = stepList(AP_STOPS.filter(a => a >= o.nMin - 0.01 && a <= o.nMax), ex.N, -1); }), change(x => { x.N = stepList(AP_STOPS.filter(a => a >= o.nMin - 0.01 && a <= o.nMax), ex.N, 1); }), { auto: !['Av', 'M'].includes(s.mode), disabled: !['Av', 'M'].includes(s.mode) }),
      dial('ISO', (s.isoAuto || s.mode === 'A+' ? 'A ' : '') + ex.iso, change(x => { x.isoAuto = false; x.iso = stepList(dev.isoList, ex.iso, -1); }), change(x => { x.isoAuto = false; x.iso = stepList(dev.isoList, ex.iso, 1); }), { auto: s.isoAuto || s.mode === 'A+', disabled: s.mode === 'A+' }),
      el('div', { class: 'row' }, el('span', { class: 'note', text: 'ISO tự động: nâng ISO khi tốc độ chậm hơn mức an toàn cầm tay' }), tog('Auto', s.isoAuto, change(x => { x.isoAuto = !x.isoAuto; }), 'iso-auto')),
      dial('Bù sáng', (s.comp > 0 ? '+' : '') + s.comp.toFixed(1), change(x => { x.comp = stepList(EV_COMP, x.comp, -1); }), change(x => { x.comp = stepList(EV_COMP, x.comp, 1); }), { disabled: s.mode === 'M' && !s.isoAuto }));
    const g3 = el('div', { class: 'grp' },
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Đo sáng' }), selectEl('meter', [['eval', 'Đánh giá (Evaluative)'], ['partial', 'Một phần (9%)'], ['spot', 'Điểm (Spot 3.5%)'], ['center', 'Trung tâm']], s.meter, (v) => { s.meter = v; persistSettings(); })),
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Cân bằng trắng' }), selectEl('wb', WB_PRESETS.map(w => [w.id, w.name]), s.wb, (v) => { s.wb = v; persistSettings(); buildPanel(); })),
      s.wb === 'kelvin' ? el('div', { class: 'row' }, el('input', { type: 'range', id: 'kelvin', min: 2500, max: 10000, step: 100, value: s.kelvin, oninput: (e) => { s.kelvin = +e.target.value; e.target.nextSibling.textContent = s.kelvin + 'K'; }, onchange: persistSettings }), el('span', { class: 'mono', text: s.kelvin + 'K' })) : null,
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Picture Style' }), selectEl('style', STYLES.canon.map(x => [x.id, x.name]), s.style, (v) => { s.style = v; persistSettings(); })),
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Kính lọc' }), selectEl('nd', dev.nd.map(n => [String(n.stops), n.name]), String(s.nd || 0), (v) => { s.nd = +v; persistSettings(); })));
    const g4 = el('div', { class: 'grp' },
      el('span', { class: 'lbl', text: 'Lấy nét' }),
      seg([['one', 'ONE SHOT'], ['servo', 'AI SERVO'], ['mf', 'MF']], s.af, (v) => { s.af = v; persistSettings(); buildPanel(); }, 'Chế độ AF'),
      s.af === 'mf' ? el('div', { class: 'row' }, el('input', { type: 'range', id: 'mf', min: 0, max: 1, step: 0.001, value: mfToSlider(s.focusDist, o.minFocus), oninput: (e) => { s.focusDist = sliderToMf(+e.target.value, o.minFocus); } }), el('span', { class: 'mono', id: 'mf-v', text: fmtDist(s.focusDist) })) : null,
      el('div', { class: 'toggles' }, tog('Nhận diện mắt', s.face, change(x => { x.face = !x.face; }), 't-face'), tog('Lấy nét lại (F)', false, () => focusAt(G.af.point.x, G.af.point.y), 't-refocus')));
    if (s.real) { P.append(g1, el('div', { class: 'grp' }, body.panel())); body.mount($('ov-body')); }
    else { P.append(g1, g2, g3, g4); $('ov-body').replaceChildren(); }
  } else {
    $('ov-body').replaceChildren();
    const g1 = el('div', { class: 'grp' },
      seg(dev.modes.map(m => [m, MODE_NAMES[m].toUpperCase()]), s.mode, (v) => { s.mode = v; if (v === 'portrait' && s.zoom < 1) s.zoom = 1; persistSettings(); buildPanel(); }, 'Chế độ'),
      el('div', { class: 'lens-chips' }, ...[0.5, 1, 2, 3].map(z => el('button', { 'aria-pressed': String(Math.abs(s.zoom - z) < 0.05), disabled: s.mode === 'portrait' && z < 1 ? true : null, onclick: change(x => { x.zoom = z; }), text: z === 0.5 ? '.5×' : z + '×' }))),
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Zoom' }), el('input', { type: 'range', id: 'zoom', min: s.mode === 'portrait' ? 1 : 0.5, max: s.mode === 'portrait' ? 3 : 15, step: 0.1, value: s.zoom, oninput: (e) => { s.zoom = +e.target.value; refreshPanel(); }, onchange: persistSettings })),
      el('div', { class: 'note', id: 'focal-note', text: `${o.lens.name} · ≈${Math.round(o.eq)}mm${o.digital > 1.02 ? ` · zoom số ${o.digital.toFixed(1)}×` : ''}` }));
    const g2 = el('div', { class: 'grp' },
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Phơi sáng' }), el('input', { type: 'range', id: 'iexp', min: -2, max: 2, step: 0.1, value: s.comp, oninput: (e) => { s.comp = +e.target.value; e.target.nextSibling.textContent = (s.comp > 0 ? '+' : '') + s.comp.toFixed(1); }, onchange: persistSettings }), el('span', { class: 'mono', text: (s.comp > 0 ? '+' : '') + s.comp.toFixed(1) })),
      s.mode === 'portrait' ? el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Độ sâu' }), el('input', { type: 'range', id: 'depth', min: 0, max: 1, step: 0.001, value: Math.log(s.depthN / 1.4) / Math.log(16 / 1.4), oninput: (e) => { const v = 1.4 * Math.pow(16 / 1.4, +e.target.value); s.depthN = AP_STOPS[nearestIndex(AP_STOPS, v)]; e.target.nextSibling.textContent = 'ƒ' + s.depthN; }, onchange: persistSettings }), el('span', { class: 'mono', text: 'ƒ' + s.depthN })) : null,
      s.mode === 'night' ? el('div', { class: 'note', text: `Ban đêm ghép nhiều khung hình ngắn trong ${G.player.tripod ? 'tối đa 10″ (đang dùng chân máy)' : 'tối đa 3″ khi cầm tay'}. Máy giữ yên thì ảnh nét; vật di chuyển sẽ nhòe.` }) : null,
      s.mode === 'photo' ? tog('Live: Phơi sáng dài', s.liveLong, change(x => { x.liveLong = !x.liveLong; }), 't-live') : null,
      s.mode === 'pro' ? dial('Tốc độ', fmtShutter(s.t), change(x => { x.t = stepList(dev.shutterList, x.t, -1); }), change(x => { x.t = stepList(dev.shutterList, x.t, 1); })) : null,
      s.mode === 'pro' ? dial('ISO', String(s.iso), change(x => { x.iso = stepList(dev.isoList, x.iso, -1); }), change(x => { x.iso = stepList(dev.isoList, x.iso, 1); })) : null,
      s.mode === 'pro' ? el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Cân bằng trắng' }), selectEl('wb', WB_PRESETS.map(w => [w.id, w.name]), s.wb, (v) => { s.wb = v; persistSettings(); buildPanel(); })) : null,
      s.mode === 'pro' && s.wb === 'kelvin' ? el('div', { class: 'row' }, el('input', { type: 'range', id: 'kelvin', min: 2500, max: 10000, step: 100, value: s.kelvin, oninput: (e) => { s.kelvin = +e.target.value; e.target.nextSibling.textContent = s.kelvin + 'K'; }, onchange: persistSettings }), el('span', { class: 'mono', text: s.kelvin + 'K' })) : null,
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Phong cách' }), selectEl('style', STYLES.iphone.map(x => [x.id, x.name]), s.style, (v) => { s.style = v; persistSettings(); })),
      el('div', { class: 'toggles' }, tog('Nhận diện mặt', s.face, change(x => { x.face = !x.face; }), 't-face'), tog('Bỏ khóa điểm chạm', false, () => { G.af.meterPoint = null; G.af.lock = null; G.af.point = { x: 0.5, y: 0.5 }; }, 't-unlock')),
      el('div', { class: 'note', text: 'Chạm vào khung để lấy nét và đo sáng tại điểm đó, như ứng dụng Camera.' }));
    P.append(g1, g2);
  }
  P.append(el('div', { class: 'grp' },
    el('span', { class: 'lbl', text: 'Tầm máy & hỗ trợ' }),
    seg(HEIGHTS.map((h, i) => [i, h.name]), G.player.height, (v) => { G.player.height = v; buildPanel(); }, 'Tầm máy'),
    el('div', { class: 'toggles' },
      tog('Chân máy (T)', G.player.tripod, () => { toggleTripod(); buildPanel(); }, 't-tripod'),
      tog('Lưới 1/3 (G)', G.view.grid, () => { G.view.grid = !G.view.grid; buildPanel(); }, 't-grid'),
      tog('Cân bằng (L)', G.view.level, () => { G.view.level = !G.view.level; buildPanel(); }, 't-level'),
      tog('Khung dọc (V)', !!s.vertical, () => { s.vertical = !s.vertical; persistSettings(); layoutVF(); buildPanel(); }, 't-vertical'),
      tog('Histogram', G.view.hist, () => { G.view.hist = !G.view.hist; buildPanel(); }, 't-hist'))));
  P.append(el('div', { class: 'shutter-row' },
    el('div', {}, el('div', { class: 'lbl', text: 'Thông số chụp' }), el('div', { class: 'mono', id: 'readout', text: '' })),
    el('button', { class: 'shutter' + (s.dev === 'iphone' ? ' phone' : ''), 'aria-label': 'Chụp (Space)', onclick: capture })));
}
function refreshPanel() {
  const s = st(), o = optics(s);
  const fn = $('focal-note');
  if (fn) fn.textContent = s.dev === 'canon' ? `${Math.round(o.f)}mm trên APS-C ≈ ${Math.round(o.eq)}mm full-frame · khẩu lớn nhất ${fmtN(o.nMin)} · lấy nét gần nhất ${o.minFocus} m` : `${o.lens.name} · ≈${Math.round(o.eq)}mm${o.digital > 1.02 ? ` · zoom số ${o.digital.toFixed(1)}×` : ''}`;
  const f = $('focal'); if (f && document.activeElement !== f) f.value = s.focal;
  const z = $('zoom'); if (z && document.activeElement !== z) z.value = s.zoom;
  for (const [id, on] of [['t-tripod', G.player.tripod], ['t-grid', G.view.grid], ['t-level', G.view.level]]) { const b = $(id); if (b) b.setAttribute('aria-pressed', String(on)); }
}
setInterval(() => {
  if (G.screen !== 'shoot' || !G.ex) return;
  const ex = G.ex;
  const set = (k, v) => { const d = document.querySelector(`[data-dial="${k}"]`); if (d) d.textContent = v; };
  if (st().dev === 'canon') { set('Tốc độ', fmtShutter(ex.t)); set('Khẩu độ', fmtN(ex.N)); set('ISO', ((st().isoAuto || st().mode === 'A+') ? 'A ' : '') + ex.iso); }
  const mv = $('mf-v'); if (mv) mv.textContent = fmtDist(st().focusDist);
}, 200);
const mfToSlider = (d, mn) => clamp((1 / mn - 1 / Math.max(d, mn)) / (1 / mn), 0, 1);
const sliderToMf = (v, mn) => { const inv = (1 - v) / mn; return inv < 1e-3 ? 2000 : 1 / inv; };

// ------------------------------------------------------------------ capture
async function capture() {
  if (G.busy || G.screen !== 'shoot') return;
  G.busy = true;
  const s = st(), o = optics(s), dev = DEVICES[s.dev], S = G.scene;
  if (realBody() && (body.state.drive === 't2' || body.state.drive === 't10')) {
    const secs = body.state.drive === 't2' ? 2 : 10;
    for (let i = secs; i > 0; i--) { vfMsg(`Hẹn giờ ${i}…`, 900); await new Promise(r => setTimeout(r, 1000)); }
  }
  const ex = resolveExposure(s, o, realBody() && body.state.aeLock != null ? body.state.aeLock : G.meter.ev, { tripod: G.player.tripod });
  const K = currentWBK(s);
  const P = baseP(s, o, ex, K);
  const tExp = s.dev === 'iphone' && s.mode === 'night' ? ex.nightT : s.dev === 'iphone' && s.liveLong ? 2.0 : ex.t;
  let omega = shakeRate(s, o, G.player.tripod);
  // pressing the shutter by hand on a tripod shakes it; the 2 s timer lets the vibration die out
  const pressShake = realBody() && G.player.tripod && body.state.drive === 'single' && ex.t >= 1 / 60 && ex.t <= 2;
  if (pressShake) omega += 0.0016 * Math.min(1, 0.5 / ex.t);
  shutterSound(dev.kind, tExp);
  const long = s.dev === 'canon' ? 1800 : 1600, capW = o.aspect >= 1 ? long : Math.round(long * o.aspect), capH = Math.round(capW / o.aspect);
  const { n, shakePx, t0, poseFrame } = exposureFrames(o, tExp, omega);
  const vfEl = $('vf');
  if (dev.kind === 'dslr') vfEl.classList.add('blackout');
  const busy = $('vf-busy');
  if (tExp >= 0.5) { busy.classList.add('show'); $('vf-busy-t').textContent = s.mode === 'night' && s.dev === 'iphone' ? `Giữ yên… ${Math.round(tExp)}″` : `Đang phơi sáng ${fmtShutter(tExp)}…`; }
  await new Promise(r => setTimeout(r, Math.min(tExp, 2.2) * 1000 * 0.6 + 60));
  let shot;
  const markersWere = G.markers?.visible;
  if (G.markers) G.markers.visible = false;
  try {
    shot = await pipe.capture(S.scene, cam, P, capW, capH, n, poseFrame, null);
  } catch (e) {
    console.error(e); toast('Không chụp được: ' + (e.message || e)); G.busy = false; vfEl.classList.remove('blackout'); busy.classList.remove('show'); return;
  }
  if (G.markers) G.markers.visible = markersWere;
  // restore the live world at the exposure midpoint for analysis
  poseFrame(-1, n);
  const A = analyse(shot, { s, o, ex, K, tExp, omega, shakePx, t0, P });
  poseFrame(-1, n);
  vfEl.classList.remove('blackout'); busy.classList.remove('show');
  G.time = t0 + tExp;
  renderer.setSize(vfSize.w, vfSize.h, false);
  const learner = learnerFor();
  let taste = null;
  if (learner.n >= 3) { const f = extractFeatures(shot); taste = learner.score(f.vec); if (taste) taste.kind = learnerKind(); }
  const penalty = G.attempt.opened.reduce((a, i) => a + HINT_COST[i], 0);
  const R = judge(G.level, A, { taste, penalty });
  const entry = { id: Date.now(), level: G.level, R, A, url: shot.toDataURL('image/jpeg', 0.92), canvas: shot, exif: exifLine(s, o, ex, tExp) };
  G.gallery.unshift(entry); if (G.gallery.length > 24) G.gallery.pop();
  G.attempt.shots.push(entry);
  const prev = getSave().progress[G.level.id];
  if (!prev || R.total > prev.best) save(d => { d.progress[G.level.id] = { best: R.total, stars: Math.max(R.stars, prev?.stars || 0) }; });
  else if (R.stars > (prev.stars || 0)) save(d => { d.progress[G.level.id].stars = R.stars; });
  updateCount();
  G.busy = false;
  showResult(entry);
}
// One exposure as sub-frames from the player's camera: the handheld shake path and the world moving during it
function exposureFrames(o, tExp, omega, maxN = 200) {
  const S = G.scene;
  updateCamera();
  const base = { pos: cam.position.clone(), rot: cam.rotation.clone() };
  const sDir = Math.random() * Math.PI * 2;
  const shakeAt = (u) => { // u in [0,1] across the exposure
    const a = omega * tExp * (u - 0.5);
    const wob = omega * tExp * 0.18 * Math.sin(u * 9.4 + sDir);
    return { dx: Math.cos(sDir) * a - Math.sin(sDir) * wob, dy: Math.sin(sDir) * a + Math.cos(sDir) * wob };
  };
  const shakePx = omega * tExp * o.f / o.sensorW * 1500;
  let n = clamp(Math.ceil(shakePx / 1.1), 8, 48);
  if (S.motion && tExp > 1 / 60) n = Math.max(n, tExp >= 0.5 ? 72 : tExp >= 1 / 8 ? 32 : 16);
  if (G.modelState.walking && tExp > 1 / 1000) n = Math.max(n, clamp(Math.ceil(tExp * 400), 8, 48));
  if (S.vehicles && tExp >= 0.4) n = Math.max(n, Math.min(maxN, Math.round(55 * tExp)));
  const t0 = G.time;
  const poseFrame = (i, N) => {
    const u = i < 0 ? 0.5 : (i + 0.5) / N;
    const t = t0 + tExp * u;
    cam.position.copy(base.pos); cam.rotation.copy(base.rot);
    if (i >= 0) { const sh = shakeAt(u); cam.rotation.y += sh.dx; cam.rotation.x += sh.dy; }
    cam.updateMatrixWorld();
    S.update(t, cam); modelTick(t, 0);
  };
  return { n, shakePx, t0, poseFrame };
}
function segDist(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, wx = p.x - a.x, wy = p.y - a.y;
  const t = clamp((wx * vx + wy * vy) / Math.max(vx * vx + vy * vy, 1e-9), 0, 1);
  return Math.hypot(a.x + vx * t - p.x, a.y + vy * t - p.y);
}
function exifLine(s, o, ex, tExp) {
  if (s.dev === 'canon') return `Canon EOS 800D · ${o.lens.name} · ${Math.round(o.f)}mm (≈${Math.round(o.eq)}mm) · ${fmtN(ex.N)} · ${fmtShutter(ex.t)} · ISO ${ex.iso}${s.nd ? ' · ND ' + s.nd + ' stop' : ''}${G.player.tripod ? ' · chân máy' : ''}`;
  return `iPhone 15 Pro · ${o.lens.name} · ≈${Math.round(o.eq)}mm · ${MODE_NAMES[s.mode]}${s.mode === 'portrait' ? ' ƒ' + s.depthN : ' ƒ' + o.nMin} · ${fmtShutter(tExp)} · ISO ${ex.iso}${s.liveLong ? ' · Phơi sáng dài' : ''}`;
}
function learnerKind() { return (G.level.cat === 'landscape' || !G.modelState.visible) ? 'landscape' : 'aesthetic'; }
function learnerFor() { return new Learner(getSave().learners[learnerKind()]); }

// ------------------------------------------------------------------ subject visibility
// How much of the model (and of her face) the camera really sees past leaves, posts and benches: a tiny render
// with the scene black and the model white (alpha-cut foliage keeps its shape), against the model drawn alone.
const MASK_W = 192, MASK_H = 128;
const maskRT = new THREE.WebGLRenderTarget(MASK_W, MASK_H);
const maskPx = new Uint8Array(MASK_W * MASK_H * 4);
const maskWhite = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false });
const maskNone = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, fog: false });
const maskCache = new WeakMap();
function maskBlack(m) {
  let b = maskCache.get(m);
  if (!b) {
    const cut = m.alphaTest > 0 && m.map;
    b = m.transparent || m.depthWrite === false ? maskNone : new THREE.MeshBasicMaterial({ color: 0x000000, side: m.side, map: cut ? m.map : null, alphaTest: cut ? m.alphaTest : 0, fog: false });
    maskCache.set(m, b);
  }
  return b;
}
function maskCount(box) {
  renderer.readRenderTargetPixels(maskRT, 0, 0, MASK_W, MASK_H, maskPx);
  let all = 0, inBox = 0;
  for (let y = 0; y < MASK_H; y++) for (let x = 0; x < MASK_W; x++) {
    if (maskPx[(y * MASK_W + x) * 4] < 128) continue;
    all++;
    const u = (x + 0.5) / MASK_W, v = 1 - (y + 0.5) / MASK_H;
    if (box && u >= box.x0 && u <= box.x1 && v >= box.y0 && v <= box.y1) inBox++;
  }
  return [all, inBox];
}
function subjectVisibility(faceBox, root = G.model.root) {
  const S = G.scene;
  const mine = new Set(); root.traverse(o => mine.add(o));
  const swapped = [], hidden = [];
  S.scene.traverse(o => {
    if (o.userData.gobo) { if (o.visible) { hidden.push(o); o.visible = false; } }
    else if (o.isMesh) { swapped.push([o, o.material]); const w = mine.has(o); o.material = Array.isArray(o.material) ? o.material.map(m => w ? maskWhite : maskBlack(m)) : w ? maskWhite : maskBlack(o.material); }
    else if ((o.isSprite || o.isPoints || o.isLine) && o.visible) { hidden.push(o); o.visible = false; }
  });
  const keep = { target: renderer.getRenderTarget(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), bg: S.scene.background, fog: S.scene.fog, shadows: renderer.shadowMap.autoUpdate };
  S.scene.background = null; S.scene.fog = null; renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(maskRT); renderer.setClearColor(0x000000, 1);
  renderer.clear(); renderer.render(S.scene, cam);
  const [seen, seenFace] = maskCount(faceBox);
  renderer.clear(); renderer.render(root, cam);
  const [all, allFace] = maskCount(faceBox);
  for (const [o, m] of swapped) o.material = m;
  for (const o of hidden) o.visible = true;
  S.scene.background = keep.bg; S.scene.fog = keep.fog; renderer.shadowMap.autoUpdate = keep.shadows;
  renderer.setRenderTarget(keep.target); renderer.setClearColor(keep.clear, keep.alpha);
  // inFrame/faceInFrame: whether any of her (of her face) is in the frame at all; with none, body and face read 1
  // since nothing hides her, so a frame that missed her is told apart by these
  return { body: all ? seen / all : 1, face: allFace ? seenFace / allFace : 1, cover: seen / (MASK_W * MASK_H), inFrame: all > 0, faceInFrame: allFace > 0 };
}

// blur circle in px (1500 px wide frame) of something D metres away; iPhone portrait mode blurs like full frame
function cocOf(s, o, N) {
  const synth = s.dev === 'iphone' && s.mode === 'portrait';
  const fmm = synth ? o.eq : o.f, sw = synth ? 36 : o.sensorW, Nn = synth ? s.depthN : N;
  return (D) => { const S2 = Math.max(s.focusDist * 1000, fmm * 1.05), Dm = Math.max(D * 1000, fmm * 1.05); return Math.abs((fmm / Nn) * fmm * (Dm - S2) / (Dm * (S2 - fmm))) / sw * 1500; };
}
function analyse(shot, { s, o, ex, K, tExp, omega, shakePx, t0, P }) {
  const S = G.scene;
  const stats = imageStats(shot);
  const coc = cocOf(s, o, ex.N);
  const diffPx = 2.44 * 0.00055 * ex.N / o.sensorW * 1500 * 0.5;
  const total = (c, m) => Math.sqrt(c * c + shakePx * shakePx + (m || 0) ** 2 + diffPx * diffPx);
  const A = {
    sceneId: S.judgeAs || G.sceneId, stats, roll: G.player.roll * 180 / Math.PI, shakePx, diffPx, digital: o.digital,
    t: tExp, iso: ex.iso, eq: o.eq, noise: P.noise, wbK: K, sceneK: S.kelvin,
    idealK: S.kelvin + ({ park: 900, beach: 1300, lake: 0, night: 500, studio: 0 }[G.sceneId] || 0),
    shutterText: fmtShutter(tExp), apertureText: fmtN(ex.N),
  };
  // subject
  const M = G.model;
  if (M && M.root.visible) {
    const kp = M.keypoints();
    const pr = (k) => project(kp[k]);
    const eyeL = pr('eyeL'), eyeR = pr('eyeR'), top = pr('headTop'), chin = pr('chin'), face = pr('face');
    const fwd = kp.nose.clone().sub(kp.face).normalize();
    const toCam = cam.position.clone().sub(kp.face).normalize();
    // a face turned to the camera still does not count when leaves or a post hide it
    const hw0 = Math.abs(chin.y - top.y) * 0.42 / o.aspect;
    const seen = subjectVisibility({ x0: face.x - hw0, x1: face.x + hw0, y0: top.y, y1: chin.y });
    const faceTurned = face.inFrame && fwd.dot(toCam) > 0.3;
    const faceVisible = faceTurned && seen.face > 0.7;
    const dL = cam.position.distanceTo(kp.eyeL), dR = cam.position.distanceTo(kp.eyeR);
    // subject motion: where the eye was at shutter open vs close, camera held still
    S.update(t0, cam); modelTick(t0, 0); const e0 = project(M.keypoints().eyeL);
    S.update(t0 + tExp, cam); modelTick(t0 + tExp, 0); const e1 = project(M.keypoints().eyeL);
    S.update(t0 + tExp / 2, cam); modelTick(t0 + tExp / 2, 0);
    const motionPx = Math.hypot(e1.x - e0.x, (e1.y - e0.y) / o.aspect) * 1500;
    const names = { ankleL: 'cổ chân', ankleR: 'cổ chân', kneeL: 'đầu gối', kneeR: 'đầu gối', wristL: 'cổ tay', wristR: 'cổ tay', elbowL: 'khuỷu tay', elbowR: 'khuỷu tay', neck: 'cổ' };
    const cuts = new Set();
    for (const [k, nm] of Object.entries(names)) {
      const p = pr(k); if (p.behind) continue;
      const nearEdge = (Math.abs(p.y - 1) < 0.035) || (Math.abs(p.x) < 0.025) || (Math.abs(p.x - 1) < 0.025);
      if (nearEdge && p.y > 0) cuts.add(nm);
    }
    const lowPts = ['toeL', 'toeR', 'ankleL', 'ankleR'].map(pr);
    const lowest = Math.max(...lowPts.map(p => p.y));
    const inFrame = face.inFrame || pr('center').inFrame;
    const fullBody = top.y >= 0 && lowest <= 1 && ['headTop', 'toeL', 'toeR', 'wristL', 'wristR'].every(k => { const p = pr(k); return p.x >= 0 && p.x <= 1; });
    const headH = Math.abs(chin.y - top.y);
    const fr = headH * 0.32;
    const faceLum = faceVisible ? stats.region(face.x - fr / o.aspect * 0.9, face.y - fr, face.x + fr / o.aspect * 0.9, face.y + fr * 0.9) : null;
    const shL = pr('shoulderL'), shR = pr('shoulderR'), hL = pr('hipL'), hR = pr('hipR');
    const bx0 = Math.min(shL.x, shR.x, hL.x, hR.x), bx1 = Math.max(shL.x, shR.x, hL.x, hR.x), by0 = Math.min(shL.y, shR.y), by1 = Math.max(hL.y, hR.y);
    const bodyLum = inFrame ? stats.region(bx0 + (bx1 - bx0) * 0.25, by0 + (by1 - by0) * 0.1, bx1 - (bx1 - bx0) * 0.25, by1 - (by1 - by0) * 0.1) : null;
    // background: rays around the subject that land well behind it
    const subjD = Math.min(dL, dR);
    const c = pr('center');
    const rad = Math.max(0.08, headH * 1.4);
    const bg = [];
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2; const nx = c.x + Math.cos(a) * rad * 1.3 / o.aspect, ny = c.y + Math.sin(a) * rad * 1.1 - headH * 0.6;
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) continue;
      const d = raycastAt(nx, ny, true);
      if (d > subjD + 0.8) bg.push(coc(Math.min(d, 1e4)));
    }
    bg.sort((a, b) => a - b);
    const sunDir = S.sunDir;
    let backlitCos = -1;
    if (sunDir) { const v = kp.center.clone().sub(cam.position).setY(0).normalize(); backlitCos = v.dot(sunDir.clone().setY(0).normalize()); }
    // pro checks: a camera well below the eyes on a close portrait, and poles/trees growing out of the head
    const eyeMid = kp.eyeL.clone().add(kp.eyeR).multiplyScalar(0.5);
    const lowAngleHeadshot = headH > 0.14 && cam.position.y < eyeMid.y - 0.12 && G.player.pitch > 0.14;
    let merger = false;
    if (faceVisible) {
      const toHead = kp.headTop.clone().sub(cam.position); const dHead = toHead.length();
      const side = new THREE.Vector3().crossVectors(toHead.normalize(), new THREE.Vector3(0, 1, 0)).normalize();
      for (const off of [-0.12, 0, 0.12]) {
        const pt = project(kp.headTop.clone().addScaledVector(side, off).add(new THREE.Vector3(0, 0.08, 0)));
        if (!pt.inFrame) continue;
        const d = raycastAt(pt.x, pt.y, true);
        if (d > dHead + 0.3 && d < dHead + 4) merger = true;
      }
    }
    // boxes in frame coordinates for the background analysis
    const vis = ['headTop', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'toeL', 'toeR'].map(pr).filter(q => !q.behind);
    const bodyBox = vis.length ? { x0: clamp(Math.min(...vis.map(q => q.x)) - 0.02, 0, 1), x1: clamp(Math.max(...vis.map(q => q.x)) + 0.02, 0, 1), y0: clamp(top.y - 0.01, 0, 1), y1: clamp(Math.max(...vis.map(q => q.y)) + 0.01, 0, 1) } : null;
    const hw = headH * 0.42 / o.aspect;
    const headBox = face.inFrame || top.inFrame ? { x0: face.x - hw, x1: face.x + hw, y0: top.y, y1: chin.y } : null;
    const neckY = pr('neck').y;
    // silhouette mask from rays against the model alone (its proxy body), for edge-contrast measurements
    let mask = null;
    if (bodyBox) {
      const bx = { x0: Math.max(0, bodyBox.x0 - 0.04), x1: Math.min(1, bodyBox.x1 + 0.04), y0: Math.max(0, bodyBox.y0 - 0.03), y1: Math.min(1, bodyBox.y1 + 0.02) };
      const nx = 36, ny = 48, bits = new Uint8Array(nx * ny);
      const v2 = new THREE.Vector2();
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const u = bx.x0 + (i + 0.5) / nx * (bx.x1 - bx.x0), v = bx.y0 + (j + 0.5) / ny * (bx.y1 - bx.y0);
        raycaster.setFromCamera(v2.set(u * 2 - 1, -(v * 2 - 1)), cam);
        bits[j * nx + i] = raycaster.intersectObject(M.root, true).length ? 1 : 0;
      }
      mask = { box: bx, nx, ny, bits };
    }
    A.subject = {
      vis: seen, faceHidden: faceTurned && !faceVisible,
      lowAngleHeadshot, merger, bodyBox, headBox, neckY, mask,
      inFrame, faceVisible, faceLum, bodyLum, fullBody, headH, headTop: top.y, bodyH: clamp(lowest, 0, 1) - clamp(top.y, 0, 1),
      cocEye: Math.min(coc(dL), coc(dR)), eyesBlur: [total(coc(dL), motionPx), total(coc(dR), motionPx)],
      eyeBlur: total(Math.min(coc(dL), coc(dR)), motionPx), motionPx, jointCuts: [...cuts],
      anchor: faceVisible && headH > 0.06 ? { x: (eyeL.x + eyeR.x) / 2, y: (eyeL.y + eyeR.y) / 2 } : inFrame ? (face.inFrame ? face : c) : c,
      bgBlur: bg.length ? bg[Math.floor(bg.length / 2)] : 0, backlitCos,
    };
  }
  // landscape depth: worst blur over a grid of rays; the same rays count the depth layers
  let worst = 0; const layers = [0, 0, 0]; let fgInterest = 0, nearBlock = 0; const skyGrid = new Array(48).fill(false);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
    const h = raycastHit((x + 0.5) / 8, (y + 0.5) / 6, false);
    skyGrid[y * 8 + x] = h.sky || h.d > 80; // distant haze counts as sky for the distraction checks
    const d = Math.min(h.d, 1e4);
    if (y % 2 === 0 || x % 2 === 0) worst = Math.max(worst, coc(d));
    layers[d < 4 ? 0 : d < 40 ? 1 : 2]++;
    if (y >= 4 && !h.ground && !h.sky && d < 15) fgInterest++;
    if (!h.ground && !h.sky && !h.model && d < 4) nearBlock++;
  }
  A.deepBlur = Math.sqrt(worst * worst + diffPx * diffPx);
  // objects near the camera at each frame edge: soft ones frame the picture, sharp ones intrude
  const subjD = A.subject?.inFrame ? Math.min(cam.position.distanceTo(M.keypoints().eyeL), 60) : 8;
  const near = Math.max(0.3, subjD * 0.55);
  const edgeHits = {};
  for (const [side, pts] of [['left', (i) => [0.02, 0.1 + i * 0.1]], ['right', (i) => [0.98, 0.1 + i * 0.1]], ['top', (i) => [0.1 + i * 0.1, 0.02]], ['bottom', (i) => [0.1 + i * 0.1, 0.98]]]) {
    const e = { soft: 0, sharp: 0 };
    for (let i = 0; i < 9; i++) {
      const [x, y] = pts(i); const h = raycastHit(x, y, true);
      if (h.sky || h.ground || h.d > near) continue;
      if (coc(h.d) > 7) e.soft++; else e.sharp++;
    }
    edgeHits[side] = e;
  }
  // leading lines: a scene line that crosses a good part of the frame and points at the subject or POI
  let leading = null;
  const target = A.subject?.inFrame ? (A.subject.anchor || { x: 0.5, y: 0.5 }) : (A.poi || []).find(q => q.inFrame) || null;
  for (const ln of S.lines || []) {
    const pts = ln.pts.map(q => project(new THREE.Vector3(...q))).filter(q => !q.behind);
    const inF = pts.filter(q => q.x > -0.05 && q.x < 1.05 && q.y > -0.05 && q.y < 1.05);
    if (inF.length < 3) continue;
    let len = 0; for (let i = 1; i < inF.length; i++) len += Math.hypot(inF[i].x - inF[i - 1].x, (inF[i].y - inF[i - 1].y) / o.aspect);
    if (len < 0.3) continue;
    let ok = !target && len > 0.45;
    if (target) {
      let dmin = 9; for (let i = 1; i < inF.length; i++) dmin = Math.min(dmin, segDist(target, inF[i - 1], inF[i]));
      const far = inF[inF.length - 1];
      ok = dmin < 0.1 || Math.hypot(far.x - target.x, far.y - target.y) < 0.16;
    }
    if (ok) { leading = ln.name; break; }
  }
  A.bg = { edgeHits, layers: layers.filter(n => n >= 3).length, foregroundInterest: fgInterest >= 3, leading, skyGrid, nearBlock: nearBlock / 48 };
  // horizon
  if (S.horizon) {
    const fwd = new THREE.Vector3(-Math.sin(G.player.yaw), 0, -Math.cos(G.player.yaw));
    const far = cam.position.clone().addScaledVector(fwd, S.horizon.far ? 3000 : 280); far.y = S.horizon.y;
    const p = project(far); A.horizonY = p.behind ? null : p.y;
  }
  if (S.sunDir) { const sp = project(cam.position.clone().addScaledVector(S.sunDir, 1500)); A.sun = { x: sp.x, y: sp.y, inFrame: sp.inFrame, near: !sp.behind && Math.hypot(sp.x - 0.5, sp.y - 0.5) < 1.1 }; }
  A.poi = (S.poi || []).map(q => { const pos = q.pos || cam.position.clone().addScaledVector(q.dir, 1500); const p = project(pos); return { name: q.name, x: p.x, y: p.y, inFrame: p.inFrame }; });
  if (S.vehicles) {
    const a = S.vehicles(t0), b = S.vehicles(t0 + tExp);
    let best = 0;
    a.forEach((v, i) => {
      for (const zOff of [-2, 2]) {
        const p0 = project(new THREE.Vector3(v.x, 0.8, v.z + zOff)), p1 = project(new THREE.Vector3(b[i].x, 0.8, b[i].z + zOff));
        if (p0.behind && p1.behind) continue;
        const cl = (p) => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) });
        if (!p0.inFrame && !p1.inFrame) continue;
        const q0 = cl(p0), q1 = cl(p1);
        best = Math.max(best, Math.hypot(q1.x - q0.x, (q1.y - q0.y) / o.aspect));
      }
    });
    A.trail = best;
  }
  A.skyLum = stats.region(0, 0, 1, 0.3);
  const ref = G.level?.ref;
  if (ref) {
    const { f: sf, vec } = extractFeatures(cropLike(shot, ref));
    const sub = A.subject, tgt = ref.person ? toFrame(ref, o.aspect, ref.eye) : null;
    A.ref = {
      like: likeness(vec, ref.f), toneD: sf.bright - ref.bright, warmD: sf.warmth - ref.warmth,
      eyeD: tgt && sub?.inFrame && sub.anchor ? Math.hypot(sub.anchor.x - tgt.x, sub.anchor.y - tgt.y) : 9,
      headTarget: ref.person ? ref.headFrac * (ref.aspect <= o.aspect ? 1 : o.aspect / ref.aspect) : null,
      horizonD: ref.hy != null && A.horizonY != null ? Math.abs(A.horizonY - toFrame(ref, o.aspect, { x: 0.5, y: ref.hy }).y) : null,
      blurTarget: refBlurTarget(ref),
    };
  }
  return A;
}
// background blur the reference implies, worked out for the guessed lens at the guessed distance
function refBlurTarget(ref) {
  const s = { ...defaultSettings('canon'), ...recipeSettings(ref, 'canon', 1.5) }, o = optics(s);
  s.focusDist = ref.D;
  return cocOf(s, o, Math.max(o.nMin, s.N))(G.scene?.backdropDist ?? 40);
}

// ------------------------------------------------------------------ result
function showResult(entry, { onTry } = {}) {
  const { R, A } = entry;
  const L = entry.level;
  const ai = !!entry.recipe;
  const stars = el('span', { class: 'stars' }); for (let k = 0; k < 3; k++) stars.append(el('span', { class: k < R.stars ? '' : 'off', text: '★' }));
  const bars = el('div', { class: 'bars' }, ...R.parts.map(p => {
    const pct = Math.round(p.s * 100);
    return el('div', { class: 'bar' },
      el('b', { text: p.name }), el('span', { class: 'mono', text: `${Math.round(p.s * p.max)}/${p.max}` }),
      el('div', { class: 'track' }, el('i', { class: pct >= 75 ? '' : pct >= 45 ? 'mid' : 'low', style: { width: pct + '%' } })),
      el('p', { text: p.notes.join(' ') }));
  }));
  const checks = R.checks.length ? el('div', {}, el('div', { class: 'lbl', style: { marginBottom: '6px' }, text: 'Nhiệm vụ' }), el('ul', { class: 'checks' }, ...R.checks.map(c => el('li', { class: c.ok ? 'ok' : 'no' }, el('span', { class: 'm', text: c.ok ? '✓' : '✗' }), el('span', {}, c.text, el('span', { class: 'muted', text: ' · ' + c.detail })))))) : null;
  const aiBox = el('div', { class: 'ai-box' },
    el('div', { class: 'row' }, el('b', { text: 'Gu AI (học trên máy)' }), el('span', { class: 'mono', text: R.ai ? R.ai.score + '/100' : 'chưa học' })),
    el('div', { class: 'txt', text: R.ai ? (R.ai.advice.length ? R.ai.advice.join('\n') : 'Ảnh này rất giống bộ ảnh mẫu bạn đã dạy.') : `Dạy AI ít nhất 3 ảnh ${learnerKind() === 'landscape' ? 'phong cảnh' : 'chân dung'} bạn thích trong Phòng AI để có điểm Gu AI (chiếm 15% tổng điểm).` }),
    el('div', { class: 'row' }, el('span', { class: 'note', text: 'Thích tấm này? Thêm vào bộ học để AI hiểu gu của bạn.' }),
      el('button', { class: 'btn small', onclick: (e) => { addShotToLearner(entry); e.target.disabled = true; e.target.textContent = 'Đã thêm'; }, text: 'Thêm vào bộ học' })));
  const content = el('div', { class: 'result' },
    el('div', {}, el('img', { src: entry.url, alt: ai ? 'Ảnh mẫu AI chụp' : 'Ảnh vừa chụp' }), el('div', { class: 'exif', text: entry.exif }),
      L.ref && L.refUrl ? el('div', { class: 'ref-cmp' }, el('img', { src: L.refUrl, alt: 'Ảnh gốc' }),
        el('div', { class: 'exif', text: `Ảnh gốc${A?.ref ? ` · ảnh trên giống ${A.ref.like}%` : ''}` })) : null),
    el('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 } },
      el('div', { class: 'scorebig' }, el('span', { class: 'n', text: String(R.total) }), el('div', {}, stars, el('div', { class: 'muted', text: R.penalty ? `Điểm gốc ${R.base} − ${R.penalty} do mở gợi ý` : `Mốc sao: ${STAR_AT.join(' / ')}` }))),
      checks, bars, A ? coachBox(entry) : null, aiBox,
      el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px', justifyContent: 'flex-start' } },
        ai ? el('button', { class: 'btn primary', onclick: () => { m.close(); onTry?.(); }, text: 'Thử góc này' }) : el('button', { class: 'btn primary', onclick: () => m.close(), text: 'Chụp tiếp' }),
        el('button', { class: 'btn', onclick: () => downloadShot(entry), text: 'Lưu ảnh' }),
        ai ? el('button', { class: 'btn', onclick: () => m.close(), text: 'Quay lại' }) : null,
        !ai && nextLevel(L) && R.stars >= 1 ? el('button', { class: 'btn', onclick: () => { m.close(); startLevel(nextLevel(L).id); }, text: 'Màn tiếp theo →' }) : null)));
  const m = modal(`${L.free ? 'Chụp tự do' : L.title}${ai ? ' · Ảnh mẫu AI' : ''} · ${R.total} điểm`, content);
  void A;
}
function coachBox(entry) {
  const tips = coachTips(entry.R, entry.A, entry.level, G.dev);
  if (!tips.length) return null;
  return el('div', { class: 'ai-box' }, el('b', { text: 'Mẹo từ nhiếp ảnh gia cho tấm này' }),
    el('div', { class: 'tip-list' }, ...tips.map(t => el('div', { class: 'tip' }, el('p', { text: t.t }), el('a', { href: t.src, target: '_blank', rel: 'noopener', text: 'Nguồn: ' + new URL(t.src).hostname.replace('www.', '') })))));
}
function nextLevel(L) { if (L.free || L.ref) return null; const list = LEVELS.filter(x => x.cat === L.cat); return list[list.indexOf(L) + 1] || null; }
async function addShotToLearner(entry) {
  const src = entry.canvas || await new Promise((ok, fail) => { const im = new Image(); im.onload = () => ok(im); im.onerror = fail; im.src = entry.url; });
  const f = extractFeatures(src);
  const withModel = entry.A ? !!entry.A.subject : entry.level.cat !== 'landscape' && !!entry.recipe?.pose;
  const kind = (entry.level.cat === 'landscape' || !withModel) ? 'landscape' : 'aesthetic';
  save(d => { d.learners[kind].push({ f: f.vec, thumb: thumbOf(src), src: entry.recipe ? 'ai' : 'shot', at: Date.now() }); if (d.learners[kind].length > 60) d.learners[kind].shift(); });
  toast(`Đã thêm vào bộ học ${kind === 'landscape' ? 'phong cảnh' : 'ảnh đẹp'}.`);
}
async function downloadShot(entry) {
  const name = `phoi-sang-${(entry.level || G.level).id}-${entry.R.total}${entry.recipe ? '-ai' : ''}.jpg`;
  const blob = entry.blob || (entry.canvas ? await new Promise(r => entry.canvas.toBlob(r, 'image/jpeg', 0.94)) : await fetch(entry.url).then(r => r.blob()));
  const dl = await (window.claude?.use?.('downloads') ?? Promise.resolve(null)).catch(() => null);
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); toast('Đã lưu ảnh.'); }
    catch (e) { if (e.code !== 'declined') toast('Không lưu được ảnh ở đây. Bạn có thể nhấn giữ hoặc chuột phải vào ảnh để lưu.'); }
    return;
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
}

// ------------------------------------------------------------------ hints, objectives, gallery, help
function updateHintCost() { const used = G.attempt.opened?.reduce((a, i) => a + HINT_COST[i], 0) || 0; $('sh-hint-cost').textContent = used ? `−${used}` : ''; }
function updateCount() { $('sh-count').textContent = String(G.attempt.shots?.length || 0); }
function showHints() {
  const L = G.level;
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
    el('p', { class: 'muted', style: { margin: 0 }, text: 'Mỗi gợi ý mở ra sẽ trừ điểm cho mọi tấm chụp tiếp theo trong lượt chơi này. Gợi ý sau chi tiết hơn và trừ nhiều hơn.' }));
  const render = () => {
    wrap.querySelectorAll('.hint-card').forEach(n => n.remove());
    L.hints.forEach((h, i) => {
      const open = G.attempt.opened.includes(i);
      wrap.append(el('div', { class: 'hint-card' + (open ? ' open' : '') },
        el('div', { class: 'row' }, el('b', { text: `Gợi ý ${i + 1}` }), el('span', { class: 'mono', style: { color: 'var(--bad)' }, text: `−${HINT_COST[i]} điểm` })),
        open ? el('div', { text: h }) : el('button', { class: 'btn small', onclick: () => { G.attempt.opened.push(i); updateHintCost(); render(); }, text: `Mở gợi ý (−${HINT_COST[i]})` })));
    });
    const open = G.attempt.opened.includes(SPOT_HINT);
    const card = el('div', { class: 'hint-card' + (open ? ' open' : '') },
      el('div', { class: 'row' }, el('b', { text: 'Bản đồ góc chụp đẹp' }), el('span', { class: 'mono', style: { color: 'var(--bad)' }, text: `−${HINT_COST[SPOT_HINT]} điểm` })),
      el('div', { class: 'note', text: 'Hiện mọi vị trí đứng, tầm máy và hướng chụp cho điểm cao trong cảnh 3D, kèm cài đặt gợi ý và nút đi tới.' }));
    if (!open) card.append(el('button', { class: 'btn small', onclick: () => { G.attempt.opened.push(SPOT_HINT); updateHintCost(); render(); }, text: `Mở bản đồ (−${HINT_COST[SPOT_HINT]})` }));
    else card.append(spotPanel(() => m.close()));
    wrap.append(card);
  };
  render();
  const m = modal('Gợi ý khi bí', wrap, { wide: G.attempt.opened.includes(SPOT_HINT) });
}

function clearMarkers() { if (G.markers) { G.markers.parent?.remove(G.markers); G.markers.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); }); G.markers = null; } }
// Fast ray test for the spot search: terrain is checked against the height function,
// only props (trees, benches, buildings, the model) go through the mesh raycaster.
let spotObjs = null;
function spotRaycast(origin, dir, excludeModel) {
  const S = G.scene;
  if (!spotObjs || spotObjs.scene !== S) spotObjs = { scene: S, list: S.raycast.filter(o => !o.userData.terrain) };
  raycaster.set(origin, dir); raycaster.far = 400;
  const objs = [...spotObjs.list];
  if (!excludeModel && G.model?.root.visible) objs.push(G.model.root);
  const hit = raycaster.intersectObjects(objs, true).find(h => !h.object.material?.transparent);
  raycaster.far = Infinity;
  let best = hit ? hit.distance : 2000;
  if (S.raycast.some(o => o.userData.terrain)) {
    let t = 0.3;
    while (t < Math.min(best, 400)) {
      const x = origin.x + dir.x * t, y = origin.y + dir.y * t, z = origin.z + dir.z * t;
      if (y < S.groundAt(x, z) - 0.02) { best = t; break; }
      t += t < 10 ? 0.25 : t < 60 ? 1 : 4;
    }
  }
  return best;
}
function spotPanel(closeModal) {
  updateCamera();
  const spots = computeSpots({ level: G.level, scene: G.scene, model: G.model, spot: G.modelState.spot.clone(), raycast: spotRaycast, dev: G.dev });
  clearMarkers();
  if (spots.length) { G.markers = buildMarkers(spots, G.scene); G.scene.scene.add(G.markers); }
  const box = el('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0,260px) minmax(0,1fr)', gap: '14px', alignItems: 'start' } });
  const map = el('canvas', { width: 520, height: 520, style: { width: '100%', maxWidth: '260px', borderRadius: '6px', border: '1px solid var(--line)' } });
  const subj = G.model?.root.visible ? G.modelState.spot : null;
  drawSpotMap(map, { spots, subject: subj, sunDir: G.scene.sunDir, player: G.player.pos, playerYaw: G.player.yaw, facing: G.model?.root.visible ? G.model.root.rotation.y : null });
  const list = el('div', { class: 'list' },
    el('p', { class: 'note', style: { margin: 0 }, text: 'Ảnh đẹp không có một đáp án duy nhất. Mỗi vị trí dưới đây là một cách chụp khác nhau; vị trí có nhãn "Đạt nhiệm vụ" đáp ứng yêu cầu của màn này, các vị trí khác vẫn cho ảnh đẹp theo kiểu riêng.' }));
  if (!spots.length) list.append(el('p', { class: 'muted', text: 'Không tìm được vị trí phù hợp quanh chỗ mẫu đang đứng. Thử đặt mẫu ra chỗ thoáng hơn (phím M) rồi mở lại.' }));
  for (const sp of spots) {
    list.append(el('div', { class: 'item', style: { flexDirection: 'column', alignItems: 'stretch', gap: '6px' } },
      el('div', { class: 'row' }, el('b', { text: `${sp.label} · ${sp.name}` }), el('span', { class: 'chip' + (sp.fits ? ' on' : ''), text: sp.fits ? 'Đạt nhiệm vụ' : 'Kiểu khác' })),
      el('div', { class: 'mono', style: { fontSize: '12px', color: 'var(--cyan)' }, text: G.dev === 'canon' ? sp.canon : sp.iphone }),
      el('ul', { class: 'objectives' }, ...sp.why.filter(Boolean).map(t => el('li', { text: t }))),
      el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px' } },
        el('button', { class: 'btn small primary', onclick: () => { goToSpot(sp); closeModal(); }, text: `Đến vị trí ${sp.label}` }),
        sp.apply ? el('button', { class: 'btn small', onclick: () => { Object.assign(st(), sp.apply[G.dev]); persistSettings(); goToSpot(sp); closeModal(); toast('Đã áp dụng cài đặt gợi ý và đứng vào vị trí.'); }, text: 'Áp dụng cài đặt + đến vị trí' }) : null)));
  }
  box.append(el('div', {}, map, el('p', { class: 'note', text: 'Chấm vàng: vị trí đặt máy, quạt sáng là hướng chụp. Trong cảnh 3D mỗi vị trí có cột sáng và nhãn chữ.' })), list);
  return el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, box,
    el('div', { class: 'row', style: { justifyContent: 'flex-start' } }, tog('Hiện cột đánh dấu trong cảnh', G.markers?.visible !== false, (e) => { if (G.markers) { G.markers.visible = !G.markers.visible; e.currentTarget.setAttribute('aria-pressed', String(G.markers.visible)); } })));
}
function goToSpot(sp) {
  const p = G.player;
  p.pos.set(sp.pos.x, 0, sp.pos.z); p.height = sp.height; p.roll = 0;
  p.tripod = !!sp.tripod;
  Object.assign(p, spotAim(sp, optics(st())));
  updateCamera(); buildPanel();
  vfMsg(`Vị trí ${sp.label} · tầm máy ${HEIGHT_NAMES[sp.height].toLowerCase()}${p.tripod ? ' · chân máy' : ''}`, 2200);
  if (G.model?.root.visible) setTimeout(() => { const f = faceScreen(); if (f) focusAt(f.x, f.y, false); }, 400);
}
// yaw/pitch from a spot that frame the subject where its style wants it: on a third with room in front of
// the face, centred, small and low, or (landscapes) with the horizon on a chosen line
function spotAim(sp, o) {
  const eye = new THREE.Vector3(sp.pos.x, G.scene.groundAt(sp.pos.x, sp.pos.z) + HEIGHTS[sp.height].eye, sp.pos.z);
  const d = sp.aim.clone().sub(eye);
  const yaw0 = Math.atan2(-d.x, -d.z), pitch0 = Math.atan2(d.y, Math.hypot(d.x, d.z));
  const vf = verticalFov(o) * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * o.aspect);
  if (sp.horizonV != null && G.scene.horizon) {
    const h = G.scene.horizon, a = Math.atan2(h.y - eye.y, h.far ? 3000 : 280);
    return { yaw: yaw0, pitch: a - Math.atan((0.5 - sp.horizonV) * 2 * Math.tan(vf / 2)) };
  }
  let sideLeft = true;
  if (G.model?.root.visible) {
    const ry = G.model.root.rotation.y;
    const right = new THREE.Vector3(Math.cos(yaw0), 0, -Math.sin(yaw0));
    sideLeft = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)).dot(right) >= -0.05;
  }
  const third = sideLeft ? 1 / 3 : 2 / 3;
  const target = { thirds: [third, 1 / 3], center: [0.5, 0.38], 'thirds-body': [third, 0.5], env: [third, 0.6], poi: [sp.poiX ?? third, 0.4] }[sp.place] || [0.5, 0.5];
  return { yaw: yaw0 - Math.atan((0.5 - target[0]) * 2 * Math.tan(hf / 2)), pitch: pitch0 - Math.atan((0.5 - target[1]) * 2 * Math.tan(vf / 2)) };
}
// ------------------------------------------------------------------ AI sample shots
// The game plays photographer: each try picks a pose, one of the good spots and a settings variant,
// meters, focuses and shoots through the same pipeline and judge as the player; the best frames are kept.
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function walkableAt(x, z) {
  const b = G.scene.bounds;
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && (!G.scene.walkable || G.scene.walkable(x, z));
}
function aiRecipe(i, dev, ctx) {
  const L = G.level, S = G.scene, M = G.model;
  if (L.ref) return refRecipe(dev, i);
  const r = { dev, time: ctx.time0 + Math.random() * 40, yawJ: 0, pose: null };
  if (!ctx.portrait) {
    const spots = ctx.spots ||= computeSpots({ level: L, scene: S, model: M, spot: G.modelState.spot.clone(), raycast: spotRaycast, dev });
    if (!spots.length) return null;
    const sp = spots[(ctx.start + i) % spots.length];
    // stand near the authored viewpoint wherever nothing (a boulder, a trunk) sits between the camera and its subject
    const clear = (q) => {
      const eye = new THREE.Vector3(q.x, S.groundAt(q.x, q.z) + HEIGHTS[sp.height].eye, q.z), d = sp.aim.clone().sub(eye), len = d.length();
      return spotRaycast(eye, d.normalize(), true) > Math.min(len * 0.8, 60);
    };
    let pos = null;
    for (let k = 0; k < 12 && !pos; k++) {
      const rad = 0.6 + k * 0.45, a = Math.random() * Math.PI * 2, q = sp.pos.clone().add(new THREE.Vector3(Math.cos(a) * rad, 0, Math.sin(a) * rad));
      if (walkableAt(q.x, q.z) && clear(q)) pos = q;
    }
    if (!pos) return null;
    const thirds = S.horizon && L.objectives.some(o => o.id === 'horizonThirds');
    return { ...r, settings: { ...defaultSettings(dev), ...choose(sp.choices?.[dev]) }, pos, height: sp.height, aim: sp.aim, place: sp.place, poiX: sp.poiX == null ? null : pick([1 / 3, 2 / 3]),
      horizonV: thirds ? pick([0.63, 0.65, 0.67, 0.69]) : null, jitter: { yaw: (Math.random() - 0.5) * 0.1, pitch: thirds ? 0 : (Math.random() - 0.5) * 0.05 },
      tripod: sp.tripod, style: sp.style, title: sp.title, why: sp.why, fits: true };
  }
  if (L.walking && S.walk) {
    // catch a stride: stand off her line of travel at full-body distance
    updateCamera(); S.update(r.time, cam); modelTick(r.time, 0);
    const w = S.walk(r.time);
    const fwd = new THREE.Vector3(Math.sin(w.yaw), 0, Math.cos(w.yaw));
    const settings = settingsFor(dev, 'walk', defaultSettings(dev));
    const d = 2.15 * optics(settings).eq / 24 + 0.6;
    const kp = M.keypoints();
    for (let k = 0; k < 10; k++) {
      const pos = w.pos.clone().addScaledVector(fwd.clone().applyAxisAngle(Y_AXIS, walkAngle()), d);
      if (!walkableAt(pos.x, pos.z)) continue;
      return { ...r, settings, pos, height: pick([0, 1]), aim: new THREE.Vector3(kp.center.x, kp.center.y - 0.35, kp.center.z), place: 'thirds-body',
        style: 'walk', title: 'Bắt bước chân, toàn thân', why: ['Đứng chéo với hướng đi để thấy cả mặt lẫn bước chân.', 'Tốc độ 1/800s trở lên và AF AI Servo để bước chân không nhòe.', 'Chừa khoảng trống phía trước hướng mẫu đang đi.'], fits: true };
    }
    return null;
  }
  // every third try keeps the level's own pose; the rest walk through poses that suit the scene
  let pose = ctx.pose0;
  if (ctx.pool.length && i % 3 !== 0) { const fresh = ctx.pool.filter(p => !ctx.used.has(p)); pose = pick(fresh.length ? fresh : ctx.pool); }
  ctx.used.add(pose);
  // every pose starts from where she stood when the batch began: a seated pose moves her onto the seat, and a
  // standing one tried after it would otherwise be shot from spots worked out for her old place, aimed at nobody
  if (G.modelState.poseId !== pose) { G.modelState.spot.copy(ctx.spot0); applyPose(pose, true); }
  let spots = ctx.spotCache.get(pose);
  if (!spots) {
    updateCamera(); S.update(r.time, cam); modelTick(r.time, 0);
    spots = computeSpots({ level: L, scene: S, model: M, spot: G.modelState.spot.clone(), raycast: spotRaycast, dev });
    ctx.spotCache.set(pose, spots);
  }
  if (!spots.length) return null;
  const fits = spots.filter(sp => sp.fits);
  const kp = M.keypoints(), c = G.modelState.spot;
  // the whole figure must stay in clear view: orbiting can put a lamp post or a trunk in front of her
  const sees = (sp, q) => {
    const eye = new THREE.Vector3(q.x, S.groundAt(q.x, q.z) + HEIGHTS[sp.height].eye, q.z);
    return ['center', 'shoulderL', 'shoulderR', ...(sp.style === 'foreground' ? [] : ['hipL', 'hipR', 'kneeL', 'kneeR'])].every(k => {
      if (!kp[k]) return true;
      const d = kp[k].clone().sub(eye), len = d.length();
      return spotRaycast(eye, d.normalize(), true) > len - 0.25;
    });
  };
  // nor a lamp post standing in the picture nearer than she is: too thin for the rays, so its line is checked
  // against the lens's field of view (the wider, landscape one)
  const poles = ctx.poles ||= (() => { const out = []; S.scene.traverse(o => { if (o.userData.pole && o.visible) out.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld)); }); return out; })();
  const poleClear = (q, settings) => {
    if (!poles.length) return true;
    const half = Math.atan(18 / optics(settings).eq), to = new THREE.Vector2(c.x - q.x, c.z - q.z), dm = to.length();
    return poles.every(pp => { const v = new THREE.Vector2(pp.x - q.x, pp.z - q.z), d = v.length(); if (d >= dm - 0.5 || d < 1e-3) return true; return Math.abs(Math.atan2(to.x * v.y - to.y * v.x, to.dot(v))) > half + Math.atan(0.25 / d); });
  };
  let sp = null, pos = null, settings = null;
  for (let k = 0; k < 4 && !pos; k++) {
    sp = pick(fits.length && Math.random() < 0.75 ? fits : spots);
    settings = settingsFor(dev, sp.style, { ...defaultSettings(dev), ...sp.apply[dev] });
    const ok = (q) => sees(sp, q) && (sp.style === 'foreground' || poleClear(q, settings));
    // orbit the spot a little around the model and step in or out
    for (let j = 0; j < 8 && !pos; j++) {
      // (wider, and nearer her, once the first few are blocked: a step closer puts a post or a bush behind the lens)
      const v = sp.pos.clone().sub(c).setY(0).applyAxisAngle(Y_AXIS, (Math.random() - 0.5) * (j < 4 ? 0.5 : 0.9)).multiplyScalar(j < 4 ? 0.92 + Math.random() * 0.2 : 0.72 + Math.random() * 0.3);
      const q = new THREE.Vector3(c.x + v.x, 0, c.z + v.z);
      if (walkableAt(q.x, q.z) && ok(q)) pos = q;
    }
    if (!pos && ok(sp.pos)) pos = sp.pos.clone();
  }
  if (!pos) return null;
  const place = sp.place === 'thirds' && sp.framing !== 'env' && Math.random() < 0.2 ? 'center' : sp.place;
  return { ...r, settings, pos, height: sp.height, aim: sp.aim.clone(), place,
    pose, poseName: allPoses().find(p => p.id === pose)?.name, yawJ: (Math.random() - 0.5) * 0.4, style: sp.style, title: sp.title, why: sp.why, fits: sp.fits };
}
// How the AI thinks the reference was taken, as a recipe; later tries vary it a little.
function refRecipe(dev, i = 0) {
  const e = G.level.ref, j = i ? 1 : 0, rnd = () => (Math.random() - 0.5) * j;
  const s = { ...defaultSettings(dev), ...recipeSettings(e, dev, DEVICES[dev].aspect) };
  if (j && dev === 'canon' && s.lens !== 'nifty') s.focal = Math.round(s.focal * (1 + rnd() * 0.16));
  if (j && dev === 'canon' && s.lens === 'nifty') s.N = pick([s.N, 1.8, 2.8]);
  return { dev, settings: s, pos: { x: rnd() * 0.3, z: rnd() * 0.3 }, height: e.k, yaw: rnd() * 0.03, pitch: e.pitch + rnd() * 0.02, explicit: true, tripod: false,
    time: G.time + Math.random() * 20, pose: null, yawJ: 0, style: 'ref', title: 'Chụp lại theo cách AI đoán', why: e.lines.slice(1, 3), fits: true };
}
// focus distance that keeps the nearest and farthest things in frame sharpest
function deepFocus(s, o, N) {
  const ds = [];
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) ds.push(Math.min(raycastHit((x + 0.5) / 8, (y + 0.5) / 6).d, 1e4));
  let best = 8, worst = Infinity;
  for (const fd of [1.5, 2, 3, 4, 6, 8, 12, 20, 40, 80, 150, 300, 1000]) {
    const c = cocOf({ ...s, focusDist: fd }, o, N), w = Math.max(...ds.map(c));
    if (w < worst - 1e-6) { worst = w; best = fd; }
  }
  return best;
}
async function aiShoot(r, width) {
  const S = G.scene, M = G.model, s = { ...r.settings }, o = optics(s), p = G.player;
  p.pos.set(r.pos.x, 0, r.pos.z); p.height = r.height; p.roll = 0; p.tripod = !!r.tripod;
  G.time = r.time;
  if (r.pose) G.modelState.yawOffset = (allPoses().find(x => x.id === r.pose)?.yawOffset || 0) * Math.PI / 180 + r.yawJ;
  cam.fov = verticalFov(o); cam.aspect = o.aspect; cam.updateProjectionMatrix();
  if (r.explicit) { p.yaw = r.yaw; p.pitch = r.pitch; }
  else {
    // turn to the aim so the model faces the camera, then frame the way the spot's style wants
    const eye = new THREE.Vector3(r.pos.x, S.groundAt(r.pos.x, r.pos.z) + HEIGHTS[r.height].eye, r.pos.z), d = r.aim.clone().sub(eye);
    p.yaw = Math.atan2(-d.x, -d.z); p.pitch = 0;
    updateCamera(); S.update(G.time, cam); modelTick(G.time, 0);
    Object.assign(p, spotAim(r, o));
    if (r.jitter) { p.yaw += r.jitter.yaw; p.pitch += r.jitter.pitch; }
  }
  updateCamera(); S.update(G.time, cam); modelTick(G.time, 0);
  // look before shooting: leaves or a post across her face or most of her body means another spot
  if (M?.root.visible) {
    const k = M.keypoints(), top = project(k.headTop), chin = project(k.chin), fc = project(k.face), hw = Math.abs(chin.y - top.y) * 0.42 / o.aspect;
    const v = subjectVisibility({ x0: fc.x - hw, x1: fc.x + hw, y0: top.y, y1: chin.y });
    // and she has to be in the picture: a frame aimed where she is not would pass the two checks above
    if (!v.faceInFrame || v.face < 0.85 || v.body < ({ foreground: 0.45, walk: 0.85 }[r.style] ?? 0.65)) return null;
  }
  // nor with a softbox, a wall or a boulder right in front of the lens filling part of the frame
  // (plants low in the frame are a soft foreground, so the bottom row does not count)
  // and, unless the frame is meant to look through something, nothing standing between her and the lens: a lamp
  // post or a trunk nearer than she is turns into a dark blurred band across the picture
  const dSubj = M?.root.visible ? cam.position.distanceTo(M.keypoints().center) : Infinity;
  let near = 0, front = 0;
  for (let y = 0; y < 3; y++) for (let x = 0; x < 8; x++) {
    const h = raycastHit((x + 0.5) / 8, (y + 0.5) / 4);
    if (h.sky || h.ground || h.model) continue;
    if (h.d < 2.5) near++;
    if (h.d < dSubj - 0.5) front++;
  }
  if (near >= 4 || (r.style !== 'foreground' && front >= 2)) return null;
  // a lamp post is thinner than the gaps between those rays: its own line is checked against the frame
  if (r.style !== 'foreground') {
    let pole = false;
    S.scene.traverse(o => {
      if (pole || !o.userData.pole || !o.visible) return;
      const a = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), b = a.clone().add(new THREE.Vector3(0, o.userData.pole, 0));
      for (let t = 0.05; t < 1 && !pole; t += 0.15) {
        const q = a.clone().lerp(b, t); if (q.distanceTo(cam.position) >= dSubj - 0.5) continue;
        const n = q.project(cam); pole = n.z > -1 && n.z < 1 && Math.abs(n.x) < 1.02 && Math.abs(n.y) < 1;
      }
    });
    if (pole) return null;
  }
  // meter (the AI locks exposure on the face for spot metering, then recomposes) and focus
  pipe.renderLive(S.scene, cam, baseP(s, o, { evCam: S.sceneEV, N: o.nMin, t: 1 / 125, iso: 100 }, 5200), vfSize.w, vfSize.h);
  const f = faceScreen();
  const spotM = s.dev === 'canon' && (s.meter === 'spot' || s.meter === 'partial');
  const mr = meterRead(pipe.readMeter(), s, spotM && f ? f : { x: 0.5, y: 0.5 }, f, false, null);
  const ex = resolveExposure(s, o, mr.ev, { tripod: p.tripod });
  const kp = M?.root.visible ? M.keypoints() : null;
  s.focusDist = Math.max(o.minFocus, f ? eyeDistance(f.kp) : kp ? cam.position.distanceTo(kp.center) : deepFocus(s, o, ex.N));
  const K = wbOf(s, mr.k ?? S.kelvin);
  const P = baseP(s, o, ex, K);
  const tExp = s.dev === 'iphone' && s.mode === 'night' ? ex.nightT : s.dev === 'iphone' && s.liveLong ? 2.0 : ex.t;
  const omega = shakeRate(s, o, p.tripod);
  const { n, shakePx, t0, poseFrame } = exposureFrames(o, tExp, omega, 120);
  const cw = o.aspect >= 1 ? width : Math.round(width * o.aspect);
  const shot = await pipe.capture(S.scene, cam, P, cw, Math.round(cw / o.aspect), n, poseFrame, null);
  poseFrame(-1, n);
  const A = analyse(shot, { s, o, ex, K, tExp, omega, shakePx, t0, P });
  const learner = learnerFor();
  let taste = null;
  if (learner.n >= 3) { taste = learner.score(extractFeatures(shot).vec); if (taste) taste.kind = learnerKind(); }
  const R = judge(G.level, A, { taste, penalty: 0 });
  const recipe = { dev: s.dev, settings: s, pos: { x: p.pos.x, z: p.pos.z }, height: p.height, yaw: p.yaw, pitch: p.pitch, tripod: p.tripod, time: r.time,
    pose: r.pose, poseName: r.poseName || null, yawJ: r.yawJ, style: r.style, title: r.title, why: r.why, fits: r.fits };
  return { id: Date.now() + Math.floor(Math.random() * 1e4), level: G.level, R, A, canvas: shot, exif: exifLine(s, o, ex, tExp), recipe };
}
async function aiBatch({ tries = BATCH.tries, keep = BATCH.keep, dev = G.dev, width = 1440, onProgress } = {}) {
  if (G.busy || G.screen !== 'shoot') return [];
  const L = G.level, M = G.model, ms = G.modelState, pl = G.player;
  const saved = { pos: pl.pos.clone(), yaw: pl.yaw, pitch: pl.pitch, roll: pl.roll, height: pl.height, tripod: pl.tripod, time: G.time, pose: ms.poseId, yawOffset: ms.yawOffset, spot: ms.spot.clone() };
  const portrait = !!(M && M.root.visible);
  const ctx = { portrait, time0: G.time, pose0: ms.poseId, spot0: ms.spot.clone(), pool: portrait ? posePool(L, G.scene, allPoses()) : [], used: new Set(), spotCache: new Map(), start: Math.floor(Math.random() * 6) };
  G.busy = true;
  const markers = G.markers?.visible;
  if (G.markers) G.markers.visible = false;
  const out = [];
  try {
    // a try that finds the model hidden is skipped before the shutter, so allow a few spare tries
    for (let i = 0; i < tries * 3 && out.length < tries; i++) {
      const r = aiRecipe(i, dev, ctx);
      onProgress?.(out.length, tries, r);
      await new Promise(requestAnimationFrame);
      if (!r) continue;
      try { const e = await aiShoot(r, width); if (e) out.push(e); } catch (e) { console.warn('AI shot', e); }
    }
  } finally {
    Object.assign(pl, { yaw: saved.yaw, pitch: saved.pitch, roll: saved.roll, height: saved.height, tripod: saved.tripod }); pl.pos.copy(saved.pos);
    G.time = saved.time;
    if (portrait && ms.poseId !== saved.pose) applyPose(saved.pose, true);
    ms.yawOffset = saved.yawOffset; ms.spot.copy(saved.spot);
    if (G.markers) G.markers.visible = markers;
    updateCamera(); G.scene.update(G.time, cam); modelTick(G.time, 0);
    renderer.setSize(vfSize.w, vfSize.h, false);
    G.busy = false;
  }
  const best = pickBest(out, keep);
  for (const e of best) e.url = e.canvas.toDataURL('image/jpeg', 0.9);
  return best;
}
// Step into an AI frame: same place, height, framing, pose and settings. Counts as opening the spot map.
function useRecipe(r) {
  if (!G.attempt.opened.includes(SPOT_HINT)) { G.attempt.opened.push(SPOT_HINT); updateHintCost(); }
  if (r.dev !== G.dev) { G.dev = r.dev; layoutVF(); }
  Object.assign(st(), { vertical: false }, r.settings); persistSettings(); layoutVF();
  if (r.pose && G.model?.root.visible && !G.modelState.walking) { applyPose(r.pose, true); G.modelState.yawOffset += r.yawJ || 0; }
  if (G.modelState.walking) G.time = r.time;
  const p = G.player;
  p.pos.set(r.pos.x, 0, r.pos.z); p.height = r.height; p.roll = 0; p.yaw = r.yaw; p.pitch = r.pitch; p.tripod = !!r.tripod;
  updateCamera(); buildPanel();
  G.af.target = st().focusDist; G.af.lock = null;
  if (G.model?.root.visible) setTimeout(() => { const f = faceScreen(); if (f) focusAt(f.x, f.y, false); }, 400);
  toast(`Đã đứng vào góc AI chụp${r.title ? ': ' + r.title : ''}. Bấm chụp để thử.`, 3200);
}

function aiCard(e, parent) {
  const R = e.R, rc = e.recipe || {};
  const used = G.attempt.opened.includes(SPOT_HINT);
  return el('div', { class: 'ai-card' },
    el('button', { class: 'ai-img', 'aria-label': 'Xem chấm điểm tấm này', onclick: () => openAIShot(e, parent) },
      el('img', { src: e.url, alt: rc.title || 'Ảnh mẫu AI', loading: 'lazy' }), el('span', { class: 'ai-score', text: `${R.total} · ${'★'.repeat(R.stars)}${'☆'.repeat(3 - R.stars)}` })),
    el('div', { class: 'ai-meta' },
      el('b', { text: rc.title || 'Ảnh mẫu' }),
      el('small', { class: 'muted', text: [rc.poseName, rc.dev === 'iphone' ? 'iPhone 15 Pro' : 'Canon 800D', e.builtIn ? 'có sẵn' : e.saved ? 'AI chụp trên máy bạn' : 'vừa chụp'].filter(Boolean).join(' · ') }),
      el('div', { class: 'exif', text: e.exif }),
      rc.why?.length ? el('ul', { class: 'ai-why' }, ...rc.why.filter(Boolean).slice(0, 2).map(t => el('li', { text: t }))) : null,
      el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '6px', flexWrap: 'wrap', marginTop: 'auto' } },
        el('button', { class: 'btn small primary', onclick: () => { parent.close(); useRecipe(rc); }, text: used ? 'Thử góc này' : `Thử góc này (−${HINT_COST[SPOT_HINT]})` }),
        el('button', { class: 'btn small', onclick: () => downloadShot(e), text: 'Lưu ảnh' }))));
}
function openAIShot(e, parent) {
  showResult({ ...e, level: e.level || G.level }, { onTry: () => { parent.close(); useRecipe(e.recipe); } });
}
function showAIShots() {
  const L = G.level;
  const grid = el('div', { class: 'ai-grid' });
  const status = el('span', { class: 'note' });
  const bar = el('i'), barText = el('span');
  const prog = el('div', { class: 'ai-prog', hidden: true }, bar, barText);
  let pool = [];
  const draw = () => {
    const set = drawSet(pool, BATCH.show);
    grid.replaceChildren(...set.map(e => aiCard(e, m)));
    if (!set.length) grid.append(el('p', { class: 'muted', text: 'Chưa có ảnh mẫu cho màn này. Nhấn "AI chụp bộ mới" để AI chụp ngay trong cảnh.' }));
  };
  const refresh = async (show = true) => {
    pool = [...await savedFor(L.id), ...await libraryFor(L.id)];
    const nb = pool.filter(e => e.builtIn).length, ns = pool.length - nb;
    status.textContent = `Kho ảnh màn này: ${nb} ảnh có sẵn${ns ? ` · ${ns} ảnh AI chụp trên máy bạn` : ''}`;
    if (show) draw();
  };
  const again = el('button', { class: 'btn', onclick: draw, text: 'Đổi bộ khác' });
  const shoot = el('button', { class: 'btn primary', text: 'AI chụp bộ mới tại đây' });
  shoot.onclick = async () => {
    again.disabled = shoot.disabled = true; prog.hidden = false;
    const list = await aiBatch({ onProgress: (i, n, r) => { bar.style.width = `${(i + 0.5) / n * 100}%`; barText.textContent = `AI đang chụp thử tấm ${i + 1}/${n}${r?.title ? ' · ' + r.title : ''}${r?.poseName ? ' · dáng ' + r.poseName.toLowerCase() : ''}`; } });
    if (list.length) { bar.style.width = '100%'; barText.textContent = 'Đang lưu ảnh vào máy…'; await saveShots(L.id, list); await refresh(false); }
    prog.hidden = true; again.disabled = shoot.disabled = false;
    if (!list.length) { toast('AI chưa chụp được tấm nào ở đây. Thử đặt mẫu ra chỗ thoáng hơn (phím M).'); return; }
    grid.replaceChildren(...list.map(e => aiCard(e, m)));
    toast(`AI đã thử ${BATCH.tries} tấm, giữ lại ${list.length} tấm điểm cao nhất và lưu trên máy bạn.`, 3200);
  };
  const content = el('div', { class: 'ai-wrap' },
    el('p', { class: 'note', style: { margin: 0 }, text: `AI đóng vai nhiếp ảnh gia trong đúng bối cảnh này: thử nhiều góc đứng, tầm máy, dáng mẫu và cài đặt máy, chấm bằng cùng thang điểm với bạn rồi giữ lại những tấm đẹp nhất. Xem ảnh và thông số thì miễn phí. Nút "Thử góc này" đưa bạn tới đúng chỗ, cài sẵn máy, tính như mở Bản đồ góc chụp (−${HINT_COST[SPOT_HINT]} điểm).` }),
    prog, grid,
    el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px', flexWrap: 'wrap' } }, again, shoot, status));
  const m = modal(`Ảnh mẫu AI · ${L.free ? 'Chụp tự do · ' + G.scene.meta.name : L.title}`, content);
  refresh().then(() => { if (!pool.length) shoot.click(); });
}
function showObjectives() {
  const L = G.level;
  const c = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
    L.ref && L.refUrl ? el('img', { class: 'ref-img', src: L.refUrl, alt: 'Ảnh gốc cần chụp lại' }) : null,
    el('p', { style: { margin: 0 }, text: L.brief }),
    L.ref ? el('details', {}, el('summary', { text: 'AI đoán ảnh gốc được chụp thế nào (xem là lộ đáp án)' }), el('ul', { class: 'objectives' }, ...L.ref.lines.map(t => el('li', { text: t })), L.ref.outfit ? el('li', { text: `Trang phục: ${L.ref.outfit.text}` }) : null, ...(L.ref.map ? describeMap(L.ref.map).map(t => el('li', { text: t })) : []))) : null,
    L.ref?.person ? el('p', { class: 'note', text: L.audited ? 'Dáng và trang phục lấy theo kết quả bạn đã duyệt cho ảnh này.' : 'Ảnh này chưa được duyệt nên mẫu đứng dáng mặc định, mặc đồ bạn đang chọn. Duyệt ở Phòng AI › Duyệt phân tích ảnh rồi mở lại màn.' }) : null,
    L.objectives.length ? el('ul', { class: 'objectives' }, ...L.objectives.map(o => el('li', { text: o.text }))) : el('p', { class: 'muted', text: 'Không có nhiệm vụ cụ thể.' }),
    el('p', { class: 'note', text: L.objectives.length ? 'Thang điểm: Nhiệm vụ 32 · Bố cục 17 · Hậu cảnh 14 · Phơi sáng 14 · Độ nét 14 · Ánh sáng & màu 9. Có bộ học AI thì Gu AI chiếm 15%.' : 'Thang điểm: Bố cục 26 · Phơi sáng 21 · Độ nét 21 · Hậu cảnh 18 · Ánh sáng & màu 14. Có bộ học AI thì Gu AI chiếm 15%.' }),
    el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px' } },
      el('button', { class: 'btn primary', onclick: () => m.close(), text: 'Bắt đầu chụp' }),
      el('button', { class: 'btn', onclick: () => { m.close(); showAIShots(); }, text: L.ref ? 'Xem AI chụp lại' : 'Xem ảnh mẫu AI' }),
      L.ref ? el('button', { class: 'btn', onclick: () => { m.close(); useRecipe(refRecipe(G.dev, 0)); }, text: `Đứng vào chỗ AI đoán (−${HINT_COST[SPOT_HINT]})` }) : null));
  const m = modal(L.free ? 'Chụp tự do' : L.title, c, { wide: !!L.ref });
}
function showGallery() {
  if (!G.gallery.length) { toast('Chưa có ảnh nào. Nhấn Space hoặc nút chụp.'); return; }
  const grid = el('div', { class: 'thumbs', style: { gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: '10px' } },
    ...G.gallery.map(e => el('button', { class: 'item', style: { flexDirection: 'column', alignItems: 'stretch', padding: '6px' }, onclick: () => { m.close(); showResult(e); } },
      el('img', { src: e.url, alt: '', style: { width: '100%', borderRadius: '3px' } }),
      el('div', { class: 'row' }, el('small', { class: 'muted', text: e.level.free ? 'Tự do' : e.level.title }), el('b', { class: 'mono', text: String(e.R.total) })))));
  const m = modal('Ảnh đã chụp', grid);
}
function showHelp() {
  const k = (a, b) => [el('span', {}, ...a.map(x => el('kbd', { text: x })).flatMap((n, i) => i ? [' ', n] : [n])), el('span', { text: b })];
  const c = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    el('div', { class: 'keys' },
      ...k(['W', 'A', 'S', 'D'], 'Di chuyển (giữ Shift để đi nhanh)'), ...k(['Kéo chuột'], 'Xoay hướng máy · phím mũi tên cũng được'),
      ...k(['Click'], 'Chọn điểm lấy nét (iPhone: lấy nét và đo sáng)'), ...k(['Cuộn', 'Z', 'X'], 'Zoom / đổi tiêu cự'),
      ...k(['Space'], 'Bấm chụp'), ...k(['F'], 'Lấy nét lại tại điểm AF'), ...k(['Q', 'E', 'R'], 'Nghiêng máy, R để về thẳng'), ...k(['V'], 'Xoay máy: khung dọc hoặc khung ngang'),
      ...k(['C'], 'Đổi tầm máy: đứng, quỳ, sát đất'), ...k(['T'], 'Đặt / bỏ chân máy'), ...k(['G', 'L'], 'Lưới 1/3, thước cân bằng'),
      ...k(['M'], 'Di chuyển mẫu: click lên mặt đất'), ...k(['H'], 'Gợi ý khi bí (trừ điểm)')),
    el('p', { class: 'note', text: 'Mô phỏng: độ sâu trường ảnh tính bằng công thức thấu kính mỏng với kích thước cảm biến thật; tốc độ chậm làm nhòe theo rung tay và chuyển động; ISO cao tăng nhiễu; cân bằng trắng tính theo nhiệt độ màu Kelvin.' }),
    el('button', { class: 'btn primary', onclick: () => m.close(), text: 'Đã hiểu' }));
  const m = modal('Phím điều khiển', c, { wide: false });
}

// ------------------------------------------------------------------ model drawer
let drawer = null;
function closeDrawer() { drawer?.remove(); drawer = null; }
function openModelDrawer() {
  if (drawer) { closeDrawer(); return; }
  drawer = el('div', { class: 'drawer', role: 'dialog', 'aria-label': 'Mẫu và tạo dáng' });
  $('shoot').append(drawer);
  refreshModelDrawer();
}
function refreshModelDrawer() {
  if (!drawer) return;
  const ms = G.modelState;
  const sw = (m) => el('span', { class: 'sw' }, ...(m.swatch || [m.skin, m.hair.color, m.top.color, m.bottom.color]).map(c => el('i', { style: { background: c } })));
  const models = el('div', { class: 'list' }, ...allModels().map(m => el('button', { class: 'item', 'aria-pressed': String(G.model?.params.name === m.name), onclick: () => { setModel(m); G.model.root.visible = ms.visible; refreshModelDrawer(); } }, sw(m), el('span', { class: 'grow' }, el('b', { text: m.name }), el('small', { text: m.real || m.anime ? `${m.desc}` : `${m.height.toFixed(2)} m · dựng tham số · ${topName(m.top.type)}${m.custom ? ' · tạo từ ảnh' : ''}` })))));
  const poseItem = (p) => {
    const on = ms.poseId === p.id;
    return el('div', {},
      el('button', { class: 'item', style: { width: '100%' }, 'aria-pressed': String(on), onclick: () => { ms.walking = false; applyPose(p.id); } },
        el('span', { class: 'grow' }, el('b', { text: p.name }), el('small', { text: p.best || (p.custom ? 'Tư thế rút từ clip' : '') }))),
      on && p.guide?.length ? el('ul', { class: 'objectives', style: { padding: '8px 4px 4px 6px' } }, ...p.guide.map(g => el('li', { text: g }))) : null);
  };
  const all = allPoses();
  const fromPhoto = all.filter(p => p.from);
  const poses = el('div', {},
    el('div', { class: 'list' }, ...all.filter(p => !p.from).map(poseItem)),
    fromPhoto.length ? el('span', { class: 'lbl', style: { display: 'block', margin: '10px 0 4px' }, text: 'Dáng dựng từ ảnh đẹp đã duyệt' }) : null,
    fromPhoto.length ? el('div', { class: 'list' }, ...fromPhoto.map(poseItem)) : null,
    G.refPoses.length ? el('div', { class: 'lbl', text: 'Dáng học từ ảnh của bạn' }) : null,
    G.refPoses.length ? el('div', { class: 'list' }, ...G.refPoses.map(poseItem)) : null);
  const of = ms.outfit, cur = OUTFITS.find(o => o.id === of.id) || OUTFITS[0];
  const cols = of.colors || cur.colors || [];
  const wardrobe = el('div', { class: 'grp' }, el('span', { class: 'lbl', text: 'Trang phục' }),
    el('div', { class: 'list' }, ...OUTFITS.map(o => el('button', { class: 'item', 'aria-pressed': String(of.id === o.id), onclick: () => changeOutfit({ id: o.id, colors: null, hat: o.hat && of.hat === 'none' ? o.hat : of.hat }) },
      el('span', { class: 'sw' }, ...(o.colors || ['#888', '#555']).map(c => el('i', { style: { background: c } }))),
      el('span', { class: 'grow' }, el('b', { text: o.name }), el('small', { text: o.desc }))))),
    cur.colors ? el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '10px' } },
      el('label', { class: 'note' }, 'Màu chính ', el('input', { type: 'color', value: cols[0], onchange: (e) => changeOutfit({ colors: [e.target.value, cols[1]] }) })),
      el('label', { class: 'note' }, 'Màu phụ ', el('input', { type: 'color', value: cols[1], onchange: (e) => changeOutfit({ colors: [cols[0], e.target.value] }) }))) : null,
    el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Mũ, phụ kiện' }), seg(Object.entries(HATS), of.hat || 'none', (v) => changeOutfit({ hat: v }), 'Mũ')),
    el('p', { class: 'note', text: 'Mỗi bộ đồ được dựng theo một ảnh đẹp đã duyệt. Đồ được may theo khung xương nên cử động theo mọi tư thế.' }));
  const lights = G.sceneId === 'studio' ? el('div', { class: 'grp' }, el('span', { class: 'lbl', text: 'Sơ đồ đèn studio' }),
    seg(Object.entries(STUDIO_LIGHTS).map(([k, v]) => [k, v.name]), ms.light || 'rembrandt', (v) => { ms.light = v; G.scene.applyLight(v); applyEnvironment(renderer, G.scene); refreshModelDrawer(); }, 'Đèn')) : null;
  drawer.replaceChildren(
    el('header', {}, el('h2', { style: { fontSize: '17px' }, text: 'Mẫu & tạo dáng' }), el('button', { class: 'btn small', onclick: closeDrawer, text: 'Đóng' })),
    el('div', { class: 'scroll' },
      el('div', { class: 'toggles' },
        tog('Hiện mẫu', ms.visible, () => { ms.visible = !ms.visible; G.model.root.visible = ms.visible; refreshModelDrawer(); }),
        tog('Di chuyển mẫu (M)', G.moveModel, () => { G.moveModel = !G.moveModel; vfMsg(G.moveModel ? 'Click lên mặt đất để đặt mẫu' : 'Đã tắt di chuyển mẫu'); refreshModelDrawer(); }),
        tog('Quay về phía máy', ms.faceCam, () => { ms.faceCam = !ms.faceCam; ms.yaw = G.model.root.rotation.y - ms.yawOffset; refreshModelDrawer(); }),
        tog('Nhìn vào ống kính', G.model.gaze === 'camera', () => { G.model.gaze = G.model.gaze === 'camera' ? 'away' : 'camera'; G.model.lookAtCam = G.model.gaze === 'camera'; refreshModelDrawer(); }),
        tog('Mỉm cười', G.model.smile, () => { G.model.smile = !G.model.smile; refreshModelDrawer(); }),
        el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Mắt' }), seg([['auto', 'Theo dáng'], ['open', 'Mở'], ['closed', 'Nhắm']], ms.eyes || 'auto', (v) => { ms.eyes = v; G.model.eyesMode = v; refreshModelDrawer(); }, 'Mắt')),
        G.scene.walk ? tog('Đi bộ trên lối', ms.walking, () => { ms.walking = !ms.walking; refreshModelDrawer(); }) : null),
      el('div', { class: 'row' }, el('span', { class: 'lbl', text: 'Xoay người' }), el('input', { type: 'range', id: 'model-yaw', min: -180, max: 180, step: 5, value: Math.round(ms.yawOffset * 180 / Math.PI), oninput: (e) => { ms.yawOffset = +e.target.value * Math.PI / 180; } })),
      lights,
      el('div', { class: 'grp' }, el('span', { class: 'lbl', text: 'Hướng dẫn tạo dáng' }), el('ul', { class: 'objectives' }, ...POSE_SHORT_GUIDE.map(t => el('li', { text: t })))),
      wardrobe,
      el('div', { class: 'grp' }, el('span', { class: 'lbl', text: 'Tư thế' }), poses),
      el('div', { class: 'grp' }, el('span', { class: 'lbl', text: 'Người mẫu' }), models,
        el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '6px', flexWrap: 'wrap' } },
          el('button', { class: 'btn small', onclick: importVRM, text: 'Nhập mẫu anime (file .vrm)…' }),
          el('button', { class: 'btn small', onclick: () => { showScreen('lab'); openLab('avatar'); }, text: 'Tạo mẫu từ ảnh →' })),
        el('p', { class: 'note', text: 'Tạo nhân vật anime miễn phí bằng VRoid Studio (vroid.com), xuất file .vrm rồi nhập vào đây. Mẫu nhập được lưu trong trình duyệt này.' }))));
}
// Bring your own anime model: a .vrm exported from VRoid Studio (or any VRM 0.x/1.0 file)
function importVRM() {
  const inp = el('input', { type: 'file', accept: '.vrm,model/gltf-binary', hidden: true });
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    toast('Đang đọc mẫu VRM…');
    try {
      const buffer = await f.arrayBuffer();
      const vrm = await parseVRM(buffer);
      const meta = vrmMetaText(vrm);
      const def = { id: 'vrm-' + Date.now().toString(36), anime: true, name: (meta.name || f.name.replace(/\.vrm$/i, '')).slice(0, 24), gender: 'f', height: 1.6, desc: 'Anime · nhập từ ' + f.name, swatch: ['#f2d6c4', '#2c2222', '#e8e8ee', '#2a2e3d'], buffer, custom: true };
      (G.importedVRM ||= []).push(def);
      const kept = await saveImportedVRM({ id: def.id, name: def.name, buffer });
      setModel(def);
      toast(`Đã nhập "${def.name}"${meta.who ? ' của ' + meta.who : ''}.${kept ? '' : ' Trình duyệt không cho lưu lại, mẫu chỉ dùng trong phiên này.'}`, 4500);
      refreshModelDrawer();
    } catch (e) { toast('Không nhập được: ' + (e.message || e)); }
    inp.remove();
  };
  document.body.append(inp); inp.click();
}
export function topName(t) { return { tshirt: 'áo thun', shirt: 'sơ mi', jacket: 'áo khoác', dress: 'đầm', aodai: 'áo dài', tank: 'áo ba lỗ' }[t] || t; }

// ------------------------------------------------------------------ "Chụp lại ảnh mẫu": the player's own photos
// Each photo becomes a level. The AI's reading of it (where the person stood and how, camera height and distance,
// lens, light) is kept with the photo; the person's pose joins the pose library; the scene is rebuilt on open.
function refLevel(c, t, k) {
  const est = t.est, n = c.files.length;
  return {
    id: 'ref-' + t.id, scene: 'map:' + t.id, cat: est.person ? 'portrait' : 'landscape', ref: est, refSet: c, refIndex: k,
    title: `Chụp lại: ${c.name}${n > 1 ? ` · ${k + 1}/${n}` : ''}`, cover: t.cover,
    // a photo of a real person is recreated with a realistic model; the drawer can swap it
    model: est.person ? (est.gender === 'm' ? 'g3-minh' : 'g3-mai') : null, pose: 'stand',
    sceneInfo: { name: c.name, sub: est.map ? describeMap(est.map)[0].replace('Khung cảnh: ', '') : est.kindName, tone: ['#8a8578', '#2a2a2c'] },
    brief: est.person ? 'Chụp lại tấm ảnh bạn đưa vào: tìm đúng chỗ đứng, tầm máy, tiêu cự và khẩu độ để ra bức ảnh giống ảnh gốc nhất.' : 'Chụp lại tấm phong cảnh bạn đưa vào: cùng góc nhìn, cùng đường chân trời, cùng tông màu.',
    objectives: refObjectives(est), hints: refHints(est),
  };
}
function setRefLevels(list) {
  G.refLevels = []; G.refPoses = [];
  for (const c of list) (c.targets || []).forEach((t, k) => {
    G.refLevels.push(refLevel(c, t, k));
  });
}
async function reloadRefLevels() { setRefLevels(await listCollections()); if (G.screen === 'menu') renderMenu(); }
// read one photo: MoveNet finds the person, then the AI guesses how the picture was taken
async function readTarget(img, onStatus) {
  let kps = null;
  try { await loadPoseModel(onStatus); kps = await detectPose(img); } catch (e) { console.warn('MoveNet', e); }
  const est = analyseTarget(img, kps);
  est.map = guessMap(img, est);
  // CLIP on the device knows places, clothes and postures far better than colour rules; without it the colour guess stays
  try {
    const v = sceneSpec(await readScene(img, est, onStatus), est, est.map);
    est.map = v.spec; est.gender = v.gender; est.clip = v.notes;
    outdoorFix(est);
  } catch (e) { console.warn('CLIP', e); }
  return { est, cover: drawToCanvas(img, 480, 320).toDataURL('image/jpeg', 0.8), movenet: !!kps };
}
// A reviewed photo → its outfit and pose. Answers given in the chat name the library entries built for that photo
// (photolib.js); a reading approved only in the tab gets an outfit put together from its fields and stands.
function auditOutfit(f) {
  const hat = { 'khăn vấn, mấn (vòng khăn tròn)': 'khanvan' }[f.headwear] || 'none', hatColor = f.headwearColor || null;
  if (!f.kind || f.kind === 'đồ thể thao' || f.kind === 'khác') return f.hairColor ? { id: 'goc', colors: null, hat, hatColor, hair: f.hairColor, text: 'đồ gốc' } : null;
  const colors = [f.color1 || '#eeeeee', f.color2 || f.color1 || '#333333'];
  if (f.kind === 'áo dài') return { id: 'aodai', colors, hat, hatColor, hair: f.hairColor, text: `áo dài${f.kindStyle ? ' ' + f.kindStyle : ''}` };
  const sleeve = { 'không tay': 0, 'ngắn': 0.26, 'lửng': 0.6, 'dài': 1 }[f.sleeve] ?? 0.26;
  const len = { 'ngắn': 'mini', 'ngang gối': 'knee', 'quá gối': 'midi', 'chạm đất': 'ankle' }[f.length] || 'knee';
  const neck = { 'cổ tròn': 'round', 'cổ cao': 'mandarin', 'cổ vuông': 'square', 'trễ vai': 'off', 'cổ V': 'round', 'có cổ như sơ mi': 'collarOpen' }[f.neck] || 'round';
  const shorts = f.kind === 'áo + quần short', skirt = f.kind === 'váy liền' || f.kind === 'áo + chân váy';
  const o = { neck, sleeve: f.kind === 'com-lê' ? 1 : sleeve, dress: f.kind === 'váy liền', bottom: shorts ? 'shorts' : skirt ? 'skirt' : 'pants', len: shorts ? 'shorts' : skirt ? len : 'ankle', denim: f.pattern === 'jean' };
  return { id: 'custom', custom: o, colors: o.dress ? [colors[0], colors[0]] : colors, hat, hatColor, hair: f.hairColor, text: f.kind };
}
// turn of the body in the photo, as degrees added to the pose (the model faces +Z; image left is −X)
const FACING_YAW = { 'chính diện': 0, 'nghiêng 3/4 sang trái': -40, 'nghiêng 3/4 sang phải': 40, 'nghiêng hẳn': -75, 'quay lưng': 180 };
// CLIP sees an outdoor place where the colour reading found no sky (dappled walls, foliage): trust CLIP's time of day
function outdoorFix(e) {
  if (!e.map || e.map.time === 'indoor' || e.kind !== 'indoor') return;
  const golden = e.map.time === 'golden';
  Object.assign(e, { kind: golden ? 'golden' : e.map.time === 'overcast' ? 'overcast' : 'day', kindName: golden ? 'Giờ vàng' : 'Ngoài trời', sceneEV: golden ? 12 : 13.5, kelvin: golden ? 3300 : 5600 });
  e.light = { ...e.light, el: golden ? 14 : 40 };
  e.lines = describeEst(e);
}
async function prepareRefScene(L) {
  const c = L.refSet, e = L.ref;
  const imgs = await decodeAll([c.files[L.refIndex]]), img = imgs[0];
  // readings saved before clothes or the place were read get them now
  let changed = false;
  if (!e.map) { e.map = guessMap(img, e); changed = true; }
  if (changed) saveCollection(c);
  // pose and clothes only from answers given for this very photo: in the chat (audits/truth.json), else in the tab
  const t = c.targets[L.refIndex];
  // a reading still waiting for your OK (pending) is not used: the level is built once you have agreed to it
  const truth = t.origHash ? (await loadTruth()).photos.find(p => p.sha1 === t.origHash && !p.pending) : null;
  const fields = truth?.fields || (await auditFor(c.files[L.refIndex]))?.fields || null;
  const libOutfit = truth?.outfit && OUTFITS.find(o => o.id === truth.outfit);
  e.outfit = libOutfit ? { id: libOutfit.id, colors: null, hat: libOutfit.hat || 'none', hatColor: libOutfit.hatColor || null, hair: fields?.hairColor, text: libOutfit.name } : fields ? auditOutfit(fields) : null;
  L.pose = truth?.pose && PHOTO_POSES.some(p => p.id === truth.pose) ? truth.pose : 'stand';
  e.sitting = !!PHOTO_POSES.find(p => p.id === L.pose)?.seat;
  L.yawExtra = fields ? FACING_YAW[fields.facing] || 0 : 0;
  L.audited = !!fields;
  // things the answers say are not part of the place (a basket that was a prop, say)
  const drop = new Set(truth?.scene?.remove || []);
  if (drop.size) e.map = { ...e.map, elements: e.map.elements.filter(x => !drop.has(x.kind)) };
  // the place as described in the chat: a layout built for this photo, its materials and how the light falls
  const sc = truth?.scene;
  if (sc?.layout) e.map = { ...e.map, layout: sc.layout, seatStep: sc.seatStep, stairsColor: sc.stairsColor, wall: sc.wall, mosaic: sc.mosaic, dapple: sc.dapple, subjectOn: 'stairs', time: 'golden',
    ground: { type: 'stone', color: sc.stairsColor || '#8f8d88' }, elements: e.map.elements.filter(x => !['stairs', 'wall', 'fence', 'railing', 'trees', 'bushes', 'buildings', 'columns'].includes(x.kind)) };
  e.facingYaw = L.yawExtra;
  // the skeleton and camera settings you approved in the review replace MoveNet's guesses: the person's place, size and
  // framing, then the lens, aperture, distance and camera height. Shutter and ISO stay with the player, because the
  // light in the game is not the light of that day. What the game worked out by itself is kept, so taking the approval
  // back gives the level its own reading again.
  const GEO = ['person', 'eye', 'headFrac', 'framing', 'F', 'N', 'D', 'hEst', 'k', 'pitch', 'az', 'spot', 'kps', 'tanV', 'tanH', 'fromShot', 'eyeH'];
  if (e.autoGeo) Object.assign(e, e.autoGeo);
  e.fromTruth = null;
  L.stdKps = truth?.kps || null;
  const tk = truth?.kps && !truth.kpsPending ? truth.kps : null, ts = truth?.shot && !truth.shotPending ? truth.shot : null;
  if (tk) {
    e.autoGeo ||= Object.fromEntries(GEO.map(k => [k, e[k] === undefined ? undefined : JSON.parse(JSON.stringify(e[k]))]));
    fitPerson(e, tk.map(([x, y, v]) => ({ x, y, score: v > 0 ? 0.95 : 0 })), ts);
    e.fromTruth = { kps: true, shot: !!ts };
    e.lines = describeEst(e);
  }
  outdoorFix(e);
  if (sc?.sun) e.light = { ...e.light, az: sc.sun.az, el: sc.sun.el };
  // a seated person: the camera is worked out again for her eyes above the photographer's ground
  if (e.sitting) reframe(e, sc?.layout === 'stairs-wall' ? (sc.seatStep || 4) * 0.16 + 0.76 : e.map?.subjectOn === 'bench' ? 1.08 : 0.98);
  registerMapScene(L.scene, { spec: e.map, est: e, meta: L.sceneInfo });
  L.refUrl ||= URL.createObjectURL(c.files[L.refIndex]);
}
// sets saved before per-photo readings existed are read once when the game opens
async function upgradeOldSets() {
  const list = await listCollections();
  for (const c of list) {
    if (c.targets) continue;
    const imgs = await decodeAll(c.files);
    c.targets = [];
    for (const img of imgs) c.targets.push({ id: Math.random().toString(36).slice(2, 10), ...await readTarget(img) });
    delete c.reading; delete c.cover;
    await saveCollection(c);
  }
  setRefLevels(list);
  if (G.screen === 'menu') renderMenu();
}

// ------------------------------------------------------------------ the face from the reference photo
// The posed model is seen from the original camera; a similarity transform puts its eyes and nose on the
// person's, and the head of the skin is textured with the photo through that mapping (outfits.js faceDecal).
// Realistic models only: an anime face with a photographed one would look wrong.
function similarity2D(src, dst) {
  const n = src.length, ms = { x: 0, y: 0 }, md = { x: 0, y: 0 };
  for (let i = 0; i < n; i++) { ms.x += src[i].x / n; ms.y += src[i].y / n; md.x += dst[i].x / n; md.y += dst[i].y / n; }
  let a = 0, b = 0, ss = 0;
  for (let i = 0; i < n; i++) { const sx = src[i].x - ms.x, sy = src[i].y - ms.y, dx = dst[i].x - md.x, dy = dst[i].y - md.y; a += sx * dx + sy * dy; b += sx * dy - sy * dx; ss += sx * sx + sy * sy; }
  const c = a / (ss || 1), s = b / (ss || 1);
  return (p) => ({ x: c * (p.x - ms.x) - s * (p.y - ms.y) + md.x, y: s * (p.x - ms.x) + c * (p.y - ms.y) + md.y });
}
// How close the 3D pose is to the reviewed skeleton of the photo: the model's joints are projected with the reference
// camera, then laid onto the photo's skeleton by its torso (shoulders and hips) with a shift, turn and scale, so what is
// left over is the pose itself, not where the camera stands. Errors are in lengths of the photo's torso; the same
// numbers without the torso fit ("raw") also include camera and framing.
const MODEL_JOINT = ['nose', 'eyeL', 'eyeR', null, null, 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
const JOINT_GROUP = (i) => i < 5 ? 'face' : i < 11 ? 'arms' : 'legs';
function poseError() {
  const L = G.level, M = G.model, e = L?.ref, s = L?.stdKps;
  if (!e?.person || !M || !s) return null;
  modelTick(G.time, 0); modelTick(G.time, 0);
  const C = new THREE.Vector3(0, EYE_H[e.k], 0), cp = Math.cos(e.pitch), sp = Math.sin(e.pitch), a = e.aspect;
  const proj = (X) => { const dx = X.x - C.x, dy = X.y - C.y, dz = X.z - C.z, z = dy * sp - dz * cp; if (z <= 0.01) return null; return { x: (0.5 + dx / z / (2 * e.tanH)) * a, y: 0.5 - (dy * cp + dz * sp) / z / (2 * e.tanV) }; };
  const kp = M.keypoints(), P = MODEL_JOINT.map(k => k && kp[k] ? proj(kp[k]) : null);
  const S = s.map(([x, y, v]) => ({ x: x * a, y, v }));
  const torsoIdx = [5, 6, 11, 12].filter(i => P[i] && S[i].v > 0);
  if (torsoIdx.length < 3) return null;
  const mid = (i, j) => ({ x: (S[i].x + S[j].x) / 2, y: (S[i].y + S[j].y) / 2 });
  const T = Math.hypot(mid(5, 6).x - mid(11, 12).x, mid(5, 6).y - mid(11, 12).y) || 0.2;
  const fit = similarity2D(torsoIdx.map(i => P[i]), torsoIdx.map(i => S[i]));
  const joints = s.map((q, i) => {
    if (!P[i] || q[2] === 0) return null;
    const f = fit(P[i]);
    return { i, group: JOINT_GROUP(i), hidden: q[2] === 1, err: Math.hypot(f.x - S[i].x, f.y - S[i].y) / T, raw: Math.hypot(P[i].x - S[i].x, P[i].y - S[i].y) / T,
      model: { x: f.x / a, y: f.y }, modelRaw: { x: P[i].x / a, y: P[i].y } };
  });
  const got = joints.filter(Boolean), avg = (xs) => xs.length ? xs.reduce((u, v) => u + v, 0) / xs.length : null;
  const by = (g) => avg(got.filter(j => j.group === g).map(j => j.err));
  return { pose: L.pose, torso: T, mean: avg(got.map(j => j.err)), raw: avg(got.map(j => j.raw)), face: by('face'), arms: by('arms'), legs: by('legs'),
    worst: [...got].sort((u, v) => v.err - u.err).slice(0, 4).map(j => ({ joint: j.i, err: +j.err.toFixed(3), hidden: j.hidden })), joints };
}
function refFace() {
  const L = G.level, M = G.model, e = L?.ref;
  if (!e?.person || !M) return;
  clearFace(M);
  if (!M.params?.real || !M.wardrobe) return;
  modelTick(G.time, 0); modelTick(G.time, 0);
  const R = M.wardrobe(), skin = R.skin, n = skin.geometry.attributes.position.count;
  const C = new THREE.Vector3(0, EYE_H[e.k], 0), cp = Math.cos(e.pitch), sp = Math.sin(e.pitch), a = e.aspect;
  // into the reference frame, x scaled by the aspect so the fit is in true proportions
  const proj = (X) => { const dx = X.x - C.x, dy = X.y - C.y, dz = X.z - C.z, z = dy * sp - dz * cp; if (z <= 0.01) return null; return { x: (0.5 + dx / z / (2 * e.tanH)) * a, y: 0.5 - (dy * cp + dz * sp) / z / (2 * e.tanV) }; };
  const kp = M.keypoints(), pairs = [];
  for (const [mk, ri] of [['eyeL', 1], ['eyeR', 2], ['nose', 0]]) { const p = proj(kp[mk]), q = e.kps[ri]; if (p && q?.score > 0.3) pairs.push([p, { x: q.x * a, y: q.y }]); }
  if (pairs.length < 2) return;
  const withFace = L.useFace === true && L.refFaceTex;
  const T = similarity2D(pairs.map(p => p[0]), pairs.map(p => p[1]));
  const faceC = T(proj(kp.eyeL.clone().add(kp.eyeR).multiplyScalar(0.5)) || { x: 0, y: 0 }), rad = e.headFrac * 0.95;
  // posed positions and normals of the head (and the top of the neck) as the camera sees them
  const part = (i) => R.label(skin, i)?.part;
  const idx = skin.geometry.index ? skin.geometry.index.array : null;
  const head = new Uint8Array(n); for (let i = 0; i < n; i++) { const p = part(i); head[i] = p === 'head' ? 1 : p === 'neck' ? 2 : 0; }
  const W = new Float32Array(n * 3), Nn = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) if (head[i]) { skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld); W.set([v.x, v.y, v.z], i * 3); }
  if (idx) for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t], j = idx[t + 1], k = idx[t + 2]; if (!head[i] || !head[j] || !head[k]) continue;
    const ax = W[j * 3] - W[i * 3], ay = W[j * 3 + 1] - W[i * 3 + 1], az = W[j * 3 + 2] - W[i * 3 + 2], bx = W[k * 3] - W[i * 3], by = W[k * 3 + 1] - W[i * 3 + 1], bz = W[k * 3 + 2] - W[i * 3 + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    for (const q of [i, j, k]) { Nn[q * 3] += nx; Nn[q * 3 + 1] += ny; Nn[q * 3 + 2] += nz; }
  }
  const uv = new Float32Array(n * 2).fill(NaN), alpha = new Float32Array(n);
  const sm = (a0, a1, x) => { const t = clamp((x - a0) / (a1 - a0), 0, 1); return t * t * (3 - 2 * t); };
  for (let i = 0; i < n; i++) {
    if (!head[i]) continue;
    v.set(W[i * 3], W[i * 3 + 1], W[i * 3 + 2]);
    const p = proj(v); if (!p) continue;
    const q = T(p), u = q.x / a, w = q.y;
    if (u < 0 || u > 1 || w < 0 || w > 1) continue;
    uv[i * 2] = u; uv[i * 2 + 1] = 1 - w;
    const nl = Math.hypot(Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]) || 1;
    const toC = C.clone().sub(v).normalize();
    const facing = (Nn[i * 3] * toC.x + Nn[i * 3 + 1] * toC.y + Nn[i * 3 + 2] * toC.z) / nl;
    const r = Math.hypot(q.x - faceC.x, (q.y - faceC.y) * (q.y < faceC.y ? 0.8 : 1.15)) / rad;
    alpha[i] = sm(0.15, 0.45, facing) * (1 - sm(0.8, 1.1, r)) * (head[i] === 2 ? 0.7 : 1);
  }
  // only the person's pixels, softened over a few texels
  const pm = L.refPerson, at = (u, w) => { if (!pm) return 1; let s = 0, c = 0; const x0 = Math.round(u * (pm.w - 1)), y0 = Math.round(w * (pm.h - 1)); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = x0 + dx, y = y0 + dy; if (x < 0 || y < 0 || x >= pm.w || y >= pm.h) continue; s += pm.d[y * pm.w + x]; c++; } return c ? s / c : 0; };
  for (let i = 0; i < n; i++) if (alpha[i] > 0) alpha[i] *= sm(0.25, 0.75, at(uv[i * 2], 1 - uv[i * 2 + 1]));
  if (withFace) faceDecal(M, { uv, alpha, texture: L.refFaceTex, scale: G.scene.photoScale || 1 });
  // the model's own hair (dark in its texture) takes the person's hair colour underneath
  const hairHex = e.outfit?.hair, map = skin.material?.map?.image;
  if (hairHex && map) {
    const tc = drawToCanvas(map, 512, 512), td = tc.getContext('2d').getImageData(0, 0, tc.width, tc.height).data, UV = skin.geometry.attributes.uv;
    const flip = skin.material.map.flipY;
    const ha = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (head[i] !== 1 || !UV) continue;
      const x = Math.min(tc.width - 1, Math.max(0, Math.round(UV.getX(i) * (tc.width - 1)))), y = Math.min(tc.height - 1, Math.max(0, Math.round((flip ? 1 - UV.getY(i) : UV.getY(i)) * (tc.height - 1))));
      const k = (y * tc.width + x) * 4, l = (0.2126 * td[k] + 0.7152 * td[k + 1] + 0.0722 * td[k + 2]) / 255;
      ha[i] = l < 0.28 ? 1 : 0;
    }
    faceDecal(M, { uv: null, alpha: ha, color: new THREE.Color(hairHex), lift: 0.001, key: 'hairDecal' });
  }
}

// ------------------------------------------------------------------ deleting what the player brought in
// a destructive button asks once more before acting
function confirmClick(btn, action, ask = 'Bấm lần nữa để xóa') {
  let armed = 0;
  const label = btn.textContent;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (Date.now() - armed < 3000) { armed = 0; btn.textContent = label; action(); return; }
    armed = Date.now(); btn.textContent = ask; btn.classList.add('armed');
    setTimeout(() => { if (armed && Date.now() - armed >= 3000) { armed = 0; btn.textContent = label; btn.classList.remove('armed'); } }, 3100);
  });
  return btn;
}
async function dropShotsOf(levelIds) {
  const ids = new Set(levelIds);
  await dbDelete('shots', (await dbAll('shots')).filter(r => ids.has(r.level)).map(r => r.id));
}
async function deleteTarget(L) {
  const c = L.refSet, k = c.targets.findIndex(t => 'ref-' + t.id === L.id);
  if (k < 0) return;
  c.targets.splice(k, 1); c.files.splice(k, 1);
  if (c.targets.length) await saveCollection(c); else await deleteCollection(c.id);
  await dropShotsOf([L.id]);
  if (G.level === L) showScreen('menu');
  await reloadRefLevels();
  toast('Đã xóa ảnh mẫu và các ảnh AI chụp lại từ nó.');
}
async function deleteSet(c) {
  await deleteCollection(c.id);
  await dropShotsOf(c.targets.map(t => 'ref-' + t.id));
  await reloadRefLevels();
  toast(`Đã xóa bộ "${c.name}".`);
}
async function deleteAllRefs() {
  const list = await listCollections();
  for (const c of list) await deleteCollection(c.id);
  await dropShotsOf(list.flatMap(c => (c.targets || []).map(t => 'ref-' + t.id)));
  await reloadRefLevels();
  toast('Đã xóa toàn bộ ảnh bạn đã đưa vào.');
}

function showRefModal() {
  let files = [], blobs = [], imgs = [], reads = [];
  const rows = el('div', { class: 'ref-rows' });
  const status = el('p', { class: 'muted', style: { margin: 0 } });
  const name = el('input', { type: 'text', value: `Ảnh mẫu ${new Date().toLocaleDateString('vi-VN')}`, maxlength: 40, 'aria-label': 'Tên bộ ảnh', style: { flex: '1', minWidth: '160px' } });
  const create = el('button', { class: 'btn primary', disabled: true, text: 'Tạo màn chụp lại' });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { onFiles([...e.target.files]); e.target.value = ''; } });
  const drop = el('div', { class: 'drop' }, el('b', { text: `Thả 1–${MAX_PHOTOS} ảnh đẹp bạn muốn chụp lại` }),
    el('span', { text: 'Một tấm, hoặc cả một bộ chụp cùng một nơi: mỗi ảnh thành một màn, các ảnh còn lại dựng phần cảnh xung quanh. Kéo thả vào đây hoặc' }),
    el('button', { class: 'btn small', onclick: () => input.click(), text: 'Chọn ảnh' }), input);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); onFiles([...e.dataTransfer.files]); });
  let busy = 0;
  async function onFiles(list) {
    const pics = list.filter(f => f.type.startsWith('image/'));
    if (list.length && !pics.length) { toast('Chỉ nhận tệp ảnh (JPG, PNG, WebP…).'); return; }
    if (files.length + pics.length > MAX_PHOTOS) toast(`Mỗi bộ dùng tối đa ${MAX_PHOTOS} ảnh, các ảnh sau bị bỏ qua.`);
    files = [...files, ...pics].slice(0, MAX_PHOTOS);
    const run = ++busy;
    create.disabled = true; rows.replaceChildren();
    if (!files.length) { status.textContent = ''; return; }
    try {
      blobs = await Promise.all(files.map(f => f._small || (f._small = shrink(f))));
      imgs = await decodeAll(blobs);
    } catch { status.textContent = 'Không đọc được một trong các ảnh. Thử ảnh JPG hoặc PNG khác.'; return; }
    reads = [];
    for (let i = 0; i < imgs.length; i++) {
      status.textContent = `AI đang đọc ảnh ${i + 1}/${imgs.length}…`;
      const r = files[i]._read || (files[i]._read = await readTarget(imgs[i], (t) => { status.textContent = `${t} (ảnh ${i + 1}/${imgs.length})`; }));
      if (run !== busy) return;
      reads.push(r);
      const lines = r.est.lines;
      rows.append(el('div', { class: 'ref-row' },
        el('img', { src: URL.createObjectURL(blobs[i]), alt: `Ảnh ${i + 1}` }),
        el('div', { class: 'grow' }, el('b', { text: `Ảnh ${i + 1}: ${r.est.person ? 'có người, AI đã học dáng' : r.movenet ? 'không thấy người (phong cảnh)' : 'không nạp được MoveNet, coi như phong cảnh'}` }),
          el('ul', { class: 'objectives' }, ...lines.slice(0, lines.length - 1).map(t => el('li', { text: t })), r.est.outfit ? el('li', { text: `Trang phục: ${r.est.outfit.text}, màu ${r.est.outfit.colors.join(' / ')}` }) : null, ...(r.est.map ? describeMap(r.est.map).map(t => el('li', { text: t })) : []))),
        el('button', { class: 'btn small', onclick: () => { files.splice(i, 1); onFiles([]); }, text: 'Bỏ' })));
    }
    status.textContent = `AI đã đọc ${imgs.length} ảnh. Mỗi ảnh thành một màn "Chụp lại"; dáng người trong ảnh được thêm vào thư viện tư thế.`;
    create.disabled = false;
  }
  create.onclick = async () => {
    create.disabled = true;
    const id = 'c' + Date.now().toString(36);
    const hashes = await Promise.all(files.map(f => hashBlob(f)));
    const rec = { id, name: name.value.trim() || 'Ảnh mẫu', at: Date.now(), files: blobs, targets: reads.map((r, i) => ({ id: Math.random().toString(36).slice(2, 10), est: r.est, cover: r.cover, origHash: hashes[i] })) };
    if (!await saveCollection(rec)) toast('Không lưu được trên máy này (bộ nhớ trình duyệt bị chặn). Màn chỉ dùng được trong lần chơi này.', 4000);
    const L0 = rec.targets.map((t, k) => refLevel(rec, t, k));
    await reloadRefLevels();
    if (!G.refLevels.some(l => l.id === L0[0].id)) G.refLevels.push(...L0);
    m.close(); startLevel(L0[0].id);
  };
  const manage = el('div', { class: 'ref-manage' });
  const drawManage = async () => {
    const list = await listCollections();
    manage.replaceChildren();
    if (!list.length) return;
    manage.append(el('div', { class: 'lbl', text: 'Ảnh bạn đã đưa vào' }));
    for (const c of list) {
      const delSet = confirmClick(el('button', { class: 'btn small', text: 'Xóa cả bộ' }), async () => { await deleteSet(c); drawManage(); });
      manage.append(el('div', { class: 'item', style: { flexWrap: 'wrap' } },
        el('div', { class: 'grow' }, el('b', { text: c.name }), el('small', { text: `${c.files.length} ảnh · ${new Date(c.at).toLocaleDateString('vi-VN')}` })),
        el('div', { class: 'ref-thumbs' }, ...(c.targets || []).map(t => {
          const L = G.refLevels.find(l => l.id === 'ref-' + t.id);
          const x = confirmClick(el('button', { 'aria-label': 'Xóa ảnh này', title: 'Xóa ảnh này', text: '×' }), async () => { if (L) await deleteTarget(L); drawManage(); }, '?');
          return el('div', { class: 't' }, el('img', { src: t.cover, alt: '' }), x);
        })),
        delSet));
    }
    manage.append(el('div', { class: 'row', style: { justifyContent: 'flex-start' } },
      confirmClick(el('button', { class: 'btn small danger', text: 'Xóa tất cả ảnh tôi đã đưa vào' }), async () => { await deleteAllRefs(); drawManage(); }, 'Bấm lần nữa để xóa hết')));
  };
  drawManage();
  const m = modal('Chụp lại ảnh mẫu của bạn', el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
    drop, status, rows,
    el('div', { class: 'row', style: { justifyContent: 'flex-start', gap: '8px', flexWrap: 'wrap' } }, name, create),
    el('p', { class: 'note', style: { margin: 0 }, text: 'Gương mặt và trang phục của người trong ảnh sẽ được dựng lên mẫu 3D tả thực, nên chỉ dùng ảnh của chính bạn hoặc của người đã đồng ý. Ảnh và kết quả AI đọc chỉ lưu trong trình duyệt trên máy này, không gửi đi đâu. Bạn xóa được từng ảnh, cả bộ, hoặc tất cả ở danh sách bên dưới hay bằng nút × trên thẻ màn.' }),
    manage));
}
upgradeOldSets().catch(e => console.warn('ref sets', e));

// ------------------------------------------------------------------ wiring
$('nav-menu').onclick = () => showScreen('menu');
$('nav-lab').onclick = () => { showScreen('lab'); openLab(); };
$('nav-help').onclick = showHelp;
$('sh-back').onclick = () => showScreen('menu');
$('sh-hint').onclick = showHints;
$('sh-obj').onclick = showObjectives;
$('sh-gallery').onclick = showGallery;
$('sh-ai').onclick = showAIShots;
$('sh-model').onclick = openModelDrawer;
onSaveChange(() => { if (G.screen === 'menu') renderMenu(); });

// warm the avatar cache so switching to a realistic model is instant
setTimeout(() => { ANIME_MODELS.forEach(d => preloadVRM(d).catch(() => {})); REAL_MODELS.forEach(d => preloadReal(d).catch(() => {})); }, 1500);
listImportedVRM().then(list => { G.importedVRM = list; });
loadLibrary().then(lib => { G.lib = lib; if (G.screen === 'menu') renderMenu(); });
initLab({ toast, getSave, save, onBack: () => showScreen('menu'), aiStatus: (t, on) => { const s = $('ai-status'); s.textContent = t; s.classList.toggle('on', !!on); } });

function start(data) {
  showScreen('menu');
  if (data?.levelId && levelById(data.levelId)) startLevel(data.levelId);
}
window.claude?.hot?.snapshot?.(() => ({ levelId: G.screen === 'shoot' ? G.level?.id : null }));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
window.__G = G;
// hooks for automated checks (pose audit, screenshots); harmless in normal play
window.__phoiSangDebug = { applyPose: (id) => applyPose(id, true), poseError, setModel, allPoses, allModels, startLevel, changeOutfit, modelTick: () => modelTick(G.time, 0), aiBatch, showAIShots, aiMeta: metaOf, maskOf: (root) => subjectVisibility(null, root), updateCamera, cam };
