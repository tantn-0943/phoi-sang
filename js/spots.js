// "Góc chụp đẹp": where to stand, how high to hold the camera and what to set, for the current level.
// Portraits are searched around the model (light direction, background distance, obstructions);
// landscapes use authored viewpoints that are checked against the terrain at run time.
import * as THREE from 'three';
import { clamp, smooth } from './util.js';

export const HEIGHT_NAMES = ['Đứng', 'Quỳ', 'Sát đất'];
export const HEIGHT_EYE = [1.58, 1.02, 0.42];

const LANDSCAPE_SPOTS = {
  l1: [
    { name: 'Bờ hồ, máy sát đất', pos: [0, 11], height: 2, aim: [0, 55, -480], canon: 'EF-S 18-55 ở 18mm · Av f/11 · ISO 100 · lấy nét ~8 m', iphone: '0.5× · chạm lấy nét vào giữa cảnh', apply: { canon: { lens: 'kit', focal: [18, 20], mode: 'Av', N: [11, 8], isoAuto: false, iso: 100, comp: 0, style: ['landscape', 'standard'] }, iphone: { zoom: [0.5, 1], mode: 'photo', comp: 0, style: ['standard', 'vibrant'] } }, why: ['Đá ven hồ thành tiền cảnh, núi là hậu cảnh: ảnh có ba lớp gần, giữa, xa.', 'Hạ máy thấp để tiền cảnh to và mép hồ rơi vào 1/3 dưới.'] },
    { name: 'Đầu cầu gỗ', pos: [7, 6], height: 0, aim: [6, 18, -300], canon: 'EF-S 10-18 ở 10mm hoặc 18-55 ở 18mm · f/11 · ISO 100', iphone: '0.5×', apply: { canon: { lens: 'wide', focal: [10, 12, 14], mode: 'Av', N: [8, 11], isoAuto: false, iso: 100, comp: 0, style: ['landscape'] }, iphone: { zoom: 0.5, mode: 'photo', comp: 0 } }, why: ['Cầu gỗ là đường dẫn mắt người xem vào núi.', 'Đặt cầu lệch khỏi chính giữa một chút để bố cục bớt cứng.'] },
    { name: 'Bờ trái nhìn chéo', pos: [-28, 10], height: 1, aim: [20, 40, -420], canon: '18-55 ở 24mm · f/9 · ISO 100', iphone: '1×', apply: { canon: { lens: 'kit', focal: [18, 21], mode: 'Av', N: [9, 11], isoAuto: false, iso: 100, comp: 0, style: ['landscape', 'standard'] }, iphone: { zoom: 1, mode: 'photo', comp: 0 } }, why: ['Góc chéo cho hàng thông ven hồ thành đường chéo trong khung.', 'Mặt hồ phẳng phản chiếu núi: thử đặt mép hồ đúng giữa nếu muốn ảnh đối xứng.'] },
  ],
  l2: [
    { name: 'Bờ phải, nhìn thẳng vào thác', pos: [70, -40], height: 0, aim: 'waterfall', canon: '55-250 ở 55–85mm · Tv 1″ · ND64 · ISO 100 · chân máy', iphone: '3× · Live: Phơi sáng dài · chân máy', tripod: true, poi: true, apply: { canon: { lens: 'tele', focal: [70, 55, 85], mode: 'Tv', t: [1, 0.8], nd: 6, isoAuto: false, iso: 100, comp: 0 }, iphone: { zoom: 3, mode: 'photo', liveLong: true, comp: 0 } }, why: ['Thác nằm trong khe đá quay về bờ phải: từ đây thấy dải nước dài nhất, ít bị vách che.', 'Tele vừa phải giữ cả mặt hồ, vách đá và núi: dải lụa trắng nằm trên đường 1/3.'] },
    { name: 'Mép nước bờ phải, máy thấp', pos: [60, -40], height: 2, aim: 'waterfall', canon: '55-250 ở 55–70mm · Tv 2″ · ND64 · ISO 100 · chân máy', iphone: '3× · Live: Phơi sáng dài · chân máy', tripod: true, poi: true, apply: { canon: { lens: 'tele', focal: [55, 70, 60], mode: 'Tv', t: [2, 1.6], nd: 6, isoAuto: false, iso: 100, comp: 0 }, iphone: { zoom: 3, mode: 'photo', liveLong: true, comp: 0 } }, why: ['Hạ máy sát mặt nước: hồ phẳng thành vùng nghỉ phía dưới dải thác.', 'Tốc độ 1–2 giây cho nước mượt mà vẫn giữ được vân nước.'] },
  ],
  l3: [
    { name: 'Đầu cầu cảng', pos: [-14, -4], height: 0, aim: 'sun', canon: '18-55 ở 18mm · Av f/8 · bù −1 EV · WB Bóng râm', iphone: '1× · kéo phơi sáng −0.7 · phong cách Ấm', apply: { canon: { lens: 'kit', focal: [18, 22], mode: 'Av', N: 8, comp: [-1, -0.67], wb: ['shade', 'cloudy'], isoAuto: false, iso: 100 }, iphone: { zoom: 1, mode: 'photo', comp: [-0.67, -1], style: 'warm' } }, why: ['Cầu cảng chạy thẳng về phía mặt trời: đường dẫn hoàn hảo.', 'Đặt chân trời ở 1/3 dưới để bầu trời màu cam chiếm phần lớn khung.'] },
    { name: 'Mép nước, máy thấp', pos: [6, 3], height: 2, aim: 'sun', canon: '18-55 ở 24mm · f/8 · bù −1 EV · WB Trời mây', iphone: '0.5× · phơi sáng −1', apply: { canon: { lens: 'kit', focal: [24, 20], mode: 'Av', N: 8, comp: -1, wb: ['cloudy', 'shade'], isoAuto: false, iso: 100 }, iphone: { zoom: 0.5, mode: 'photo', comp: -1, style: 'warm' } }, why: ['Máy thấp bắt được bọt sóng và vệt nắng trên nước ở tiền cảnh.', 'Giữ máy thẳng: chân trời nghiêng là lỗi dễ thấy nhất trong ảnh biển.'] },
  ],
  l4: [
    { name: 'Mép vỉa hè phải', pos: [5.2, 6], height: 2, aim: [0, 1.6, -90], canon: '18-55 ở 18mm · M 4″ · f/11 · ISO 100 · chân máy', iphone: 'Ban đêm 10″ trên chân máy', tripod: true, apply: { canon: { lens: 'kit', focal: 18, mode: 'M', t: [4, 5], N: 11, isoAuto: false, iso: 100 }, iphone: { zoom: 1, mode: 'night' } }, why: ['Máy thấp gần mặt đường làm vệt đèn to và chạy thẳng vào điểm tụ.', 'Hàng đèn lồng tạo đường dẫn phía trên, vệt xe tạo đường dẫn phía dưới.'] },
    { name: 'Giữa vỉa hè trái', pos: [-5.6, 10], height: 0, aim: [0, 2.5, -110], canon: '18-55 ở 24mm · M 6″ · f/13 · ISO 100', iphone: 'Ban đêm 10″ trên chân máy', tripod: true, apply: { canon: { lens: 'kit', focal: [24, 20], mode: 'M', t: [6, 8], N: [13, 16], isoAuto: false, iso: 100 }, iphone: { zoom: 1, mode: 'night' } }, why: ['Từ trên vỉa hè nhìn chéo con phố, cả hai chiều xe đều vào khung.', 'Chọn lúc vừa có xe đi qua mới bấm để vệt dài trọn khung.'] },
  ],
};

// Framing distance: frame height at distance d is d × 24 / eq (35mm-equivalent geometry).
const FRAME_H = { head: 0.62, half: 1.0, full: 2.15, env: 5.5 };
// A good photo has many valid answers, so each style is solved separately and kept if feasible.
const STYLES = [
  { id: 'classic', name: 'Nửa người, nắng xiên', framing: 'half', heights: [0], place: 'thirds', canon: { lens: 'nifty', focal: 50, N: 2 }, iphone: { zoom: 3, mode: 'portrait' } },
  { id: 'tight', name: 'Cận mặt', framing: 'head', heights: [0], place: 'center', canon: { lens: 'nifty', focal: 50, N: 2.8 }, iphone: { zoom: 3, mode: 'portrait' } },
  { id: 'fullLow', name: 'Toàn thân, góc thấp', framing: 'full', heights: [1], place: 'thirds-body', canon: { lens: 'kit', focal: 35, N: 4 }, iphone: { zoom: 1, mode: 'photo' } },
  { id: 'backlit', name: 'Ngược sáng viền tóc', framing: 'half', heights: [0, 1], place: 'thirds', needSun: true, canon: { lens: 'nifty', focal: 50, N: 2.8, comp: 1.67, meter: 'spot' }, iphone: { zoom: 3, mode: 'portrait', comp: 1 } },
  { id: 'foreground', name: 'Tiền cảnh mờ, máy sát đất', framing: 'half', heights: [2], place: 'thirds', canon: { lens: 'nifty', focal: 50, N: 1.8 }, iphone: { zoom: 3, mode: 'portrait', depthN: 1.8 } },
  { id: 'environment', name: 'Toàn cảnh, mẫu nhỏ trong khung', framing: 'env', heights: [0, 1], place: 'env', canon: { lens: 'kit', focal: 18, N: 8 }, iphone: { zoom: 0.5, mode: 'photo' } },
  { id: 'silhouette', name: 'Bóng đổ trên nền trời', framing: 'full', heights: [2], place: 'thirds-body', needSun: true, canon: { lens: 'kit', focal: 24, N: 8, comp: -2, meter: 'eval' }, iphone: { zoom: 1, mode: 'photo', comp: -1.5 } },
  { id: 'shortLight', name: 'Ánh sáng gầy mặt (short light)', framing: 'head', heights: [0], place: 'thirds', studio: true, canon: { lens: 'nifty', focal: 50, N: 4 }, iphone: { zoom: 3, mode: 'photo' } },
  { id: 'broadLight', name: 'Ánh sáng đầy mặt (broad light)', framing: 'half', heights: [0], place: 'thirds', studio: true, canon: { lens: 'nifty', focal: 50, N: 4 }, iphone: { zoom: 3, mode: 'photo' } },
];
// which styles satisfy each level objective (others are still offered as creative alternatives)
function fitsLevel(style, obj) {
  if (!obj.size) return true;
  if (obj.has('silhouette')) return style === 'silhouette';
  if (obj.has('backlit')) return style === 'backlit';
  if (obj.has('fullBody')) return style === 'fullLow' || style === 'environment' || style === 'silhouette';
  if (obj.has('headshot')) return style === 'tight' || style === 'shortLight';
  if (obj.has('bgBlur')) return ['classic', 'tight', 'foreground', 'backlit'].includes(style);
  return true;
}

export function computeSpots(ctx) {
  const { level, scene: S, model, spot, raycast, dev } = ctx;
  if (LANDSCAPE_SPOTS[level.id]) return landscapeSpots(ctx, LANDSCAPE_SPOTS[level.id]);
  if (!model || !model.root.visible) return landscapeSpots(ctx, []);
  const obj = new Set(level.objectives.map(o => o.id));
  const kp = model.keypoints();
  const head = kp.face.clone();
  const chest = kp.center.clone();
  const sun = S.sunDir ? S.sunDir.clone().setY(0).normalize() : null;
  const lowSun = S.sunDir && S.sunDir.y < 0.12;
  const out = [];
  for (const st of STYLES) {
    if (st.needSun && !sun) continue;
    if (st.id === 'silhouette' && !lowSun) continue;
    if (st.studio !== undefined && st.studio !== (S.id === 'studio')) continue;
    if (S.id === 'studio' && ['foreground', 'environment', 'backlit'].includes(st.id)) continue;
    const eq = dev === 'canon' ? st.canon.focal * 1.6 : st.iphone.zoom >= 3 ? 77 : st.iphone.zoom < 1 ? 13 : 24 * st.iphone.zoom;
    const d = FRAME_H[st.framing] * eq / 24 + (st.framing === 'full' ? 0.6 : 0.25);
    let best = null;
    for (const height of st.heights) for (let a = 0; a < 360; a += 15) {
      const th = a * Math.PI / 180;
      const p = spot.clone().addScaledVector(new THREE.Vector3(Math.sin(th), 0, Math.cos(th)), d);
      const b = S.bounds;
      if (p.x < b.minX || p.x > b.maxX || p.z < b.minZ || p.z > b.maxZ) continue;
      if (S.walkable && !S.walkable(p.x, p.z)) continue;
      const eye = new THREE.Vector3(p.x, S.groundAt(p.x, p.z) + HEIGHT_EYE[height], p.z);
      const toHead = head.clone().sub(eye); const dist = toHead.length(); toHead.normalize();
      if (raycast(eye, toHead, false) < dist - 0.35) continue;
      const bgDist = raycast(eye, toHead, true) - dist;
      let clutter = 0;
      const camSide = eye.clone().sub(spot).setY(0).normalize();
      const ang = sun ? Math.acos(clamp(camSide.dot(sun), -1, 1)) * 180 / Math.PI : 0; // 0 = sun behind photographer
      let sc = -clutter * 0.15, light = 0.6;
      if (sun) light = st.id === 'backlit' || st.id === 'silhouette' ? smooth(115, 170, ang) : ang < 20 ? 0.55 : ang <= 85 ? 1 - Math.abs(ang - 50) / 120 : ang < 140 ? 0.55 : 0.45;
      if (S.id === 'night') light = 0.4 + 0.6 * Math.abs(toHead.z);
      if (S.id === 'studio') {
        const keyX = S.envLights ? S.envLights()[0].pos.x : -1.6;
        const camX = eye.x - spot.x;
        light = st.id === 'shortLight' ? (Math.sign(camX) === -Math.sign(keyX) ? smooth(0.2, 1.2, Math.abs(camX)) : 0) : st.id === 'broadLight' ? (Math.sign(camX) === Math.sign(keyX) ? smooth(0.2, 1.2, Math.abs(camX)) : 0) : 1 - smooth(0.3, 1.5, Math.abs(camX));
      }
      sc += light * 0.5;
      if (st.id === 'silhouette') sc += raycast(eye, chest.clone().sub(eye).normalize(), true) > 900 ? 0.4 : -1;
      else if (st.id === 'environment') sc += clamp(bgDist / 40, 0, 1) * 0.4;
      else sc += clamp(bgDist / 20, 0, 1) * 0.35;
      if (st.id === 'foreground') {
        // something soft between camera and subject, below the face line
        const low = chest.clone().add(new THREE.Vector3(0, -0.35, 0)).sub(eye).normalize();
        const fg = raycast(eye, low, true);
        if (!(fg > 0.25 && fg < 2.2)) continue;
        sc += 0.25;
      }
      if (!best || sc > best.sc) {
        // objects growing out of the model's head only matter for the front-runner
        const side = new THREE.Vector3().crossVectors(toHead, new THREE.Vector3(0, 1, 0)).normalize();
        for (const off of [-0.16, 0.16]) {
          const h2 = head.clone().addScaledVector(side, off).add(new THREE.Vector3(0, 0.1, 0)).sub(eye).normalize();
          const bd = raycast(eye, h2, true) - dist;
          if (bd > 0.3 && bd < 3.5) clutter++;
        }
        sc -= clutter * 0.15;
        if (!best || sc > best.sc) best = { st, height, p, eye, sc, ang, bgDist, clutter, d, light };
      }
    }
    if (best && best.sc > 0.2) out.push(best);
  }
  // keep the spread of styles, best first, at most six
  out.sort((x, y) => (fitsLevel(y.st.id, obj) - fitsLevel(x.st.id, obj)) || (y.sc - x.sc));
  return out.slice(0, 6).map((c, i) => {
    const st = c.st;
    const why = whyFor(st.id, c, S);
    const aimY = st.framing === 'full' || st.framing === 'env' ? chest.y - 0.35 : st.framing === 'head' ? head.y : head.y;
    return {
      label: 'ABCDEF'[i], style: st.id, title: S.sunDir ? st.name : st.name.replace(', nắng xiên', ''), name: `${S.sunDir ? st.name : st.name.replace(', nắng xiên', '')} · ${HEIGHT_NAMES[c.height].toLowerCase()} · cách ${c.d.toFixed(1)} m`,
      pos: c.p, height: c.height, aim: new THREE.Vector3(head.x, aimY, head.z), place: st.place, framing: st.framing,
      fits: fitsLevel(st.id, obj),
      canon: settingsText('canon', st, S.id), iphone: settingsText('iphone', st, S.id),
      apply: applyFor(st, S.id), why,
    };
  });
}

function whyFor(id, c, S) {
  const bg = c.bgDist > 12 ? `Hậu cảnh cách mẫu khoảng ${Math.round(Math.min(c.bgDist, 99))} m nên xóa phông rất mạnh.` : c.bgDist > 4 ? `Hậu cảnh cách ${Math.round(c.bgDist)} m: xóa phông vừa.` : 'Hậu cảnh gần: nền sẽ khá rõ, chọn khẩu lớn nhất.';
  const sunTxt = S.sunDir ? (c.ang < 20 ? 'Nắng chiếu thẳng mặt: sáng đều, dễ nheo mắt.' : c.ang <= 85 ? `Nắng xiên khoảng ${Math.round(c.ang / 5) * 5}°: mặt có khối, sáng tối rõ.` : c.ang < 140 ? 'Nắng ngang: nửa mặt trong bóng, kịch tính.' : 'Ngược sáng: tóc và vai có viền sáng.') : '';
  const T = {
    classic: [sunTxt, bg, 'Máy ngang tầm mắt mẫu, đặt mắt lên đường 1/3 phía trên.'],
    tight: [bg, 'Cận mặt với tiêu cự dài giữ tỷ lệ mặt tự nhiên, không bị to mũi.', 'Mắt nằm trên đường 1/3 trên, mặt đặt giữa khung cũng đẹp nếu cân đối.'],
    fullLow: [sunTxt, 'Quỳ ngang hông mẫu: chân trông dài hơn, không bị lùn.', 'Không cắt khung ngay cổ chân; chừa một khoảng dưới bàn chân.'],
    backlit: ['Mặt trời sau lưng mẫu: viền sáng trên tóc và vai.', 'Máy đo sáng sẽ bị nền trời đánh lừa: đo Spot vào mặt hoặc bù +1 đến +2 EV.', 'Che nắng chiếu thẳng vào ống kính để không bị lóa.'],
    foreground: ['Máy sát đất, chụp xuyên qua hoa: tiền cảnh tan thành mảng màu bao quanh mẫu.', 'Mở khẩu lớn nhất và lấy nét vào mắt, không vào hoa.', bg],
    environment: ['Mẫu nhỏ trong khung, khung cảnh kể câu chuyện về nơi chụp.', 'Đặt mẫu ở giao điểm 1/3 và để lối đi, đường chân trời dẫn mắt về phía mẫu.', 'Khép khẩu f/8 để cả mẫu lẫn cảnh đều nét.'],
    silhouette: ['Máy sát đất để dáng người nổi hẳn trên nền trời sáng.', 'Đo sáng vào trời, bù −2 EV: mẫu thành bóng đen, trời giữ màu.', 'Tách tay khỏi thân để đường viền rõ.'],
    shortLight: ['Đứng phía mà mặt mẫu quay đi so với đèn chính: phần mặt gần máy nằm trong bóng.', 'Short light làm mặt gọn hơn, hợp chân dung nam hoặc mặt tròn.'],
    broadLight: ['Đứng cùng phía với đèn chính: phần mặt gần máy được chiếu sáng.', 'Broad light làm mặt đầy đặn, mềm mại hơn.'],
  };
  const w = (T[id] || []).filter(Boolean);
  if (c.clutter) w.push('Coi chừng vật thể ngay sau đầu mẫu; bước sang ngang một chút nếu thấy.');
  return w;
}

function settingsText(dev, st, sceneId) {
  if (dev === 'canon') {
    const c = st.canon; const lens = c.lens === 'nifty' ? 'EF 50mm f/1.8' : `EF-S 18-55 ở ${c.focal}mm`;
    if (st.id === 'silhouette') return `${lens} · Av f/8 · bù −2 EV · đo sáng Evaluative`;
    if (st.id === 'backlit') return `${lens} · Av f/2.8 · đo sáng Spot vào mặt · bù +1⅔ EV`;
    if (sceneId === 'night') return `${lens} · M f/1.8 · 1/100 · ISO 3200`;
    if (sceneId === 'studio') return `${lens} · M f/4 · 1/125 · ISO 400`;
    return `${lens} · Av f/${c.N} · ISO Auto · lấy nét vào mắt`;
  }
  const i = st.iphone; const z = (i.zoom === 0.5 ? '.5' : i.zoom) + '×';
  if (st.id === 'silhouette') return `${z} · Ảnh · chạm vào trời · phơi sáng −1.5`;
  if (st.id === 'backlit') return `${z} · Chân dung · chạm vào mặt · phơi sáng +1`;
  if (sceneId === 'night') return `${z} · ${i.mode === 'portrait' ? 'Chân dung' : 'Ban đêm'} · giữ máy yên`;
  return `${z} · ${i.mode === 'portrait' ? 'Chân dung ƒ' + (i.depthN || 2.8) : 'Ảnh'}`;
}
function applyFor(st, sceneId) {
  const c = { lens: st.canon.lens, focal: st.canon.focal, mode: 'Av', N: st.canon.N, comp: st.canon.comp || 0, meter: st.canon.meter || 'eval', isoAuto: true };
  if (sceneId === 'night') Object.assign(c, { mode: 'M', N: 1.8, t: 1 / 100, iso: 3200, isoAuto: false });
  if (sceneId === 'studio') Object.assign(c, { mode: 'M', N: 4, t: 1 / 125, iso: 400, isoAuto: false });
  const i = { zoom: st.iphone.zoom, mode: st.iphone.mode, comp: st.iphone.comp || 0, depthN: st.iphone.depthN || 2.8 };
  return { canon: c, iphone: i };
}

const firstOf = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
function landscapeSpots(ctx, list) {
  const { scene: S } = ctx;
  return list.filter(sp => !S.walkable || S.walkable(sp.pos[0], sp.pos[1])).map((sp, i) => {
    const p = new THREE.Vector3(sp.pos[0], 0, sp.pos[1]);
    p.y = S.groundAt(p.x, p.z);
    let aim;
    if (sp.aim === 'waterfall') aim = S.waterfall.clone();
    else if (sp.aim === 'sun') aim = new THREE.Vector3(p.x, HEIGHT_EYE[sp.height] + p.y, p.z).addScaledVector(S.sunDir, 1000).add(new THREE.Vector3(0, -S.sunDir.y * 1000 * 0.6, 0));
    else aim = new THREE.Vector3(...sp.aim);
    const apply = sp.apply ? { canon: firstOf(sp.apply.canon), iphone: firstOf(sp.apply.iphone) } : null;
    return { label: 'ABCDEF'[i], style: 'view' + i, title: sp.name, poiX: sp.poi ? 1 / 3 : null, name: `${sp.name} · ${HEIGHT_NAMES[sp.height].toLowerCase()}`, pos: p, height: sp.height, aim, canon: sp.canon, iphone: sp.iphone, why: sp.why, apply, choices: sp.apply, tripod: !!sp.tripod, place: sp.poi ? 'poi' : 'aim', fits: true };
  });
}

// ------------------------------------------------------------------ 3D markers
function labelSprite(text) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(20,16,8,0.85)'; g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#f2b23e'; g.lineWidth = 8; g.stroke();
  g.fillStyle = '#f2b23e'; g.font = '700 72px "Chakra Petch", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, color: new THREE.Color(3, 3, 3) }));
  m.renderOrder = 10;
  return m;
}
export function buildMarkers(spots, S) {
  const g = new THREE.Group(); g.name = 'spot-markers';
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.6, 0.9), transparent: true, opacity: 0.85, depthWrite: false });
  const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.4, 0.6), transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide });
  for (const sp of spots) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.04, 6, 40), glow); ring.rotation.x = -Math.PI / 2; ring.position.copy(sp.pos).add(new THREE.Vector3(0, 0.05, 0)); g.add(ring);
    const h = HEIGHT_EYE[sp.height];
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 8, 1, true), beamMat); beam.position.copy(sp.pos).add(new THREE.Vector3(0, h / 2, 0)); g.add(beam);
    const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.1), glow);
    camBox.position.copy(sp.pos).add(new THREE.Vector3(0, h, 0)); camBox.lookAt(sp.aim); g.add(camBox);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 12), glow); lens.rotation.x = Math.PI / 2; lens.position.z = 0.1; camBox.add(lens);
    const dir = sp.aim.clone().sub(camBox.position).normalize();
    const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 2.2, 6), beamMat); ray.position.copy(camBox.position).addScaledVector(dir, 1.2); ray.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.add(ray);
    const lab = labelSprite(sp.label); lab.position.copy(sp.pos).add(new THREE.Vector3(0, h + 0.45, 0)); lab.scale.setScalar(0.5); g.add(lab);
  }
  g.traverse(o => { o.userData.noRaycast = true; });
  void S;
  return g;
}

// ------------------------------------------------------------------ top-down map
export function drawSpotMap(canvas, { spots, subject, sunDir, player, playerYaw, facing }) {
  const g = canvas.getContext('2d'); const W = canvas.width, H = canvas.height;
  const css = getComputedStyle(document.documentElement);
  const col = (n, d) => css.getPropertyValue(n).trim() || d;
  g.fillStyle = col('--panel2', '#1d2126'); g.fillRect(0, 0, W, H);
  const pts = [subject, player, ...spots.map(s => s.pos)].filter(Boolean);
  const cx = subject ? subject.x : pts.reduce((a, p) => a + p.x, 0) / pts.length, cz = subject ? subject.z : pts.reduce((a, p) => a + p.z, 0) / pts.length;
  const ext = Math.max(4, ...pts.map(p => Math.hypot(p.x - cx, p.z - cz))) * 1.25;
  const k = (Math.min(W, H) / 2 - 18) / ext;
  const X = (p) => W / 2 + (p.x - cx) * k, Y = (p) => H / 2 + (p.z - cz) * k;
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
  for (let r = 1; r <= 4; r++) { g.beginPath(); g.arc(W / 2, H / 2, (Math.min(W, H) / 2 - 18) * r / 4, 0, Math.PI * 2); g.stroke(); }
  if (sunDir) {
    const sx = W / 2 + sunDir.x * (W / 2 - 14) / Math.hypot(sunDir.x, sunDir.z), sy = H / 2 + sunDir.z * (H / 2 - 14) / Math.hypot(sunDir.x, sunDir.z);
    g.fillStyle = '#f2b23e'; g.beginPath(); g.arc(sx, sy, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = col('--muted', '#999'); g.font = '11px "Be Vietnam Pro", sans-serif'; g.textAlign = 'center'; g.fillText('mặt trời', sx, sy + (sy > H / 2 ? -12 : 20));
  }
  for (const s of spots) {
    const a = Math.atan2(s.aim.z - s.pos.z, s.aim.x - s.pos.x);
    g.fillStyle = 'rgba(242,178,62,0.18)'; g.beginPath(); g.moveTo(X(s.pos), Y(s.pos)); g.arc(X(s.pos), Y(s.pos), 44, a - 0.3, a + 0.3); g.closePath(); g.fill();
    g.fillStyle = '#f2b23e'; g.beginPath(); g.arc(X(s.pos), Y(s.pos), 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1406'; g.font = '700 12px "Chakra Petch", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.label, X(s.pos), Y(s.pos) + 1);
  }
  if (subject) {
    g.fillStyle = '#86d4e4'; g.beginPath(); g.arc(X(subject), Y(subject), 7, 0, Math.PI * 2); g.fill();
    if (facing != null) { g.strokeStyle = '#86d4e4'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(subject), Y(subject)); g.lineTo(X(subject) + Math.sin(facing) * 18, Y(subject) + Math.cos(facing) * 18); g.stroke(); }
    g.fillStyle = col('--muted', '#999'); g.font = '11px "Be Vietnam Pro", sans-serif'; g.textBaseline = 'alphabetic'; g.fillText('mẫu', X(subject), Y(subject) - 12);
  }
  if (player) {
    g.save(); g.translate(X(player), Y(player)); g.rotate(-playerYaw);
    g.fillStyle = '#ebe7de'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 6); g.lineTo(-6, 6); g.closePath(); g.fill(); g.restore();
    g.fillStyle = col('--muted', '#999'); g.textAlign = 'center'; g.fillText('bạn', X(player), Y(player) + 20);
  }
}
