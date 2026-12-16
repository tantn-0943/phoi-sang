# Phơi Sáng

Game mô phỏng nhiếp ảnh 3D viết bằng Three.js. Người chơi cầm Canon EOS 800D hoặc iPhone 15 Pro, đi vào năm bối cảnh và chụp. Khẩu độ, tốc độ, ISO, cân bằng trắng và tiêu cự được tính theo vật lý; mỗi tấm ảnh được chấm điểm.

## Chạy trên máy

Trang dùng ES modules nên cần một web server tĩnh:

```bash
cd phoi-sang
python3 -m http.server 8000
# mở http://localhost:8000
```

Lần đầu mở cần mạng để tải three.js (0.160.0) và TensorFlow.js (4.22.0) từ jsDelivr. Model MoveNet nằm sẵn trong `models/movenet.json`.

## Nội dung

- **Thiết bị**
  - Canon EOS 800D: 4 ống kính (EF-S 18-55, EF 50mm f/1.8, EF-S 10-18, EF-S 55-250), chế độ A+/P/Tv/Av/M, đo sáng, WB, Picture Style, AF One Shot/AI Servo/MF, kính lọc ND.
  - iPhone 15 Pro: ống 0.5×/1×/2×/3×, chế độ Ảnh/Chân dung/Ban đêm/Pro, Smart HDR, phơi sáng dài kiểu Live.
- **Mô phỏng**: độ sâu trường ảnh theo thấu kính mỏng với kích thước cảm biến thật; ảnh chụp được cộng dồn nhiều khung trong thời gian mở màn trập (nhòe do rung tay và chuyển động); nhiễu theo ISO; cân bằng trắng theo Kelvin; nhiễu xạ ở khẩu nhỏ.
- **Bối cảnh**: công viên giờ vàng, biển hoàng hôn, hồ núi có thác, phố đêm đèn lồng, studio.
- **Màn chơi**: 6 chân dung, 4 phong cảnh/đường phố và chế độ tự do. Gợi ý 3 mức, mở gợi ý trừ 5/10/15 điểm.
- **Người mẫu**: 5 mẫu dựng theo tham số, 12 tư thế kèm hướng dẫn tạo dáng.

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
js/poses.js       thư viện tư thế và hướng dẫn tạo dáng
js/levels.js      màn chơi, nhiệm vụ, gợi ý
js/scoring.js     chấm điểm ảnh
js/ai.js          đặc trưng ảnh, bộ học, MoveNet, nâng 2D→3D, phân tích ảnh người
js/lab.js         giao diện Phòng AI
js/store.js       lưu tiến độ (localStorage, và kho dữ liệu riêng khi chạy trong claude.ai)
js/audio.js       âm thanh màn trập tổng hợp
models/movenet.json  MoveNet SinglePose Lightning v4 (graph model + trọng số base64)
```

## Bản quyền bên thứ ba

- [three.js](https://github.com/mrdoob/three.js) — MIT
- [TensorFlow.js](https://github.com/tensorflow/tfjs) — Apache 2.0
- MoveNet SinglePose Lightning v4 của Google — Apache 2.0; bản chuyển đổi TF.js lấy từ [vladmandic/human](https://github.com/vladmandic/human), đóng gói lại thành một tệp JSON.
