# MusicBox

Ứng dụng Android quản lý quán karaoke (music box): đặt phòng, thanh toán, vận hành phòng, ca làm, doanh thu.
Đồ án môn An toàn và bảo mật trong phát triển phần mềm di động.

- `server/`: API Node.js (Express 5) + SQLite (`node:sqlite`)
- `mobile/`: app React Native (Android)
- Kế hoạch: [../KeHoach_MusicBox.md](../KeHoach_MusicBox.md) · Thiết kế bảo mật: [../BaoMat_MusicBox.md](../BaoMat_MusicBox.md)

Phiên bản hiện tại: **v1.0-baseline** (chưa gia cố bảo mật 3 lớp; việc đó thuộc Giai đoạn 6).

## Chạy server

Yêu cầu Node.js 22.5+ (đã thử trên Node 26).

```powershell
cd server
npm install
npm start        # http://localhost:3000, tự tạo musicbox.db và dữ liệu mẫu
npm test         # test tích hợp
```

Muốn xem biểu đồ quản trị có số liệu, tạo 60 ngày lịch sử giả (tự sao lưu `musicbox.db` trước khi ghi, chạy lại thì bỏ qua):

```powershell
npm run demo:history
```

Cơ sở dữ liệu tạo từ trước chưa có ảnh món mẫu: chạy `npm run demo:images` để gắn (nguồn ảnh ở `server/assets/menu/NGUON.md`).

Tài khoản demo (chỉ dùng khi phát triển):

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản lý | manager@musicbox.test | Manager@123 |
| Nhân viên | staff1@musicbox.test | Staff@1234 |
| Khách | khach@musicbox.test | Khach@1234 |

## API chính

| Nhóm | Endpoint | Vai trò |
|---|---|---|
| Xác thực | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET/PATCH /auth/me`, `POST /auth/change-password` | mọi người |
| Phòng | `GET /rooms`, `/rooms/availability?start&end`, `/rooms/types`, `/rooms/price-rules` | đăng nhập |
| | `GET /rooms/board`, `PATCH /rooms/:id/status` | nhân viên+ |
| | `POST /rooms`, `/rooms/types`, `/rooms/price-rules`, `PATCH /rooms/types/:id`, `DELETE /rooms/price-rules/:id` | quản lý |
| Đặt phòng | `POST /bookings`, `GET /bookings`, `GET /bookings/:id`, `POST /bookings/:id/pay-deposit`, `POST /bookings/:id/cancel` | khách (của mình) / nhân viên+ |
| Vận hành | `POST /stays/check-in/:bookingId`, `/stays/walk-in`, `/stays/:id/extend`, `/stays/:id/change-room`, `/stays/:id/check-out`, `/stays/:id/pay`, `GET /stays` | nhân viên+ |
| Ngày lễ | `GET /rooms/holidays` (đăng nhập), `POST`, `DELETE /rooms/holidays/:id` (quản lý) | hệ số giá theo ngày, `MM-DD` lặp hằng năm |
| Thông báo | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read` | của chính mình |
| Chi phí | `POST/GET /expenses`, `DELETE /expenses/:id` (hủy mềm) | quản lý |
| Khuyến mãi | `GET/POST/PATCH /promos` (quản lý); `GET /stays/:id/bill?promo_code&use_points` xem trước hóa đơn | nhân viên+ xem trước |
| Điểm thân thiết | `GET /loyalty/me`, `GET /loyalty/:userId` (quản lý) | chỉ đọc |
| Thực đơn | `GET /menu` (nhân viên+), `POST /menu`, `PATCH /menu/:id` (quản lý) | xem: nhân viên+ |
| Gọi món | `POST /stays/:id/items`, `DELETE /stays/:id/items/:itemId` (hủy dòng, hoàn kho) | nhân viên+ |
| Thanh toán | `GET /payments`, `POST /payments/:id/refund` | đăng nhập / quản lý |
| Ca làm | `POST /shifts/open`, `/shifts/close`, `GET /shifts`, `POST /shifts`, `DELETE /shifts/:id` | nhân viên+ / quản lý xếp ca |
| Ảnh món | `PUT`, `DELETE /menu/:id/image` (quản lý); `GET /menu-images/:id` | công khai (chỉ xem) |
| Khách hàng | `GET /customers?q&sort`, `GET /customers/:id` | quản lý |
| Báo cáo | `GET /reports/overview?from&to`, `/reports/attention`, `/reports/summary`, `/reports/revenue`, `/reports/by-room`, `/reports/by-staff`, `/reports/occupancy`, `/reports/profit`, `/reports/items` | quản lý |
| Quản trị | `GET/POST/PATCH /users`, `GET /audit` | quản lý |

## Quy tắc nghiệp vụ

- Tiền tính theo bước 15 phút; giờ cao điểm 18–24h ×1.25, cuối tuần ×1.15 (lấy hệ số lớn nhất). Tối thiểu tính 1 giờ khi check-out.
- Đặt phòng 1–8 giờ; đặt cọc 30%; giữ chỗ chờ cọc 15 phút; kiểm tra trùng lịch trong transaction.
- Hủy trước giờ bắt đầu từ 2 giờ trở lên được hoàn cọc; quản lý có thể ép hoàn.
- Thanh toán chạy ở chế độ **sandbox** (không có tiền thật).
- Giờ địa phương cố định UTC+7; mọi thời gian lưu dạng ISO UTC.

## Kiểm thử bảo mật

```powershell
cd server
npm run demo:security                 # 31 ca hợp lệ và vi phạm qua HTTP thật, trên cơ sở dữ liệu tạm
npm run demo:security -- --step       # dừng sau mỗi nhóm, dùng khi thuyết trình
npm run demo:security -- --md kq.md   # ghi bảng kết quả để đưa vào báo cáo
```

HTTPS và ghim chứng chỉ được demo trên app: xem [mobile/PINNING.md](mobile/PINNING.md).

## Ghi chú về baseline

Đã có ngay từ đầu: băm mật khẩu scrypt, truy vấn tham số hóa, validate đầu vào bằng zod, UUID cho khóa chính,
RBAC ở server, kiểm tra sở hữu đơn đặt phòng, giá tính ở server, audit log, refresh token lưu dạng băm.

Đã bổ sung sau baseline: khóa tài khoản 15 phút sau 5 lần sai, giới hạn 20 lần thất bại/15 phút theo IP (đăng nhập sai và dò email khi đăng ký),
xoay vòng refresh token (dùng lại token cũ sẽ thu hồi mọi phiên), chặn hoàn tiền hai lần, CORS tắt mặc định.

Biến môi trường: `JWT_SECRET` (bắt buộc khi `NODE_ENV=production`, từ 32 ký tự; khi phát triển mà không đặt thì mỗi lần chạy dùng một khóa ngẫu nhiên), `CORS_ORIGINS` (danh sách origin, phân tách bằng dấu phẩy),
`TRUST_PROXY` (chỉ đặt khi chạy sau reverse proxy, để `req.ip` đúng), `DB_FILE`, `PORT`.

Cũng đã có: tự hủy đơn chờ cọc quá 15 phút và đơn no-show (quá giờ 30 phút, mất cọc); nhập lại mật khẩu cho hoàn tiền, tạo/khóa tài khoản, đổi vai trò, ép hoàn cọc;
phiên đăng nhập trên máy lưu trong Android Keystore; HTTPS bắt buộc ở production (`TLS_KEY` + `TLS_CERT`, hoặc `TRUST_PROXY` khi sau reverse proxy);
SSL pinning phía Android bắt buộc ở bản demo và release, kèm khóa ký riêng và rối mã R8 (xem [mobile/PINNING.md](mobile/PINNING.md)).

Giá ngày lễ (hệ số lớn nhất khi trùng giờ cao điểm/cuối tuần) và đệm dọn phòng 15 phút giữa hai ca (áp cho đặt phòng, gia hạn, đổi phòng, lịch phòng).
Thông báo trong app (xác nhận cọc, hủy, hoàn tiền, hết giữ chỗ, no-show, nhắc lịch 60 phút trước giờ, điểm thân thiết).
Khuyến mãi: mã giảm theo % hoặc số tiền, có hiệu lực/lượt dùng/hóa đơn tối thiểu. Điểm thân thiết: 1 điểm / 10.000đ hóa đơn phải trả, 1 điểm = 100đ, dùng tối đa 50% hóa đơn sau khuyến mãi (sổ cái chỉ ghi thêm; hoàn tiền thủ công sau đó **không** thu hồi điểm).
Lãi/lỗ = doanh thu thực thu (theo ngày thu tiền, đã trừ hoàn) − chi phí vận hành − giá vốn đồ ăn/uống của phiên đã check-out.
Danh sách `bookings`, `payments`, `audit`, `notifications` phân trang bằng `limit` + `before` và trả `next_cursor`.

Hóa đơn gộp: tiền giờ + đồ ăn/uống gọi trong phiên; khi check-out `total_amount` là tổng hai khoản, trừ cọc như cũ.

Chưa có (làm ở Giai đoạn 6): JWT ES256, nonce/timestamp chống replay,
ký ECDSA hóa đơn, mã hóa cột nhạy cảm, helmet/CORS chặt, chống root/giả mạo ứng dụng.
