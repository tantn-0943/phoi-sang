// Pose library with posing guidance. Angles are degrees [x, y, z] applied in ZXY order:
// +Z raises the model's left arm sideways (−Z the right), −X swings a limb forward,
// −X bends an elbow, +X bends a knee, +X tips the spine/head forward, +Y turns toward the model's left.
// contacts: hands the solver puts onto the body (posesolve.js landmarks), off = extra offset in metres
// (x toward the model's left, y up, z forward). support 'ground': sitting on the floor.
// hipShift [x, z]: pelvis moved over the standing leg; +Z on the hips lifts the model's left hip.
export const PRESET_POSES = [
  {
    id: 'stand', name: 'Đứng tự nhiên', yawOffset: 0,
    // nobody stands perfectly square: a little weight on the left leg, soft knee and elbows, feet turned out
    hipShift: [0.015, 0],
    joints: {
      hips: [0, 0, 3], spine: [-2, 0, -1], chest: [2, 0, -2], neck: [-2, 0, 0], head: [3, 4, 3],
      thighL: [0, 7, -3], thighR: [-5, -8, -3], shinR: [10, 0, 0], footR: [-3, 0, 0],
      upperArmL: [-6, -8, 9], foreArmL: [-18, 0, 0], upperArmR: [-4, 8, -8], foreArmR: [-14, 0, 0],
    },
    guide: ['Đứng thẳng, trọng tâm chia đều hai chân.', 'Thả lỏng vai, hai tay buông tự nhiên, ngón tay hơi cong.', 'Dáng an toàn cho ảnh thẻ, ảnh hồ sơ.'],
    best: 'Ảnh hồ sơ, nửa người',
  },
  {
    id: 'contrapposto', name: 'Dồn trọng tâm (chữ S)', yawOffset: -20,
    // weight on the left leg: pelvis over the left foot with the left hip high, shoulders tilted the other way,
    // right knee bent and turned in with the toes pointed
    hipShift: [0.045, 0],
    joints: {
      hips: [0, 4, 7], spine: [-3, -2, -5], chest: [2, -3, -4], neck: [0, 0, 2], head: [4, 8, 4],
      thighL: [0, 8, -5], thighR: [-14, -4, -1], shinR: [24, 0, 0], footR: [-14, 0, 0],
      upperArmL: [-4, -6, 11], foreArmL: [-22, 0, 0], upperArmR: [-8, 8, -12], foreArmR: [-26, 0, 0],
    },
    guide: ['Dồn trọng lượng lên một chân, chân kia chùng gối và mũi chân hướng về máy.', 'Hông và vai nghiêng ngược chiều nhau để cơ thể thành đường cong chữ S.', 'Xoay người khoảng 20° so với máy, cằm hơi đưa ra trước rồi hạ xuống để tránh nọng cằm.'],
    best: 'Toàn thân, ba phần tư người',
  },
  {
    id: 'handHip', name: 'Tay chống hông', yawOffset: -18,
    // weight on the right leg (right hip high), hand on the left waist, left knee relaxed forward
    hipShift: [-0.04, 0],
    joints: {
      hips: [0, 0, -7], spine: [0, 0, 4], chest: [0, 4, 4], head: [2, 8, 4],
      thighR: [0, -8, 5], thighL: [-13, 4, 1], shinL: [22, 0, 0], footL: [-12, 0, 0],
      upperArmL: [10, -90, 48], foreArmL: [-105, 0, 0],
      upperArmR: [-5, 8, -10], foreArmR: [-20, 0, 0],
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
      // a natural stride: front heel just landing, back heel lifting; the pelvis turns with the front leg
      hips: [0, 6, 0], chest: [0, -8, 0],
      thighL: [-16, 0, 2], shinL: [6, 0, 0], footL: [-4, 0, 0], thighR: [12, 0, -2], shinR: [24, 0, 0], footR: [16, 0, 0],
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
    // knees together and toes slightly in; hands loosely joined at the navel, not lower
    joints: { head: [22, 0, -6], neck: [8, 0, 0], chest: [3, 0, 0], thighL: [-3, -5, -2], thighR: [-3, 5, 2], shinL: [5, 0, 0], shinR: [5, 0, 0], upperArmL: [-14, -45, 10], foreArmL: [-62, 0, 0], upperArmR: [-14, 45, -10], foreArmR: [-62, 0, 0] },
    contacts: [{ hand: 'R', at: 'belly', off: [-0.03, -0.015, 0.02], grip: 0.3 }, { hand: 'L', at: 'belly', off: [0.03, -0.005, 0.05], avoid: 'R', grip: 0.3 }],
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
  // ---- dáng theo ảnh trong bài "45+ cách tạo dáng chụp ảnh" (Bách Hóa Xanh); góc khớp do game dựng lại từ ảnh
  {
    id: 'nonLa', group: 'bhx', name: 'Cầm vành nón lá', yawOffset: -25, hat: 'nonla', hipShift: [0.035, 0],
    joints: { hips: [0, 3, 6], spine: [-2, 0, -3], chest: [1, -4, -3], head: [2, -6, -7], thighL: [0, 7, -5], thighR: [-12, -4, -1], shinR: [20, 0, 0], footR: [-12, 0, 0], upperArmR: [-30, 50, -120], foreArmR: [-95, 0, 0], upperArmL: [2, -8, 10], foreArmL: [-14, 0, 0] },
    contacts: [{ hand: 'R', at: 'hatBrimR', grip: 0.55 }],
    guide: ['Một tay cầm nhẹ vành nón, khuỷu tay mở ra ngoài, không che mặt.', 'Nghiêng đầu về phía tay cầm nón, mắt nhìn ống kính.', 'Người xoay 3/4, một chân trước một chân trụ sau, mũi chân hướng về máy.'],
    best: 'Áo dài, nón lá',
  },
  {
    id: 'tuckHair', group: 'bhx', name: 'Vén tóc, nhắm mắt cười', yawOffset: -15, lookCamera: false, gaze: 'down', expr: { eyes: 'closed', smile: 0.7 }, hipShift: [0.03, 0],
    joints: { hips: [0, 0, 5], chest: [2, -3, -3], head: [8, -10, -10], thighL: [0, 6, -4], thighR: [-10, -6, -1], shinR: [16, 0, 0], upperArmR: [-40, 60, -60], foreArmR: [-120, 0, 0], upperArmL: [-15, -40, 8], foreArmL: [-70, 0, 0] },
    contacts: [{ hand: 'R', at: 'templeR', off: [0, 0, -0.03], grip: 0.3 }, { hand: 'L', at: 'belly', off: [0.06, 0.03, 0.02], grip: 0.3 }],
    guide: ['Một tay vén nhẹ tóc ra sau tai, khuỷu tay hạ thấp.', 'Nhắm mắt, cười mỉm, hơi cúi và nghiêng đầu về phía tay.', 'Tay kia đặt hờ trước bụng.'],
    best: 'Áo dài, chân dung cận',
  },
  {
    id: 'bouquetSide', group: 'bhx', name: 'Ôm hoa nghiêng người', yawOffset: -70, props: [{ hand: 'R', item: 'bouquet' }], hipShift: [0.02, 0],
    joints: { chest: [4, 10, 0], head: [2, 25, 4], upperArmR: [-40, 30, -10], foreArmR: [-110, 0, 0], upperArmL: [-35, -30, 10], foreArmL: [-100, 0, 0], thighR: [-8, -4, -1], shinR: [12, 0, 0] },
    contacts: [{ hand: 'R', at: 'chestFront', off: [0, -0.03, 0.09], grip: 0.85 }, { hand: 'L', at: 'chestFront', off: [0.03, -0.13, 0.08], avoid: 'R', grip: 0.6 }],
    guide: ['Ôm bó hoa trước ngực, hai tay đỡ cuống hoa.', 'Xoay người nghiêng sang một bên, quay mặt lại nhìn ống kính hoặc nhìn bó hoa.', 'Lưng thẳng, vai thả lỏng.'],
    best: 'Áo dài, vườn hoa',
  },
  {
    id: 'bookChest', group: 'bhx', name: 'Ôm sách trước ngực', yawOffset: -15, props: [{ hand: 'L', item: 'book' }], hipShift: [0.025, 0],
    joints: { hips: [0, 0, 4], head: [2, 6, 4], upperArmL: [-20, -40, 6], foreArmL: [-115, 0, 0], upperArmR: [-30, 40, -10], foreArmR: [-125, 0, 0], thighR: [-8, -5, -1], shinR: [12, 0, 0] },
    contacts: [{ hand: 'L', at: 'chestFront', off: [0.05, -0.08, 0.05], grip: 0.5 }, { hand: 'R', at: 'chin', off: [0, -0.035, 0], grip: 0.55, palm: [0, 0, -1] }],
    guide: ['Một tay ôm sách áp vào ngực.', 'Tay kia chạm nhẹ cằm hoặc cổ áo.', 'Đứng thẳng lưng, mắt nhìn ống kính.'],
    best: 'Áo dài, trường học',
  },
  {
    id: 'shadeSun', group: 'bhx', name: 'Lấy tay che nắng', yawOffset: -30, lookCamera: false, gaze: 'away', hipShift: [0.035, 0],
    joints: { hips: [0, 3, 6], chest: [-2, -3, -3], head: [-12, 18, 2], thighL: [0, 7, -5], thighR: [-12, -5, -1], shinR: [20, 0, 0], footR: [-12, 0, 0], upperArmR: [-60, 30, -60], foreArmR: [-100, 0, 0], upperArmL: [0, -6, 10], foreArmL: [-15, 0, 0] },
    contacts: [{ hand: 'R', at: 'brow', off: [0, 0.03, 0.05], palm: [0, -1, 0.2], grip: 0.15 }],
    guide: ['Một tay đưa lên trán như che nắng, lòng bàn tay úp xuống.', 'Ngước nhìn ra xa, không nhìn ống kính.', 'Hợp nắng chiều, cánh đồng cỏ lau.'],
    best: 'Ngoài trời, cỏ lau',
  },
  {
    id: 'flowerHair', group: 'bhx', name: 'Cài hoa lên tóc', yawOffset: -10, hat: 'flower', hipShift: [0.02, 0],
    joints: { head: [3, -6, -9], chest: [0, -2, -3], upperArmR: [-40, 50, -120], foreArmR: [-110, 0, 0], upperArmL: [0, -6, 10], foreArmL: [-14, 0, 0], thighR: [-8, -5, -1], shinR: [12, 0, 0] },
    contacts: [{ hand: 'R', at: 'templeR', off: [0, 0.06, 0], grip: 0.35 }],
    guide: ['Một tay giơ lên chạm vào hoa cài trên tóc.', 'Nghiêng đầu về phía tay, mắt nhìn thẳng ống kính.', 'Nền lá xanh hoặc tường hoa làm hậu cảnh.'],
    best: 'Vườn hoa, chân dung',
  },
  {
    id: 'lookBackWalk', group: 'bhx', name: 'Quay lưng ngoái lại', yawOffset: 165,
    joints: { hips: [0, -8, 0], chest: [0, 22, 0], neck: [0, 15, 0], head: [0, 25, 4], thighL: [-14, 0, 2], shinL: [6, 0, 0], thighR: [10, 0, -2], shinR: [22, 0, 0], footR: [14, 0, 0], upperArmL: [6, 0, 14], foreArmL: [-12, 0, 0], upperArmR: [-6, 0, -16], foreArmR: [-12, 0, 0] },
    guide: ['Quay lưng về phía máy, bước chậm như đang đi.', 'Xoay vai và đầu ngoái lại nhìn ống kính qua vai.', 'Tay thả hơi rời khỏi thân; rất hợp váy dài bay nhẹ.'],
    best: 'Đồng hoa, váy dài',
  },
  {
    id: 'walkToward', group: 'bhx', name: 'Vừa đi vừa chụp', yawOffset: 8,
    joints: { hips: [0, 5, 0], chest: [0, -6, 0], head: [2, 0, 3], thighL: [-14, 0, 2], shinL: [6, 0, 0], footL: [-4, 0, 0], thighR: [10, 0, -2], shinR: [22, 0, 0], footR: [14, 0, 0], upperArmL: [8, 0, 16], foreArmL: [-14, 0, 0], upperArmR: [-8, 0, -18], foreArmR: [-16, 0, 0] },
    guide: ['Bước chậm về phía máy, hai tay hơi dang ra hai bên cho dáng thoải mái.', 'Cười tự nhiên, chụp liên tiếp và chọn khung chân đẹp nhất.', 'Lối đi thẳng hoặc đường mòn làm đường dẫn hướng.'],
    best: 'Đường làng, toàn thân',
  },
  {
    id: 'armUpHair', group: 'bhx', name: 'Tay vuốt tóc ra sau', yawOffset: -40, hipShift: [0.03, 0],
    joints: { hips: [0, 2, 6], chest: [-3, 4, -2], head: [-4, 10, 6], thighL: [0, 7, -5], thighR: [-10, -4, -1], shinR: [16, 0, 0], upperArmR: [-30, 70, -150], foreArmR: [-110, 0, 0], upperArmL: [4, -8, 12], foreArmL: [-16, 0, 0] },
    contacts: [{ hand: 'R', at: 'crown', off: [-0.02, 0, 0], grip: 0.35 }],
    guide: ['Một tay đưa qua đầu, vuốt tóc ra sau gáy.', 'Ngực mở, cằm hơi nâng, mắt nhìn ống kính.', 'Hợp áo croptop, ban công, nền trời.'],
    best: 'Ban công, nửa người',
  },
  {
    id: 'jump', group: 'bhx', name: 'Nhảy lên cao', yawOffset: 20, air: 0.32, expr: { smile: 0.8 },
    joints: { spine: [-6, 0, 0], head: [-6, 0, 0], thighL: [-55, 0, 6], shinL: [80, 0, 0], footL: [10, 0, 0], thighR: [20, 0, -6], shinR: [95, 0, 0], footR: [25, 0, 0], upperArmL: [-30, 0, 120], foreArmL: [-20, 0, 0], upperArmR: [-10, 0, -100], foreArmR: [-30, 0, 0] },
    guide: ['Bật nhảy, co một chân lên trước, chân kia gập ra sau.', 'Chụp liên tiếp với tốc độ 1/1000 s trở lên để đóng băng chuyển động.', 'Hạ máy thấp (phím C) để dáng bay cao trên nền trời.'],
    best: 'Ngoài trời, nền trời',
  },
  {
    id: 'crossLegs', group: 'bhx', name: 'Đứng chéo chân', yawOffset: -15, hipShift: [0.03, 0],
    joints: { hips: [0, 0, 5], chest: [0, -2, -3], head: [3, 6, 4], thighL: [0, 4, -5], thighR: [-6, -6, 12], shinR: [8, 0, 0], footR: [-10, 0, 0], upperArmL: [-10, -30, 8], foreArmL: [-60, 0, 0], upperArmR: [-10, 30, -8], foreArmR: [-60, 0, 0] },
    contacts: [{ hand: 'R', at: 'belly', off: [-0.02, -0.12, 0.05], grip: 0.35 }, { hand: 'L', at: 'belly', off: [0.02, -0.13, 0.07], avoid: 'R', grip: 0.35 }],
    guide: ['Đứng trụ một chân, chân kia bắt chéo phía trước, mũi chân chạm đất.', 'Hai tay đan hờ phía trước, vai thả lỏng.', 'Dáng thon gọn, hợp váy và quần ống suông.'],
    best: 'Toàn thân, thời trang',
  },
  {
    id: 'pockets', group: 'bhx', name: 'Hai tay đút túi', yawOffset: -20, hipShift: [0.03, 0],
    joints: { hips: [0, 0, 5], chest: [0, -3, -2], head: [2, 8, 4], thighL: [0, 6, -5], thighR: [-10, -6, 0], shinR: [16, 0, 0], footR: [-10, 0, 0], upperArmL: [-4, -10, 14], foreArmL: [-40, 0, 0], upperArmR: [-4, 10, -14], foreArmR: [-40, 0, 0] },
    contacts: [{ hand: 'L', at: 'pocketL', gap: -0.6, grip: 0.5 }, { hand: 'R', at: 'pocketR', gap: -0.6, grip: 0.5 }],
    guide: ['Hai tay đút hờ túi quần trước, ngón cái để ngoài.', 'Dồn trọng tâm một chân, đầu hơi nghiêng.', 'Hợp quần jean, áo khoác; dáng tự tin.'],
    best: 'Đường phố, nửa người',
  },
  {
    id: 'tiltLean', group: 'bhx', name: 'Nghiêng nhẹ người', yawOffset: -10, hipShift: [-0.045, 0],
    joints: { hips: [0, 0, -8], spine: [0, 0, 6], chest: [0, 0, 6], head: [3, 6, 10], thighR: [0, -6, 6], thighL: [-8, 6, -2], shinL: [14, 0, 0], footL: [-8, 0, 0], upperArmL: [-4, -8, 12], foreArmL: [-20, 0, 0], upperArmR: [-4, 8, -12], foreArmR: [-24, 0, 0] },
    guide: ['Dồn hông sang một bên, thân trên nghiêng nhẹ về phía ngược lại.', 'Đầu nghiêng theo thân, cười nhẹ.', 'Dáng mềm mại, hợp váy.'],
    best: 'Váy, toàn thân',
  },
  {
    id: 'skyLook', group: 'bhx', name: 'Ngửa mặt nhắm mắt', yawOffset: 35, lookCamera: false, gaze: 'away', expr: { eyes: 'closed', smile: 0.5 }, hipShift: [0.02, 0],
    joints: { spine: [-4, 0, 0], chest: [-6, 0, 0], neck: [-10, 0, 0], head: [-16, 6, 4], upperArmL: [8, 0, 12], foreArmL: [-10, 0, 0], upperArmR: [8, 0, -12], foreArmR: [-10, 0, 0], thighR: [-6, -6, -2], shinR: [10, 0, 0] },
    guide: ['Hơi ngửa mặt lên trời và nhắm mắt.', 'Hai tay thả lỏng, hơi đưa ra sau.', 'Đẹp nhất khi nắng chiếu lên mặt; chụp góc nghiêng.'],
    best: 'Vườn hoa, nắng chiều',
  },
  {
    id: 'twirl', group: 'bhx', name: 'Tung váy', yawOffset: 15, expr: { smile: 0.7 },
    joints: { hips: [0, -6, 0], chest: [0, 14, 0], head: [2, -10, 6], thighL: [0, 6, -3], thighR: [12, -10, -4], shinR: [30, 0, 0], footR: [24, 0, 0], upperArmL: [-10, 0, 35], foreArmL: [-20, 0, 0], upperArmR: [-10, 0, -35], foreArmR: [-20, 0, 0] },
    contacts: [{ hand: 'L', at: 'limb:thighL:0.3:out', off: [0.1, 0.03, 0.03], grip: 0.55 }, { hand: 'R', at: 'limb:thighR:0.3:out', off: [-0.1, 0.03, 0.03], grip: 0.55 }],
    guide: ['Hai tay nắm nhẹ hai bên tà váy kéo xòe ra.', 'Xoay người, một chân nhón ra sau.', 'Chụp liên tiếp khi váy đang bay; đẹp nhất với váy xòe.'],
    best: 'Váy, toàn thân',
  },
  {
    id: 'chinHands', group: 'bhx', name: 'Hai tay chống cằm', yawOffset: 0, expr: { smile: 0.6 },
    joints: { head: [4, 0, 8], chest: [4, 0, 0], upperArmL: [-50, -40, 10], foreArmL: [-140, 0, 0], upperArmR: [-50, 40, -10], foreArmR: [-140, 0, 0] },
    contacts: [{ hand: 'R', at: 'chin', with: 'knuckles', off: [-0.03, -0.005, 0], grip: 0.9, palm: [0.3, -0.3, -1], gap: 0.6 }, { hand: 'L', at: 'chin', with: 'knuckles', off: [0.03, -0.005, 0], grip: 0.9, palm: [-0.3, -0.3, -1], gap: 0.6, avoid: 'R' }],
    guide: ['Hai tay nắm hờ chống dưới cằm, khuỷu khép trước ngực.', 'Nghiêng đầu, mắt nhìn ống kính, nét mặt ngô nghê, dễ thương.', 'Dành cho chân dung cận.'],
    best: 'Chân dung cận',
  },
];

export const POSE_SHORT_GUIDE = [
  'Một chân trước, một chân trụ sau; hướng mũi chân về phía ống kính để chân trông dài hơn.',
  'Không ép sát tay vào người: thả lỏng tay, đặt nhẹ lên đùi hoặc hông để có khoảng trống.',
  'Giữ lưng thẳng. Dáng xoay nghiêng thì chụp 3/4 người là đẹp nhất.',
  'Ngồi ghế chỉ ngồi khoảng 1/3 mặt ghế, chân đưa nhẹ ra trước.',
  'Đặt mẫu cách hậu cảnh càng xa thì nền càng mờ.',
  'Chụp chân dung ở ngang tầm mắt mẫu; chụp hơi cao làm mặt thon, chụp thấp làm chân dài.',
  'Không cắt khung ở khớp (cổ chân, đầu gối, khuỷu tay, cổ tay).',
  'Chừa khoảng trống phía trước hướng nhìn của mẫu.',
];
