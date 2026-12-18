# Bộ học: học từng mục từ ảnh chuyên gia chụp

Mỗi mục là một thư mục con: `hoc/ngoi/` (ngồi), `hoc/dung/` (đứng). Các mục sau tạo thêm khi cần, ví dụ `hoc/nam/` (nằm), `hoc/quy/` (quỳ).

Ảnh bạn nạp vào đây là ảnh do chuyên gia chụp, nên được coi là **tiêu chuẩn đẹp**. Khi dựng lại một ảnh, game phải đạt cho bằng được dáng, bối cảnh, ánh sáng và cách chụp của nó.

Ảnh không được đưa lên repo vì đã có trong `.gitignore`. Phần phân tích của từng ảnh nằm trong `audits/truth.json`, gắn với ảnh qua mã SHA-1 của file.

## Quy trình

1. **Nạp ảnh**
   - Bạn chép ảnh vào thư mục của mục đang học, ví dụ `hoc/ngoi/`, rồi báo Claude trong chat.
   - Tên file và định dạng tùy bạn. File HEIC thì Claude chuyển sang JPG.
2. **Claude phân tích từng ảnh** theo ba phần:
   - **Phân tích người:** dáng, tay, chân, hướng đầu và mắt, quần áo, tóc, đồ cầm.
   - **Phân tích bối cảnh:**
     - ngồi trên gì, chỗ ngồi cao bao nhiêu so với gối;
     - bàn chân đặt ở đâu, lưng tựa vào đâu;
     - phía sau có gì, mặt đất làm bằng gì;
     - ánh sáng thế nào.
   - **Thông số ảnh:**
     - tiêu cự quy đổi 35mm, khẩu độ, tốc độ, ISO;
     - máy cao bao nhiêu, cách mẫu bao xa, góc máy.

   Claude cũng chạy AI của game trên ảnh để biết AI đọc sai ở đâu. Kết quả được ghi vào `audits/truth.json` ở trạng thái **chờ duyệt**.
3. **Bạn duyệt trong game**
   - Mở **Phòng AI → Duyệt phân tích ảnh**. Mục **Bộ học** liệt kê ảnh theo từng mục. Bấm vào một ảnh rồi xem lần lượt ba phần.
   - Chủ ảnh có cho thông số thì điền vào cột "Chủ ảnh cung cấp" ở phần Thông số ảnh. Tab sẽ tính độ lệch của từng ước tính.
   - Chỗ nào sai thì nói trong chat để Claude sửa.
4. **Chốt rồi dựng**
   - Claude dựng dáng ngồi vào thư viện dáng.
   - Claude dựng bối cảnh: chỗ ngồi đúng độ cao, chỗ đặt chân, phía sau, ánh sáng.
   - Bạn kiểm tra trong màn **Chụp lại** của ảnh đó.
5. **Nâng cấp phân tích**
   - Sau mỗi đợt, Claude chỉnh AI của game để đọc đúng hơn trên cả bộ ảnh của mục.
   - Claude báo tỉ lệ khớp trước và sau khi chỉnh.

Game cần được chạy từ thư mục dự án (ví dụ `python3 -m http.server` trong thư mục gốc), thì tab mới mở được ảnh trong `hoc/`.
