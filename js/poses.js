// The neutral standing pose every model starts in. All other poses are built one reviewed photo at a time
// (photolib.js). Pose conventions, shared with photolib.js: Angles are degrees [x, y, z] applied in ZXY order:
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
