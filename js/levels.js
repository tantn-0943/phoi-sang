// Levels: a scene, a brief, objectives the scorer checks, and paid hints.
export const HINT_COST = [5, 10, 15, 20];
export const SPOT_HINT = 3; // index of the paid "good camera positions" hint

export const LEVELS = [
  {
    id: 'p1', cat: 'portrait', scene: 'park', title: 'Chân dung giờ vàng', model: 'vrm-hina', pose: 'contrapposto',
    brief: 'Nắng chiều xiên thấp. Chụp Hina nửa người hoặc ba phần tư, mắt thật nét, hậu cảnh hàng cây mờ thành mảng màu.',
    objectives: [
      { id: 'faceVisible', text: 'Thấy rõ mặt mẫu' },
      { id: 'eyeSharp', text: 'Mắt mẫu nét (nhòe ≤ 2 px)', max: 2 },
      { id: 'bgBlur', text: 'Hậu cảnh mờ (vòng nhòe ≥ 9 px)', min: 9 },
      { id: 'thirds', text: 'Bố cục có chủ đích: đường 1/3, tỷ lệ vàng hoặc chính giữa cân đối' },
      { id: 'faceExposure', text: 'Mặt đủ sáng, không cháy', lo: 0.37, hi: 0.78 },
    ],
    hints: [
      'Khẩu độ càng mở (số f nhỏ: f/1.8–f/2.8), dùng tiêu cự dài và đứng gần mẫu thì nền càng mờ. Ống EF 50mm f/1.8 làm việc này rất tốt; iPhone thì chuyển sang chế độ Chân dung.',
      'Click thẳng vào mắt mẫu để lấy nét (bật Nhận diện mắt). Bật lưới 1/3 và đặt mắt mẫu lên đường ngang phía trên.',
      'Cài đặt gợi ý: Canon chế độ Av, EF 50mm, f/2, ISO 100, đứng cách mẫu 3–4 m. iPhone: Chân dung 2×, độ sâu f/2.8.',
    ],
  },
  {
    id: 'p2', cat: 'portrait', scene: 'park', title: 'Ngược sáng viền tóc', model: 'vrm-hina', pose: 'overShoulder',
    brief: 'Đưa mặt trời ra sau lưng mẫu để tóc và vai có viền sáng, nhưng mặt vẫn phải đủ sáng.',
    objectives: [
      { id: 'backlit', text: 'Mặt trời ở phía sau mẫu (ngược sáng)' },
      { id: 'faceVisible', text: 'Thấy rõ mặt mẫu' },
      { id: 'faceExposure', text: 'Mặt đủ sáng dù ngược sáng', lo: 0.36, hi: 0.78 },
      { id: 'eyeSharp', text: 'Mắt nét (≤ 2.5 px)', max: 2.5 },
    ],
    hints: [
      'Đi vòng quanh mẫu (WASD) cho tới khi mặt trời nằm phía sau lưng mẫu, gần mép khung.',
      'Máy đo sáng bị nền trời đánh lừa nên mặt sẽ tối. Đổi sang đo sáng Spot vào mặt hoặc bù sáng +1 đến +2 EV.',
      'Canon: Av f/2.8, đo sáng Spot, bù +1⅔ EV. iPhone: chạm vào mặt mẫu rồi kéo thanh phơi sáng lên +1.',
    ],
  },
  {
    id: 'p3', cat: 'portrait', scene: 'park', title: 'Đóng băng bước đi', model: 'vrm-hina', walking: true,
    brief: 'Hina đi bộ đều trên lối sỏi. Bắt trọn một bước chân, toàn thân sắc nét, không nhòe chuyển động.',
    objectives: [
      { id: 'freeze', text: 'Không nhòe chuyển động (≤ 1.5 px)', max: 1.5 },
      { id: 'eyeSharp', text: 'Mặt nét dù mẫu đang di chuyển (≤ 3 px)', max: 3 },
      { id: 'fullBody', text: 'Thấy trọn người từ đầu tới chân' },
    ],
    hints: [
      'Người đi bộ ~1.3 m/s. Ở 1/60s bước chân đã nhòe; cần 1/500s trở lên (chế độ Tv).',
      'Dùng AF AI Servo để máy bám nét liên tục; One Shot chỉ khóa nét một lần nên mẫu sẽ đi ra khỏi vùng nét.',
      'Canon: Tv 1/800, ISO Auto, AF AI Servo, đứng chéo 45° so với lối đi. iPhone: tốc độ tự động thường đủ nhanh dưới nắng.',
    ],
  },
  {
    id: 'p4', cat: 'portrait', scene: 'night', title: 'Chân dung đèn lồng', model: 'vrm-hina', pose: 'thinking',
    brief: 'Phố đêm chỉ khoảng EV 4.5. Chụp cầm tay sao cho mặt nét, đủ sáng và hàng đèn lồng phía sau tan thành bokeh.',
    objectives: [
      { id: 'eyeSharp', text: 'Mắt nét khi cầm tay (≤ 2.5 px)', max: 2.5 },
      { id: 'faceExposure', text: 'Mặt đủ sáng', lo: 0.33, hi: 0.78 },
      { id: 'bgBlur', text: 'Đèn lồng phía sau thành bokeh (≥ 8 px)', min: 8 },
      { id: 'noise', text: 'Nhiễu chấp nhận được', max: 0.07 },
    ],
    hints: [
      'Thiếu sáng: mở khẩu tối đa trước, rồi tăng ISO. Tốc độ không nên chậm hơn 1/(2 × tiêu cự tương đương) khi cầm tay.',
      'Đứng sao cho hàng đèn lồng ở xa phía sau mẫu: đèn càng xa và khẩu càng mở thì bokeh càng to tròn.',
      'Canon: M, EF 50mm f/1.8, 1/100, ISO 1600–3200. iPhone: chế độ Chân dung 1× hoặc 2×, giữ máy yên.',
    ],
  },
  {
    id: 'p5', cat: 'portrait', scene: 'studio', title: 'Chân dung studio cổ điển', model: 'vrm-hina', pose: 'stand',
    brief: 'Ánh sáng Rembrandt, nền xám. Chụp đầu và vai với tiêu cự chân dung, cả hai mắt cùng nét.',
    objectives: [
      { id: 'focal', text: 'Tiêu cự tương đương 70–135mm', lo: 70, hi: 135 },
      { id: 'headshot', text: 'Khung đầu và vai (đầu chiếm 18–45% chiều cao)', lo: 0.18, hi: 0.45 },
      { id: 'bothEyes', text: 'Cả hai mắt nét (≤ 2 px)', max: 2 },
      { id: 'lowISO', text: 'ISO ≤ 400', max: 400 },
      { id: 'faceExposure', text: 'Phơi sáng mặt chuẩn', lo: 0.42, hi: 0.75 },
    ],
    hints: [
      'Tiêu cự 85–135mm (tương đương) cho khuôn mặt cân đối: EF 50mm trên 800D thành 80mm; hoặc 55–250 ở khoảng 60–80mm; iPhone dùng 3×.',
      'Ở khoảng cách gần, f/1.8 chỉ nét được một mắt. Khép f/4 để cả hai mắt cùng nét, bù lại bằng ISO 400.',
      'Đèn studio khoảng EV 9: Canon M, 1/125, f/4, ISO 400, ống 50mm, đứng cách 1.5–2 m. iPhone: 3×, chế độ Ảnh.',
    ],
  },
  {
    id: 'p6', cat: 'portrait', scene: 'beach', title: 'Bóng đổ hoàng hôn', model: 'vrm-hina', pose: 'joy',
    brief: 'Đặt Hina trước mặt trời đang lặn. Mẫu thành bóng đen sắc nét, bầu trời giữ được màu cam rực.',
    objectives: [
      { id: 'silhouette', text: 'Mẫu tối thành bóng, trời sáng rõ' },
      { id: 'sunInFrame', text: 'Mặt trời hoặc vùng trời rực nhất trong khung' },
      { id: 'fullBody', text: 'Thấy trọn dáng người' },
      { id: 'level', text: 'Đường chân trời thẳng (≤ 1.5°)', max: 1.5 },
    ],
    hints: [
      'Bóng đổ nghĩa là phơi sáng cho bầu trời, không phải cho người. Đo sáng vào vùng trời sáng.',
      'Bù sáng −1.5 đến −2 EV. Hạ thấp máy (phím C) để dáng người nổi hẳn trên nền trời.',
      'Canon: Av f/8, bù −2 EV, ISO 100, WB Nắng. iPhone: chạm vào trời rồi kéo phơi sáng xuống −1.5.',
    ],
  },
  {
    id: 'l1', cat: 'landscape', scene: 'lake', title: 'Hồ núi tĩnh lặng', model: null,
    brief: 'Một khung phong cảnh kinh điển: đường mép hồ thẳng, nằm trên đường 1/3, từ đá gần đến núi xa đều nét.',
    objectives: [
      { id: 'level', text: 'Đường chân trời thẳng (≤ 1°)', max: 1 },
      { id: 'horizonThirds', text: 'Mép hồ nằm gần đường 1/3' },
      { id: 'deepFocus', text: 'Gần đến xa đều nét (≤ 2.5 px)', max: 2.5 },
      { id: 'lowISO', text: 'ISO ≤ 200', max: 200 },
      { id: 'focal', text: 'Góc rộng (≤ 35mm tương đương)', lo: 0, hi: 35 },
    ],
    hints: [
      'Phong cảnh cần độ sâu trường ảnh lớn: khép f/8–f/11 và lấy nét vào khoảng 1/3 cảnh (gần khoảng cách siêu tiêu cự).',
      'Nghiêng máy (Q/E) cho tới khi thước cân bằng chuyển xanh. Bật lưới và đặt mép hồ trên đường ngang 1/3.',
      'Canon: EF-S 18-55 ở 18mm, Av f/11, ISO 100, lấy nét khoảng 8 m. iPhone: 0.5× hoặc 1×, chạm lấy nét vào giữa cảnh.',
    ],
  },
  {
    id: 'l2', cat: 'landscape', scene: 'lake', title: 'Thác nước mượt như lụa', model: null,
    brief: 'Biến dòng thác bên trái hồ thành dải lụa trắng bằng phơi sáng dài, trong khi núi đá vẫn sắc nét.',
    objectives: [
      { id: 'poiInFrame', text: 'Thác nước nằm trong khung', poi: 'thác nước' },
      { id: 'longExposure', text: 'Tốc độ ≥ 1/2 giây', min: 0.5 },
      { id: 'steady', text: 'Không rung máy (≤ 2 px)', max: 2 },
      { id: 'highlights', text: 'Nước không cháy trắng (≤ 4% điểm cháy)', max: 0.04 },
    ],
    hints: [
      'Muốn nước mượt cần tốc độ chậm ≥ 1/2 giây. Bật chân máy (phím T) để máy không rung.',
      'Trời sáng EV 12.5 nên dù khép f/22 vẫn chỉ được ~1/8s. Gắn kính lọc ND để chậm thêm. iPhone: bật Phơi sáng dài (Live).',
      'Thác quay mặt về bờ phải của hồ: đi sang đó để nhìn thẳng vào dải nước. Canon: chân máy, Tv 1″, ND64, ISO 100, ống 55–250 ở 55–85mm. iPhone: 3×, Live → Phơi sáng dài, chân máy.',
    ],
  },
  {
    id: 'l3', cat: 'landscape', scene: 'beach', title: 'Mặt trời chạm biển', model: null,
    brief: 'Giữ trọn màu cam của hoàng hôn: mặt trời trong khung, đường chân trời thẳng và không nằm giữa ảnh.',
    objectives: [
      { id: 'sunInFrame', text: 'Mặt trời trong khung' },
      { id: 'level', text: 'Đường chân trời thẳng (≤ 1°)', max: 1 },
      { id: 'horizonThirds', text: 'Đường chân trời trên đường 1/3' },
      { id: 'warmWB', text: 'Giữ sắc ấm của hoàng hôn' },
      { id: 'highlights', text: 'Bầu trời không cháy diện rộng (≤ 5%)', max: 0.05 },
    ],
    hints: [
      'Mặt trời rất sáng làm máy đo bối rối. Bù sáng −1 EV để giữ màu trời.',
      'Cân bằng trắng Tự động sẽ "sửa" mất màu cam. Đặt WB Nắng, Trời mây hoặc Bóng râm để giữ sắc ấm.',
      'Canon: Av f/8, bù −1 EV, WB Bóng râm, ISO 100, đặt chân trời ở 1/3 dưới. iPhone: phong cách Ấm, kéo phơi sáng −0.7.',
    ],
  },
  {
    id: 'l4', cat: 'landscape', scene: 'night', title: 'Vệt đèn phố đêm', model: null,
    brief: 'Biến dòng xe thành những vệt đèn trắng và đỏ chạy dọc con phố đèn lồng.',
    objectives: [
      { id: 'trails', text: 'Vệt đèn xe dài ≥ 25% chiều ngang ảnh', min: 0.25 },
      { id: 'longExposure', text: 'Tốc độ ≥ 2 giây', min: 2 },
      { id: 'steady', text: 'Không rung máy (≤ 2 px)', max: 2 },
      { id: 'lowISO', text: 'ISO ≤ 400', max: 400 },
    ],
    hints: [
      'Dùng chân máy (T) và phơi sáng 2–8 giây để đèn xe kéo thành vệt.',
      'Phơi lâu thì phải khép khẩu f/8–f/11 và để ISO thấp, nếu không đèn sẽ cháy trắng cả ảnh. Hướng máy dọc theo con phố.',
      'Canon: M, 4″, f/11, ISO 100, chân máy, 18mm. iPhone: chế độ Ban đêm trên chân máy cho phép tới 10″.',
    ],
  },
];

export const FREE_LEVELS = [
  { id: 'free-park', scene: 'park', model: 'vrm-hina', pose: 'stand' },
  { id: 'free-beach', scene: 'beach', model: 'vrm-hina', pose: 'joy' },
  { id: 'free-lake', scene: 'lake', model: 'vrm-hina', pose: 'stand' },
  { id: 'free-night', scene: 'night', model: 'vrm-hina', pose: 'armsCrossed' },
  { id: 'free-studio', scene: 'studio', model: 'vrm-hina', pose: 'hairTouch' },
].map(l => ({
  ...l, cat: 'free', free: true, title: 'Tự do', objectives: [],
  brief: 'Không có nhiệm vụ. Thử ống kính, ánh sáng và dáng mẫu tùy ý.',
  hints: [
    'Ảnh đẹp thường có: một chủ thể rõ ràng, phơi sáng đúng vùng quan trọng, và bố cục theo đường 1/3.',
    'Thử đổi góc máy (phím C để hạ thấp) và khoảng cách: cùng một cảnh, góc thấp cho cảm giác hoàn toàn khác.',
    'Nếu đã dạy AI gu ảnh trong Phòng AI, điểm "Gu AI" cho biết ảnh giống bộ ảnh mẫu bạn thích tới đâu.',
  ],
}));

export const STAR_AT = [60, 75, 90];
