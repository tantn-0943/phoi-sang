# Phơi Sáng

Game mô phỏng nhiếp ảnh 3D viết bằng Three.js. Người chơi cầm Canon EOS 800D hoặc iPhone 15 Pro, đi vào năm bối cảnh và chụp. Khẩu độ, tốc độ, ISO, cân bằng trắng và tiêu cự được tính theo vật lý; mỗi tấm ảnh được chấm điểm.

## Chạy trên máy

Trang dùng ES modules nên cần một web server tĩnh:

```bash
cd phoi-sang
python3 -m http.server 8000
# mở http://localhost:8000
```

Lần đầu mở cần mạng để tải three.js (0.160.0), TensorFlow.js (4.22.0) và ez-tree (1.1.0) từ jsDelivr. Mỗi bầu trời HDRI nặng khoảng 15 MB, tải khi vào cảnh lần đầu. Model MoveNet nằm sẵn trong `models/movenet.json`.

## Nội dung

- **Thiết bị**
  - Canon EOS 800D: 4 ống kính (EF-S 18-55, EF 50mm f/1.8, EF-S 10-18, EF-S 55-250), chế độ A+/P/Tv/Av/M, đo sáng, WB, Picture Style, AF One Shot/AI Servo/MF, kính lọc ND.
  - iPhone 15 Pro: ống 0.5×/1×/2×/3×, chế độ Ảnh/Chân dung/Ban đêm/Pro, Smart HDR, phơi sáng dài kiểu Live.
- **Mô phỏng**: độ sâu trường ảnh theo thấu kính mỏng với kích thước cảm biến thật; ảnh chụp được cộng dồn nhiều khung trong thời gian mở màn trập (nhòe do rung tay và chuyển động); nhiễu theo ISO; cân bằng trắng theo Kelvin; nhiễu xạ ở khẩu nhỏ.
- **Bối cảnh**: công viên giờ vàng, biển hoàng hôn, hồ núi có thác, phố đêm đèn lồng, studio.
- **Màn chơi**: 6 chân dung, 4 phong cảnh/đường phố và chế độ tự do. Gợi ý chữ 3 mức (−5/−10/−15 điểm) và bản đồ góc chụp đẹp (−20 điểm).
- **Người mẫu**: mẫu anime VRM (mặc định là mẫu chính thức của pixiv) với biểu cảm, mắt nhìn theo máy, tóc/váy chuyển động vật lý; **nhập file .vrm tự tạo bằng VRoid Studio**; 2 mẫu tả thực chi tiết cao Mai và Minh (Grab3D, CC0; mặt, da, tóc như ảnh chụp, chưa có ngón tay rời và biểu cảm mặt); 3 mẫu tả thực Microsoft Rocketbox (Lan, Huy, Quân); 5 mẫu dựng tham số và mẫu tạo từ ảnh.
- **Ánh sáng môi trường**: mỗi cảnh sinh bản đồ môi trường từ chính bầu trời hoặc softbox, nên da, mắt, tóc bắt sáng đúng hướng nắng/đèn.
- **Phong cảnh tả thực**: bầu trời chụp thật (HDRI 4K Poly Haven, cắt phần trên chân trời) được xoay cho mặt trời khớp hướng nắng của cảnh; độ cao và màu nắng, màu sương lấy từ ảnh. Cây sinh bằng ez-tree (thân, cành, vỏ và lá thật, lá đung đưa theo gió, nhân bản hàng loạt); cây xa là impostor chụp từ chính các cây đó; bụi cây, hoa, cụm cỏ có texture thật; mặt đất trộn texture cỏ/đất/đá theo lối đi, độ dốc và độ cao.
- **Thao tác như Canon 800D thật** (bật trong bảng máy): vòng xoay chế độ đúng thứ tự, vòng xoay chính, nút Av± (đổi khẩu ở M, bù sáng ở P/Tv/Av), nút ISO, màn Quick Control, phím ▲ WB / ▼ Picture Style / ◀ Drive / ▶ AF, 45 điểm AF và 4 chế độ vùng AF, khóa AE, xem trước độ sâu trường ảnh, hẹn giờ 2/10 giây. Kính ngắm quang học không mô phỏng phơi sáng, luôn ở khẩu mở hết, phủ 95%, thang đo ±2; Live View thang ±3. Theo sách hướng dẫn chính hãng của Canon.
- **Bản đồ góc chụp đẹp** (gợi ý −20 điểm): tìm nhiều kiểu chụp khác nhau quanh mẫu (nửa người nắng xiên, cận mặt, toàn thân góc thấp, ngược sáng, tiền cảnh mờ, toàn cảnh, bóng đổ, short/broad light trong studio) và điểm đặt máy cho phong cảnh; hiện cột đánh dấu trong cảnh 3D, bản đồ nhìn từ trên, nút đi tới và áp dụng cài đặt.
- **Thư viện dáng và trang phục dựng từ ảnh đẹp** (`js/photolib.js`): bộ dáng và đồ dựng sẵn cũ đã bỏ. Mỗi dáng, mỗi bộ đồ mới được dựng theo một ảnh đẹp người chơi đưa vào và duyệt từng chi tiết trong chat, ghi rõ lấy từ ảnh nào (mã SHA-1 của file ảnh; ảnh không nằm trong repo). Hiện có: dáng "Ngồi bậc đọc sách" (cuốn sách mở trên đùi, hai tay cầm hai mép) và bộ "Áo dài cổ điển hồng" (lụa hoa chìm, mấn hồng), cùng lấy từ ảnh 2. Khi chưa có dáng nào khác, mẫu ở các màn chơi thường đứng tự nhiên với đồ gốc. Đồ được may theo khung xương của từng mẫu; khi ngồi, vạt áo dài trước nằm trên đùi, rủ xuống ống chân và trải xuống bậc dưới, vạt sau gấp dưới chỗ ngồi.
- **Chấm hậu cảnh** (mục điểm riêng): trừ điểm khi có vật mọc sau đầu, đường chân trời cắt ngang cổ/đầu, nền rối quanh đầu (chỉ tính chi tiết thật sự nét, đã trừ nhiễu ISO), mẫu không tách khỏi nền (đo tương phản ngay tại đường viền cơ thể), vùng sáng nhất kéo mắt khỏi mẫu, mảng sáng hoặc màu gắt và vật sắc nét lấn vào mép khung; cộng điểm cho đường dẫn hướng về mẫu, đủ ba lớp cảnh, tiền cảnh mờ làm khung. Mức chịu đựng tùy kiểu ảnh: cận mặt khắt khe, toàn cảnh dễ hơn.
- **Ảnh mẫu AI** (nút trên thanh công cụ của mỗi màn): AI đóng vai nhiếp ảnh gia ngay trong cảnh. Mỗi lượt nó chọn dáng mẫu, góc đứng, tầm máy và cài đặt; đo sáng, lấy nét rồi chụp bằng cùng quy trình và thang điểm với người chơi; kiểm tra trước để không chụp khi lá cây hay cột đèn che mẫu; cuối cùng giữ lại 3–5 tấm điểm cao nhất. AI chỉ dùng các dáng trong thư viện dựng từ ảnh. Mỗi lần nhấn "Đổi bộ khác" bốc ngẫu nhiên một bộ từ kho của màn: ảnh AI chụp trên máy bạn (lưu trong trình duyệt); kho ảnh dựng sẵn `ai-shots/` cũ đã bỏ vì chụp bằng các dáng cũ, sẽ chụp lại khi thư viện mới đủ dáng. Xem ảnh và thông số miễn phí; "Thử góc này" đưa bạn vào đúng vị trí và cài sẵn máy (tính như mở bản đồ góc chụp, −20 điểm).
- **Chụp lại ảnh mẫu của bạn** (mục riêng ở menu): đưa vào 1–6 ảnh đẹp bạn thích. Với mỗi ảnh, AI dùng MoveNet tìm người, rồi đoán khung hình, tiêu cự, khẩu độ (từ độ xóa phông), tầm máy, khoảng cách (từ cỡ đầu), hướng sáng và tông màu; CLIP chạy trên máy đoán loại khung cảnh. Mỗi ảnh thành một màn dựng 3D: khung cảnh quanh mẫu dựng chi tiết, xa thì đơn giản. Dáng, trang phục và khung cảnh chỉ lấy từ câu trả lời duyệt cho chính ảnh đó: người chơi góp ý trong chat, đáp án ghi vào `audits/truth.json` (tên dáng, bộ đồ trong thư viện, cách bố trí cảnh như "ngồi bậc đá, tường phía sau", vật liệu, hướng nắng, bóng lá); ảnh chưa duyệt thì mẫu đứng tự nhiên với đồ gốc. Ảnh dọc được chụp lại bằng khung dọc (phím V). Ảnh chụp được chấm theo độ giống ảnh gốc và đặt cạnh ảnh gốc. Chỉ nên dùng ảnh của chính mình hoặc người đã đồng ý. Ảnh và kết quả đọc chỉ lưu trong trình duyệt; xóa được từng ảnh, cả bộ hoặc tất cả.
- **Duyệt phân tích ảnh** (Phòng AI): thả ảnh gốc vào để xem AI đọc dáng và quần áo thế nào cạnh đáp án đã duyệt trong chat, ô nào khớp, ô nào sai.
- **Sổ tay mẹo**: 60 mẹo của nhiếp ảnh gia, Canon, Apple kèm link nguồn; sau mỗi tấm, game chọn mẹo đúng lỗi vừa mắc. Chấm bố cục chấp nhận nhiều kiểu đúng (1/3, tỷ lệ vàng, chính giữa cân đối, toàn cảnh).

## Phòng AI (chạy trên máy)

| Module | Cách làm | Nguồn |
|---|---|---|
| Học ảnh đẹp / học phong cảnh | Rút 18 đặc trưng ảnh (sáng, tương phản, màu, vị trí chủ thể, độ tách nền, đường chân trời…), học trung bình và độ phân tán, cộng so khớp 3 ảnh gần nhất. Điểm "Gu AI" chiếm 15% tổng điểm. | Tự viết |
| Mẫu 3D từ ảnh | MoveNet tìm 17 khớp, lấy mẫu màu da/tóc/áo/quần/giày, đoán kiểu tóc, loại áo, tỉ lệ vai–hông, rồi dựng mẫu tham số. | MoveNet + tự viết |
| Tư thế từ clip | MoveNet trên nhiều khung, nâng 2D lên 3D bằng chiều dài xương chuẩn, gán vào bộ xương mẫu, lưu vào thư viện. | MoveNet + tự viết |

Giới hạn: mẫu 3D là dạng low-poly theo tham số, không tái dựng khuôn mặt thật; độ sâu khi nâng tư thế 2D lên 3D có thể sai với dáng tay đưa hẳn ra trước hoặc sau.

## Cấu trúc

```
index.html        giao diện, CSS, import map
js/main.js        vòng lặp game, điều khiển máy ảnh, lấy nét, đo sáng, chụp, kết quả
js/render.js      pipeline HDR: DOF, bloom, phơi sáng, nhiễu, WB, tone curve
js/devices.js     thân máy, ống kính, toán phơi sáng và chế độ tự động
js/scenes.js      5 bối cảnh dựng thủ tục, bầu trời, mặt nước phản chiếu
js/character.js   người mẫu tham số, bộ xương, retarget tư thế
js/poses.js       dáng đứng tự nhiên, quy ước góc khớp và mẹo tạo dáng chung
js/photolib.js    thư viện dáng và trang phục dựng từ từng ảnh đã duyệt
js/audit.js       tab Duyệt phân tích ảnh: AI đọc dáng, quần áo so với đáp án duyệt trong chat
js/vision.js      CLIP chạy trên máy: đoán khung cảnh, trang phục từ ảnh
js/levels.js      màn chơi, nhiệm vụ, gợi ý
js/scoring.js     chấm điểm ảnh
js/ai.js          đặc trưng ảnh, bộ học, MoveNet, nâng 2D→3D, phân tích ảnh người
js/lab.js         giao diện Phòng AI
js/nature.js      cây ez-tree nhân bản, impostor cây xa, cỏ, hoa, texture mặt đất
js/vrmmodel.js    mẫu anime VRM, nhập file VRoid Studio
js/outfits.js     may trang phục theo khung xương, vạt áo dài khi ngồi, khăn vấn, cuốn sách
js/aishots.js     ảnh mẫu AI: dáng và cài đặt theo kiểu chụp, chọn tấm đẹp, kho ảnh có sẵn và ảnh lưu trên máy
js/photoscene.js  đọc bộ ảnh của người chơi (ánh sáng, màu, chân trời, mặt trời) và ghép toàn cảnh 360°
js/recreate.js    chụp lại ảnh mẫu: đoán cách chụp từ ảnh, xóa người khỏi ảnh, mục tiêu và độ giống
audits/truth.json đáp án duyệt từng ảnh (dáng, trang phục, khung cảnh), khóa bằng SHA-1 của file ảnh gốc
js/posesolve.js   giải tư thế theo cơ thể từng mẫu: chạm sàn/ghế, tay chạm cằm/tóc/hông/gối (IK), tay không xuyên người
js/background.js  chấm hậu cảnh và bối cảnh
js/realmodel.js   mẫu tả thực Rocketbox, chuyển tư thế từ bộ xương ẩn sang khung xương Biped
js/body800d.js    thao tác thân máy Canon 800D
js/spots.js       bản đồ góc chụp đẹp
js/tips.js        sổ tay mẹo và huấn luyện sau mỗi tấm
js/store.js       lưu tiến độ (localStorage, và kho dữ liệu riêng khi chạy trong claude.ai)
js/audio.js       âm thanh màn trập tổng hợp
models/movenet.json  MoveNet SinglePose Lightning v4 (graph model + trọng số base64)
```

## Giấy phép

Mã nguồn của Phơi Sáng phát hành theo giấy phép [MIT](LICENSE). Các mô hình, bầu trời, texture và thư viện bên thứ ba bên dưới giữ giấy phép riêng của chúng.

## Bản quyền bên thứ ba

- Mẫu anime trong `models/vrm/`: VRM1_Constraint_Twist_Sample © 2022 pixiv Inc., [VRM Public License 1.0](https://vrm.dev/licenses/1.0/) (cho phép phân phối lại, chỉnh sửa, thương mại; không cần ghi công), xem `models/vrm/LICENSE-VRM.md`. Nạp bằng [@pixiv/three-vrm](https://github.com/pixiv/three-vrm) 3.5.1 (MIT).
- Mẫu tả thực Mai và Minh trong `models/grab3d/`: "Woman Base Mesh" và "Man Base Mesh" của [Grab3D](https://grab3d.com/models/characters/), CC0 1.0 (không cần ghi công). Theo nhà phát hành, lưới và texture được dựng bằng công cụ AI chuyển ảnh thành 3D (Meshy) rồi chỉnh lại trong Blender. Xem `models/grab3d/LICENSE-GRAB3D.md`.
- Mẫu người tả thực trong `models/rocketbox/`: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT, © 2020 Microsoft; bản GLB từ [rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs) v0.1.4. Xem `models/rocketbox/LICENSE-ROCKETBOX.md`.
- Thao tác Canon 800D theo [sách hướng dẫn EOS Rebel T7i / 800D](https://gdlp01.c-wss.com/gds/4/0300026114/01/eos-rebelt7i-800d-im-en.pdf). Mẹo trong `js/tips.js` ghi nguồn từng mục.

- Bầu trời trong `models/sky/`: [Poly Haven](https://polyhaven.com) (CC0) — Belfast Sunset (Dimitrios Savva, Greg Zaal, Jarod Guest), Qwantani Sunset, Kloofendal 28d Misty (Greg Zaal). Đóng gói bằng `scripts/pack_hdri.mjs`.
- Cây: [ez-tree](https://github.com/dgreenheck/ez-tree) 1.1.0 của Daniel Greenheck (MIT), nạp từ jsDelivr. Texture cỏ/đất và mô hình cụm cỏ, hoa trong `models/nature/` lấy từ cùng dự án, xem `models/nature/LICENSE-EZTREE.txt`.
- [three.js](https://github.com/mrdoob/three.js) — MIT
- [TensorFlow.js](https://github.com/tensorflow/tfjs) — Apache 2.0
- MoveNet SinglePose Lightning v4 của Google — Apache 2.0; bản chuyển đổi TF.js lấy từ [vladmandic/human](https://github.com/vladmandic/human), đóng gói lại thành một tệp JSON.
