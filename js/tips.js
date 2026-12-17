// Professional tips collected from photography educators, camera makers and Canon's own 800D manual.
// sim: false marks advice the game does not simulate yet (flash, reflectors, RAW...).
const C800 = 'https://gdlp01.c-wss.com/gds/4/0300026114/01/eos-rebelt7i-800d-im-en.pdf';
export const TIP_GROUPS = [
  ['portrait', 'Chân dung'], ['pose', 'Tạo dáng'], ['light', 'Ánh sáng'], ['exposure', 'Phơi sáng'], ['landscape', 'Phong cảnh'],
  ['night', 'Đêm & đường phố'], ['comp', 'Bố cục'], ['mistake', 'Lỗi người mới'], ['canon', 'Canon 800D'], ['iphone', 'iPhone 15 Pro'],
];
export const TIPS = [
  { id: 'P1', g: 'portrait', t: 'Lấy nét đúng vào mắt gần máy hơn (mắt phía trước khi mẫu xoay mặt) bằng một điểm AF đặt lên mắt đó.', src: 'https://snapshot.asia.canon/en/article/easy-pretty-portraits-3-quick-convenient-camera-techniques' },
  { id: 'P2', g: 'portrait', t: 'Chọn khẩu theo ý đồ: f/2.8 cho nền mịn; mặt xoay 3/4 hoặc chụp cận thì khép f/4–f/5.6 cho hai mắt cùng nét; cần nét cả bối cảnh thì f/8–f/11.', src: 'https://snapshot.asia.canon/en/article/portrait-photography-3-aperture-settings-favoured-by-professional-photographers' },
  { id: 'P3', g: 'portrait', t: 'Máy APS-C dùng 50–60 mm (≈80–100 mm full-frame) rồi lùi ra để lấy khung; đứng sát mặt với góc rộng làm mũi to, mặt méo.', src: 'https://snapshot.asia.canon/en/article/portrait-photography-3-aperture-settings-favoured-by-professional-photographers' },
  { id: 'P4', g: 'portrait', t: 'Muốn tách nền phải đủ 4 yếu tố: khẩu lớn, tiêu cự dài, đứng gần mẫu và để hậu cảnh thật xa phía sau.', src: 'https://snapshot.canon-asia.com/article/eng/5-portrait-photography-techniques-to-take-you-from-day-to-night' },
  { id: 'P5', g: 'portrait', t: 'Đặt nguồn sáng chính cao hơn mắt, lệch một bên để đốm sáng rơi vào vị trí 10 giờ hoặc 2 giờ trong tròng mắt; tránh hắt sáng từ dưới lên.', src: 'https://digital-photography-school.com/an-introduction-to-catchlights/' },
  { id: 'P6', g: 'portrait', t: 'Chân dung cận đặt máy ngang hoặc hơi cao hơn mắt, toàn thân ngang thắt lưng, mẫu ngồi thì ngang ngực; máy quá thấp làm mặt bè và lộ lỗ mũi.', src: 'https://www.picturecorrect.com/tips/how-to-improve-your-portraits-by-using-the-right-camera-height/' },
  { id: 'P7', g: 'portrait', t: 'Đường mắt cách mép trên khoảng 1/3 khung, chừa khoảng trống phía mẫu đang nhìn; chụp cận có thể cắt bớt đỉnh đầu nhưng đừng cắt cằm.', src: 'https://www.photographymad.com/pages/view/3-portrait-composition-tips-for-framing-your-subject-perfectly' },
  { id: 'P8', g: 'portrait', t: 'Đừng cắt khung ngay khớp (cổ, khuỷu, cổ tay, gối, cổ chân); nếu phải cắt thì cắt giữa đùi, giữa ống chân hoặc giữa ngực.', src: 'https://www.slrlounge.com/portrait-cropping-guide-bad-portrait-crops-how-to-fix-them/' },
  { id: 'Po1', g: 'pose', t: 'Để đường hàm sắc, bảo mẫu "đưa trán về phía máy một chút rồi hạ cằm nhẹ", lưng thẳng như có sợi dây kéo đỉnh đầu lên, và nheo nhẹ mí dưới.', src: 'https://www.creativelive.com/blog/improve-headshots-with-peter-hurley' },
  { id: 'Po2', g: 'pose', t: 'Dồn trọng lượng lên chân sau, chân trước chùng gối, đưa một vai về phía máy rồi quay mặt lại ống kính; khớp nào gập cũng làm dáng thon hơn.', src: 'https://slrlounge.com/learn-these-photo-poses-for-women/' },
  { id: 'Po3', g: 'pose', t: 'Tạo khoảng hở giữa cánh tay và thân, tay chạm nhẹ chứ không ép vào người, và luôn cho tay một việc để làm (đút túi, chỉnh cổ áo, chạm tóc).', src: 'https://www.creativelive.com/blog/how-to-pose-for-photos' },
  { id: 'Po4', g: 'pose', t: 'Với nam: chân rộng bằng vai, dồn trọng lượng về một chân, một tay đút túi, hít một hơi ngay trước khi bấm; vai vuông với máy cho mạnh mẽ.', src: 'https://www.slrlounge.com/photo-poses-for-men/' },
  { id: 'Po6', g: 'pose', t: 'Khi đứng đừng để hai chân ngang nhau: một chân trước, một chân trụ sau, mũi chân hướng về ống kính (giày mũi nhọn giúp chân trông dài hơn).', src: 'https://www.bachhoaxanh.com/kinh-nghiem-hay/luu-ngay-cac-tu-the-chup-anh-cuc-dep-cho-cac-ban-gai-tha-ho-song-ao-1316534' },
  { id: 'Po7', g: 'pose', t: 'Ngồi ghế chỉ ngồi khoảng 1/3 mặt ghế, lưng thẳng, chân đưa nhẹ ra trước; dáng xoay nghiêng thì lấy khung 3/4 người.', src: 'https://www.bachhoaxanh.com/kinh-nghiem-hay/luu-ngay-cac-tu-the-chup-anh-cuc-dep-cho-cac-ban-gai-tha-ho-song-ao-1316534' },
  { id: 'Po8', g: 'pose', t: 'Cho tay và mặt một "việc": cầm vành nón, vén tóc, ôm bó hoa, ôm sách, che nắng, cài hoa lên tóc. Áo dài hợp nón lá và hoa; vườn hoa hợp trang phục họa tiết đơn giản.', src: 'https://www.bachhoaxanh.com/kinh-nghiem-hay/luu-ngay-cac-tu-the-chup-anh-cuc-dep-cho-cac-ban-gai-tha-ho-song-ao-1316534' },
  { id: 'Po5', g: 'pose', t: 'Với cặp đôi: cho hai người áp sát, không chừa khe ở hông, bảo họ nhìn nhau thay vì nhìn máy và gợi một cảm xúc cụ thể.', src: 'https://www.slrlounge.com/couples-posing-guide/', sim: false },
  { id: 'L1', g: 'light', t: 'Chụp chân dung vào giờ vàng ngay trước hoàng hôn khi nắng mềm và vàng; đặt WB Bóng râm để giữ tông ấm thay vì để AWB.', src: 'https://snapshot.canon-asia.com/article/eng/5-portrait-photography-techniques-to-take-you-from-day-to-night' },
  { id: 'L2', g: 'light', t: 'Khi nắng chiếu từ sau lưng mẫu, đo sáng Spot/Partial lên mặt hoặc bù +0,7 đến +1 EV để mặt đủ sáng, chấp nhận nền cháy một phần, và che nắng để tránh lóa.', src: 'https://digitalcameraworld.com/tutorials/how-to-use-the-beauty-of-backlighting-in-portrait-photos' },
  { id: 'L3', g: 'light', t: 'Khi nắng gắt, đưa mẫu vào mép bóng râm, mặt hướng ra vùng trời sáng để có ánh sáng mềm; tránh chỗ nắng xuyên lá lốm đốm trên mặt.', src: 'https://digital-photography-school.com/why-taking-portraits-in-the-shade-can-be-ideal/' },
  { id: 'L4', g: 'light', t: 'Tấm hắt sáng mặt trắng khi nắng trực tiếp, mặt bạc khi trong bóng râm; khi ngược sáng đặt tấm hắt gần như ngay trước mặt mẫu.', src: 'https://www.slrlounge.com/how-to-use-a-reflector/', sim: false },
  { id: 'L5', g: 'light', t: 'Chụp bóng đổ: đo sáng vào vùng trời sáng (không phải mặt trời), lấy nét vào người, cho mẫu tách tay khỏi thân để hình khối dễ đọc; thường bù khoảng −2 EV.', src: 'https://www.photographymad.com/pages/view/silhouette-photography' },
  { id: 'L6', g: 'light', t: 'Khi đưa mặt trời vào khung: bù −2 đến −3 EV để giữ màu trời, để mặt trời ló ra sau mép vật thể, khép f/16–f/22 nếu muốn tia sao.', src: 'https://snapshot.asia.canon/en/article/guide-to-creating-a-starburst-effect-with-the-sun' },
  { id: 'L7', g: 'light', t: 'Đèn chính cao hơn mắt, chúc xuống: butterfly ngay trên trục máy; loop lệch 25–50°; Rembrandt khoảng 45° tới khi có tam giác sáng dưới mắt; split 90°. Short lighting làm mặt thon hơn broad.', src: 'https://www.slrlounge.com/workshop/5-common-key-light-patterns/' },
  { id: 'L8', g: 'light', t: 'Tỉ lệ sáng chính:phụ chênh 1 stop = 2:1, 2 stop = 4:1; chân dung thường 2:1–4:1, kịch tính cao hơn nhưng không nên quá 8:1.', src: 'https://digital-photography-school.com/lighting-ratios-to-make-or-break-your-portrait/' },
  { id: 'L9', g: 'light', t: 'Đèn viền đặt chéo phía sau mẫu, ánh sáng ôm mép người mà không tràn ra mặt; nền càng tối viền càng nổi, đừng để viền làm cháy tóc.', src: 'https://snapshot.asia.canon/en/article/2-light-technique-rim-lights-a-way-to-add-dimension-to-your-shots' },
  { id: 'E1', g: 'exposure', t: 'Sau mỗi kiểu, xem histogram và cảnh báo vùng cháy; chỗ cần giữ chi tiết bị cháy thì bù sáng âm rồi chụp lại.', src: C800 + '#page=377' },
  { id: 'E2', g: 'exposure', t: 'Khi chụp RAW có thể phơi sáng "về bên phải" (ETTR): đẩy histogram sát mép phải nhưng không cháy vùng quan trọng, rồi kéo lại khi hậu kỳ.', src: 'https://en.wikipedia.org/wiki/Exposing_to_the_right', sim: false },
  { id: 'E3', g: 'exposure', t: 'Evaluative cho đa số cảnh; Partial (~6%) khi chủ thể ngược sáng; Spot (~3,5%) để đo đúng khuôn mặt; với Partial/Spot hãy bấm khóa AE (*) trước khi bố cục lại.', src: C800 + '#page=194' },
  { id: 'E4', g: 'exposure', t: 'Quy tắc Sunny 16: nắng gắt f/16 với tốc độ 1/ISO; hơi mây f/11, u ám f/8, bóng râm hoặc hoàng hôn f/4; ngược sáng cộng thêm 1 stop.', src: 'https://en.wikipedia.org/wiki/Sunny_16_rule' },
  { id: 'E5', g: 'exposure', t: 'Tốc độ cầm tay tối thiểu ≈ 1/(tiêu cự × 1,6) trên Canon APS-C; IS giúp với cảnh tĩnh nhưng không cứu chủ thể chuyển động: người đi chậm cần ≥ 1/250 s.', src: 'https://digital-photography-school.com/back-to-basics-what-is-the-reciprocal-rule-in-photography/' },
  { id: 'La1', g: 'landscape', t: 'Đa số ống kính sắc nhất ở f/8–f/11; khép tới f/16–f/22 thì nhiễu xạ làm mềm ảnh, trừ khi cố ý tạo tia sao.', src: 'https://snapshot.asia.canon/en/article/camera-faq-10-what-is-the-optimal-shutter-speed-for-shooting-nightscapes' },
  { id: 'La2', g: 'landscape', t: 'Muốn nét từ tiền cảnh đến vô cực, lấy nét ở khoảng cách siêu tiêu cự: APS-C 18 mm f/8 lấy nét khoảng 2 m; rồi phóng to kiểm tra tiền cảnh.', src: 'https://digital-photography-school.com/landscape-photography-hyperfocal-distance' },
  { id: 'La3', g: 'landscape', t: 'Đặt một tiền cảnh mạnh (đá, hoa, khúc gỗ) và tận dụng đường dẫn (bờ suối, lối mòn, cầu) đưa mắt tới chủ thể chính, tạo đủ ba lớp gần – giữa – xa.', src: 'https://digital-photography-school.com/four-rules-of-photographic-composition/' },
  { id: 'La4', g: 'landscape', t: 'Đặt chân trời ở 1/3 trên hoặc dưới và giữ thẳng; mặt hồ phản chiếu đối xứng thì có thể đặt chân trời giữa khung.', src: 'https://digital-photography-school.com/four-rules-of-photographic-composition/' },
  { id: 'La5', g: 'landscape', t: 'Kính phân cực (CPL) hiệu quả nhất khi hướng chụp vuông góc với mặt trời: trời xanh đậm, cắt phản chiếu trên mặt nước.', src: 'https://www.digitalcameraworld.com/uk/tutorials/how-to-use-a-polarising-filter', sim: false },
  { id: 'La6', g: 'landscape', t: 'Nước: ~1/1000 s đóng băng, 1/20–1/3 s giữ kết cấu, 1–6 s mịn như lụa; ban ngày cần ND (ND8 = 3 stop, ND64 = 6 stop) và ISO thấp nhất.', src: 'https://snapshot.canon-asia.com/vn/article/viet/photographing-waterfalls-to-freeze-or-to-blur' },
  { id: 'La7', g: 'landscape', t: 'Trên chân máy: tắt IS, chụp bằng hẹn giờ 2 giây hoặc remote để không rung do tay bấm.', src: C800 + '#page=200' },
  { id: 'N1', g: 'night', t: 'Vệt đèn xe: chân máy, ISO 100–200, f/8–f/11, phơi vài giây đến 20 giây tùy mật độ xe; canh lúc xe chạy liên tục để vệt liền mạch.', src: 'https://snapshot.asia.canon/en/article/camera-faq-10-what-is-the-optimal-shutter-speed-for-shooting-nightscapes' },
  { id: 'N2', g: 'night', t: 'Chân dung đêm không flash: khẩu lớn nhất, tăng ISO tới khi đạt tốc độ cầm tay an toàn, và cho mẫu quay mặt về phía nguồn sáng (đèn lồng, ô cửa hàng).', src: 'https://snapshot.canon-asia.com/vn/article/viet/techniques-for-blur-free-night-snaps-under-low-light-conditions' },
  { id: 'N3', g: 'night', t: 'Slow-sync flash: tốc độ chậm ~1/30–1/5 s cho nền đêm, flash lo phần mặt (giảm flash khoảng −0,7 EV).', src: 'https://snapshot.canon-asia.com/article/capturing-portraits-with-slow-sync-flash', sim: false },
  { id: 'N4', g: 'night', t: 'Để đèn lồng thành bokeh tròn to: khẩu lớn, tiêu cự dài, đứng gần mẫu và đặt mẫu cách xa dãy đèn phía sau.', src: 'https://snapshot.asia.canon/en/article/lens-techniques-4-secrets-to-mastering-your-ef-s18-55mm-f4-56-is-stm' },
  { id: 'C1', g: 'comp', t: 'Tìm "khung trong khung" (vòm cửa, cành cây, hoa lá mờ sát ống kính) bao quanh chủ thể để dẫn mắt và tạo chiều sâu.', src: 'https://digital-photography-school.com/four-rules-of-photographic-composition/' },
  { id: 'C2', g: 'comp', t: 'Chọn một chủ thể chính rồi loại bỏ mọi thứ không phục vụ nó; chừa khoảng trống (trời, mặt nước, tường trơn) cho ảnh "thở".', src: 'https://digital-photography-school.com/10-composition-mistakes-that-are-quietly-ruining-your-photos-and-how-to-fix-them/' },
  { id: 'C3', g: 'comp', t: 'Gặp mặt hồ phẳng hay kiến trúc đối xứng thì mạnh dạn bố cục cân giữa; sắp đặt nhiều đối tượng thì ưu tiên số lẻ.', src: 'https://digital-photography-school.com/four-rules-of-photographic-composition/' },
  { id: 'C4', g: 'comp', t: 'Trước khi bấm hãy "tuần tra viền khung": có vật thừa lọt vào, cột điện hay cây "mọc" ra từ đầu mẫu không; bước sang ngang hoặc đổi góc để xử lý.', src: 'https://digital-photography-school.com/10-composition-mistakes-that-are-quietly-ruining-your-photos-and-how-to-fix-them/' },
  { id: 'M1', g: 'mistake', t: 'Đừng tin màn hình nhỏ: sau khi chụp hãy phóng to vào mắt để chắc ảnh nét.', src: 'https://digital-photography-school.com/10-common-photography-mistakes-overcome/' },
  { id: 'M2', g: 'mistake', t: 'Đặt WB đúng nguồn sáng: nhiệt độ màu đặt thấp hơn thực tế ảnh ám xanh, cao hơn ám cam — dễ gặp dưới đèn lồng, đèn sợi đốt và trong bóng râm.', src: 'https://digital-photography-school.com/10-common-photography-mistakes-overcome/' },
  { id: 'K1', g: 'canon', t: 'Tách lấy nét khỏi nút chụp: C.Fn-12 = 1 để lấy nét bằng nút *, bấm nửa chừng chỉ khóa sáng.', src: C800 + '#page=396', sim: false },
  { id: 'K2', g: 'canon', t: 'Chân dung tĩnh: One-Shot + một điểm AF đặt lên mắt gần; chủ thể di chuyển: AI Servo + Vùng AF; Live View dùng Face+Tracking.', src: C800 + '#page=120' },
  { id: 'K3', g: 'canon', t: 'ISO Auto trên 800D chỉ đặt được ISO tối đa, không đặt tốc độ tối thiểu; trong nhà/ban đêm dùng M + ISO Auto để tự giữ tốc độ ≥ 1/125 s khi chụp người.', src: C800 + '#page=154' },
  { id: 'K4', g: 'canon', t: 'Hoàng hôn, váy trắng, trời gắt: bật Highlight Tone Priority (C.Fn-4) để giữ chi tiết vùng sáng; đổi lại ISO thấp nhất thành 200.', src: C800 + '#page=391', sim: false },
  { id: 'K5', g: 'canon', t: 'Lens kit 18-55: chụp chân dung ở 55 mm, tiến gần mẫu và để nền thật xa mới xóa phông được; tránh 18 mm khi chụp cận mặt.', src: 'https://snapshot.asia.canon/en/article/lens-techniques-4-secrets-to-mastering-your-ef-s18-55mm-f4-56-is-stm' },
  { id: 'K6', g: 'canon', t: 'EF 50mm f/1.8 trên 800D ≈ 80 mm: bắt đầu từ f/2.8 cho nét và nền mịn, chỉ mở f/1.8 khi thiếu sáng hoặc mẫu nhìn thẳng.', src: 'https://snapshot.asia.canon/en/article/portrait-photography-3-aperture-settings-favoured-by-professional-photographers' },
  { id: 'K7', g: 'canon', t: 'Ở chế độ M phải giữ nút Av± rồi xoay vòng xoay chính để đổi khẩu; Tv không cho chỉnh khẩu.', src: C800 + '#page=191' },
  { id: 'K8', g: 'canon', t: 'Điểm AF "không chịu di chuyển" thường vì đang ở Tự động chọn: nhấn nút vùng AF để đổi sang Một điểm trước.', src: C800 + '#page=124' },
  { id: 'K9', g: 'canon', t: 'Kính ngắm 800D chỉ phủ khoảng 95% khung và không cho thấy độ sáng thật của ảnh; dùng Live View khi cần xem trước phơi sáng.', src: C800 + '#page=33' },
  { id: 'I1', g: 'iphone', t: 'Chạm và giữ vào chủ thể tới khi hiện "Khóa AE/AF", rồi kéo biểu tượng mặt trời xuống để giữ màu hoàng hôn hoặc lên khi ngược sáng.', src: 'https://support.apple.com/guide/iphone/use-camera-tools-iph3dc593597/ios' },
  { id: 'I2', g: 'iphone', t: 'Chụp chân dung nên dùng 2× hoặc 3× và lùi ra xa thay vì dí sát ở 1× gây to mũi.', src: 'https://support.apple.com/en-us/111829' },
  { id: 'I3', g: 'iphone', t: 'Bật thêm ống 28 mm và 35 mm trong Cài đặt > Camera; 35 mm hợp chân dung môi trường, đường phố vì ít méo hơn 24 mm.', src: 'https://support.apple.com/en-ca/guide/iphone/iph72395b28f/ios', sim: false },
  { id: 'I4', g: 'iphone', t: 'Ưu tiên các mức 0.5×/1×/2×/3×; vượt 3× là zoom số làm mất chi tiết — muốn chủ thể to hơn thì bước lại gần.', src: 'https://support.apple.com/en-us/111829' },
  { id: 'I5', g: 'iphone', t: 'Night mode: đặt iPhone lên chân máy hoặc bề mặt chắc để máy cho phơi lâu hơn, giữ yên tới khi chụp xong.', src: 'https://support.apple.com/102519' },
  { id: 'I6', g: 'iphone', t: 'Muốn nước thác hoặc vệt đèn mềm mà không có ND: bật Live Photo, cố định điện thoại, rồi chọn hiệu ứng Phơi sáng lâu trong ứng dụng Ảnh.', src: 'https://support.apple.com/en-us/104966' },
  { id: 'I7', g: 'iphone', t: 'Bật ProRAW cho cảnh tương phản cao như hoàng hôn để có dư địa chỉnh phơi sáng và WB; 48 MP chỉ có ở camera chính 1×.', src: 'https://support.apple.com/en-us/119916', sim: false },
  { id: 'I8', g: 'iphone', t: 'Lau ống kính bằng khăn microfiber trước khi chụp (vết dầu tay gây mờ, lóa) và bật Lưới + Mức cân bằng trong Cài đặt > Camera.', src: 'https://support.apple.com/en-us/102514' },
];
export const tipById = (id) => TIPS.find(t => t.id === id);

// Pick the tips that explain what went wrong in a shot.
export function coachTips(R, A, level, dev) {
  const ids = [];
  const add = (...x) => { for (const i of x) if (!ids.includes(i)) ids.push(i); };
  const sub = A.subject;
  for (const c of R.checks) {
    if (c.ok) continue;
    const m = { eyeSharp: ['P1', dev === 'canon' ? 'K2' : 'I1'], bothEyes: ['P2'], bgBlur: ['P4', dev === 'canon' ? 'K6' : 'I2'], thirds: ['P7', 'C2'], faceExposure: ['L2', 'E3'], backlit: ['L2'], freeze: ['E5', 'K2'], fullBody: ['P8'], noise: ['N2', 'K3'], focal: ['P3', dev === 'canon' ? 'K5' : 'I2'], headshot: ['P3', 'P7'], lowISO: ['K3'], level: ['La4'], horizonThirds: ['La4'], deepFocus: ['La2', 'La1'], poiInFrame: ['La3'], longExposure: ['La6', dev === 'canon' ? 'La7' : 'I6'], steady: ['La7'], highlights: ['E1'], sunInFrame: ['L6'], warmWB: ['L1', 'M2'], silhouette: ['L5'], trails: ['N1'] }[checkId(level, c)] || [];
    add(...m);
  }
  if (sub?.jointCuts?.length) add('P8');
  if (sub?.lowAngleHeadshot) add('P6');
  const bf = A.bgFlags || {};
  if (sub?.merger || bf.merger || bf.blocked || bf.edges || bf.intrusion || bf.lineCut) add('C4');
  if (bf.clutter) add('C2', 'P4');
  if (bf.separation) add('P4', 'L9');
  if (bf.competing) add('C2');
  if (A.sunGlare) add('L2');
  if (A.shakePx > 2) add('E5');
  if (A.diffPx > 1.4) add('La1');
  if (A.digital > 1.25) add('I4');
  if (A.stats.clipHi > 0.03) add('E1');
  return ids.slice(0, 3).map(tipById).filter(Boolean);
}
function checkId(level, c) { return level.objectives.find(o => o.text === c.text)?.id; }
