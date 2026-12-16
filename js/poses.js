// Pose library with posing guidance. Angles are degrees [x, y, z] applied in ZXY order:
// +Z raises the model's left arm sideways (−Z the right), −X swings a limb forward,
// −X bends an elbow, +X bends a knee, +X tips the spine/head forward, +Y turns toward the model's left.
// contacts: hands the solver puts onto the body (posesolve.js landmarks), off = extra offset in metres
// (x toward the model's left, y up, z forward). support 'ground': sitting on the floor.
export const PRESET_POSES = [
  {
    id: 'stand', name: 'Đứng tự nhiên', yawOffset: 0,
    joints: { upperArmL: [0, 0, 7], upperArmR: [0, 0, -7], foreArmL: [-8, 0, 0], foreArmR: [-8, 0, 0] },
    guide: ['Đứng thẳng, trọng tâm chia đều hai chân.', 'Thả lỏng vai, hai tay buông tự nhiên, ngón tay hơi cong.', 'Dáng an toàn cho ảnh thẻ, ảnh hồ sơ.'],
    best: 'Ảnh hồ sơ, nửa người',
  },
  {
    id: 'contrapposto', name: 'Dồn trọng tâm (chữ S)', yawOffset: -20,
    joints: {
      hips: [0, 0, -5], spine: [0, 0, 4], chest: [0, 0, 3], head: [0, 6, -5],
      thighL: [-2, 0, 2], thighR: [-12, 0, -5], shinR: [20, 0, 0], footR: [-8, 0, 0],
      upperArmL: [0, 0, 9], foreArmL: [-14, 0, 0], upperArmR: [4, 0, -10], foreArmR: [-22, 0, 0],
    },
    guide: ['Dồn trọng lượng lên một chân, chân kia chùng gối và mũi chân hướng về máy.', 'Hông và vai nghiêng ngược chiều nhau để cơ thể thành đường cong chữ S.', 'Xoay người khoảng 20° so với máy, cằm hơi đưa ra trước rồi hạ xuống để tránh nọng cằm.'],
    best: 'Toàn thân, ba phần tư người',
  },
  {
    id: 'handHip', name: 'Tay chống hông', yawOffset: -18,
    joints: {
      hips: [0, 0, -4], head: [0, 8, 4],
      upperArmL: [10, -90, 48], foreArmL: [-105, 0, 0],
      upperArmR: [0, 0, -7], foreArmR: [-12, 0, 0], thighR: [-8, 0, -3], shinR: [12, 0, 0],
    },
    contacts: [{ hand: 'L', at: 'waistL', off: [0, 0, -0.015], grip: 0.2 }],
    guide: ['Đặt một tay lên hông, khuỷu tay mở ra sau chứ không chĩa vào ống kính.', 'Khoảng trống giữa tay và eo làm dáng người thon gọn hơn.', 'Tay còn lại buông lỏng, vai bên chống hơi hạ xuống.'],
    best: 'Toàn thân, thời trang',
  },
  {
    id: 'overShoulder', name: 'Ngoái nhìn qua vai', yawOffset: 155, lookCamera: true,
    joints: {
      chest: [0, -28, 0], neck: [0, -20, 0], head: [-4, -28, 0],
      upperArmL: [0, 0, 6], upperArmR: [0, 0, -6], foreArmL: [-10, 0, 0], foreArmR: [-10, 0, 0], thighL: [-6, 0, 0], shinL: [10, 0, 0],
    },
    guide: ['Quay lưng về máy rồi xoay vai và đầu, nhìn lại qua vai.', 'Mắt nhìn thẳng ống kính, cằm gần chạm vai.', 'Rất hợp khi ngược sáng: tóc và vai được viền sáng.'],
    best: 'Ngược sáng, nửa người',
  },
  {
    id: 'walk', name: 'Bước đi', yawOffset: 20,
    joints: {
      thighL: [-22, 0, 2], shinL: [8, 0, 0], thighR: [18, 0, -2], shinR: [32, 0, 0], footR: [14, 0, 0],
      upperArmL: [16, 0, 8], upperArmR: [-16, 0, -8], foreArmL: [-20, 0, 0], foreArmR: [-18, 0, 0], head: [0, -12, 0],
    },
    guide: ['Bước chậm về phía máy, chân sau vừa nhấc gót.', 'Tay đánh tự nhiên ngược chiều chân.', 'Chụp liên tiếp và chọn khung chân duỗi đẹp nhất.'],
    best: 'Đường phố, toàn thân',
  },
  {
    id: 'armsCrossed', name: 'Khoanh tay tự tin', yawOffset: 25,
    joints: { upperArmL: [-25, -60, 12], foreArmL: [-112, 0, 0], upperArmR: [-25, 60, -12], foreArmR: [-112, 0, 0], head: [-3, -10, 0], thighR: [-6, 0, -4], shinR: [10, 0, 0] },
    // right forearm underneath, its hand on the front of the left arm; the left forearm crosses in front of it
    contacts: [{ hand: 'R', at: 'limb:upperArmL:0.62:front', off: [0, -0.02, -0.01], grip: 0.45 }, { hand: 'L', at: 'limb:upperArmR:0.5:out', avoid: 'R', grip: 0.45 }],
    guide: ['Khoanh tay hờ, không ép chặt vào ngực.', 'Đứng chéo khoảng 30° so với máy, quay mặt lại nhìn ống kính.', 'Thả vai xuống, nụ cười nhẹ để không bị "khó gần".'],
    best: 'Chân dung doanh nhân, nửa người',
  },
  {
    id: 'hairTouch', name: 'Tay chạm tóc', yawOffset: -15,
    joints: { upperArmR: [-35, 75, -125], foreArmR: [-115, 0, 0], upperArmL: [0, 0, 8], foreArmL: [-12, 0, 0], head: [0, 6, 8], chest: [0, 0, 3] },
    contacts: [{ hand: 'R', at: 'templeR', off: [0, 0.02, -0.02], grip: 0.3 }],
    guide: ['Một tay chạm nhẹ vào tóc, khuỷu tay mở ra ngoài khung mặt.', 'Nghiêng đầu nhẹ về phía tay đang nâng.', 'Đừng che mặt: bàn tay đặt ở thái dương hoặc sau tai.'],
    best: 'Chân dung cận, nửa người',
  },
  {
    id: 'thinking', name: 'Tay chạm cằm', yawOffset: 22,
    joints: { upperArmR: [-55, 55, -15], foreArmR: [-128, 0, 0], upperArmL: [-20, -80, 10], foreArmL: [-95, 0, 0], head: [4, -6, -4] },
    // right hand under the chin, the left hand cups the right elbow
    // the chin rests on the knuckles of a loose fist, palm toward the throat
    contacts: [{ hand: 'R', at: 'chin', with: 'knuckles', grip: 0.95, palm: [0, -0.35, -1], gap: 0.6 }, { hand: 'L', at: 'limb:foreArmR:0.08:down', grip: 0.45 }],
    guide: ['Tay đỡ nhẹ dưới cằm, không tì mạnh làm biến dạng má.', 'Tay còn lại vắt ngang eo làm điểm tựa.', 'Hợp với ánh sáng bên (split, Rembrandt) trong studio.'],
    best: 'Studio, cận mặt',
  },
  {
    id: 'joy', name: 'Giơ tay vui tươi', yawOffset: 0,
    joints: { upperArmL: [-10, 0, 150], upperArmR: [-10, 0, -150], foreArmL: [-18, 0, 0], foreArmR: [-18, 0, 0], head: [-12, 0, 0], spine: [-4, 0, 0], thighR: [-10, 0, -6], shinR: [14, 0, 0] },
    guide: ['Giơ hai tay chữ V, ngẩng mặt về phía bầu trời.', 'Dáng rõ đường viền, rất hợp chụp bóng đổ (silhouette).', 'Tách tay khỏi thân để bóng không dính vào nhau.'],
    best: 'Silhouette, hoàng hôn',
  },
  {
    id: 'shy', name: 'Nhìn xuống e ấp', yawOffset: -10, gaze: 'down', lookCamera: false,
    joints: { head: [22, 0, -6], neck: [8, 0, 0], upperArmL: [-14, -45, 10], foreArmL: [-62, 0, 0], upperArmR: [-14, 45, -10], foreArmR: [-62, 0, 0] },
    contacts: [{ hand: 'R', at: 'belly', off: [-0.03, -0.075, 0.02], grip: 0.3 }, { hand: 'L', at: 'belly', off: [0.03, -0.06, 0.05], avoid: 'R', grip: 0.3 }],
    guide: ['Hai tay đan nhẹ trước bụng, cúi mặt và nhìn xuống.', 'Giữ vai mở để dáng không bị gù.', 'Ánh sáng mềm phía trên mặt giúp lông mi và má lên đẹp.'],
    best: 'Áo dài, ảnh kể chuyện',
  },
  {
    id: 'sitBench', name: 'Ngồi ghế', yawOffset: 0, seat: true, hipsDrop: 0.36,
    joints: { thighL: [-86, 0, 5], thighR: [-86, 0, -5], shinL: [80, 0, 0], shinR: [80, 0, 0], spine: [6, 0, 0], upperArmL: [-32, 0, 8], upperArmR: [-32, 0, -8], foreArmL: [-42, 0, 0], foreArmR: [-42, 0, 0] },
    contacts: [{ hand: 'L', at: 'limb:thighL:0.62:up', grip: 0.25 }, { hand: 'R', at: 'limb:thighR:0.62:up', grip: 0.25 }],
    guide: ['Ngồi lên nửa trước mặt ghế, lưng thẳng, hơi đổ người về trước.', 'Đặt tay hờ lên đùi, hai gối khép và chếch về một bên.', 'Cần ghế hoặc ghế đẩu (công viên, studio). Đặt mẫu cạnh ghế bằng nút Di chuyển mẫu.'],
    best: 'Công viên, studio',
  },
  {
    id: 'sitGround', name: 'Ngồi bệt ôm gối', yawOffset: 30, hipsDrop: 0.8, support: 'ground',
    // pelvis rolled back, thighs 40° above horizontal, shins near vertical; the solver plants the feet
    joints: { hips: [-12, 0, 0], spine: [14, 0, 0], chest: [6, 0, 0], thighL: [-114, 0, 10], thighR: [-114, 0, -10], shinL: [128, 0, 0], shinR: [128, 0, 0], footL: [-8, 0, 0], footR: [-8, 0, 0], upperArmL: [-62, 0, 12], upperArmR: [-62, 0, -12], foreArmL: [-45, 0, 0], foreArmR: [-45, 0, 0], head: [-14, 0, 0] },
    contacts: [{ hand: 'L', at: 'knees', off: [0.03, -0.03, 0], grip: 0.55 }, { hand: 'R', at: 'knees', off: [-0.03, -0.05, 0.005], grip: 0.55 }],
    guide: ['Ngồi xuống đất, co gối và vòng tay ôm lấy.', 'Hạ máy xuống ngang tầm mắt mẫu (phím C) để ảnh gần gũi.', 'Hợp bãi cỏ, bãi biển.'],
    best: 'Bãi biển, công viên',
  },
];

export const POSE_SHORT_GUIDE = [
  'Đặt mẫu cách hậu cảnh càng xa thì nền càng mờ.',
  'Chụp chân dung ở ngang tầm mắt mẫu; chụp hơi cao làm mặt thon, chụp thấp làm chân dài.',
  'Không cắt khung ở khớp (cổ chân, đầu gối, khuỷu tay, cổ tay).',
  'Chừa khoảng trống phía trước hướng nhìn của mẫu.',
];
