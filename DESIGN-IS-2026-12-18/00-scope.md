# 00 — Phạm vi đánh giá

- **Đối tượng:** toàn bộ giao diện app MusicBox (`mobile/`): `App.tsx`, `src/ui.tsx`, `src/theme.ts`, 7 file trong `src/screens/` (~2.100 dòng).
- **Người dùng chính:** khách đặt phòng (customer), nhân viên quầy (staff), quản lý (manager). Nhân viên dùng app **nhiều giờ liền, trong phòng tối/quán karaoke**, thao tác nhanh bằng một tay.
- **Tác vụ chính:** khách: đặt phòng → trả cọc → nhận nhắc lịch. Nhân viên: xem sơ đồ phòng → mở phòng/check-in → gọi món → check-out → thu tiền. Quản lý: theo dõi doanh thu, lãi/lỗ, quản trị.
- **Ràng buộc:** React Native 0.88 (kiến trúc mới), Android, chưa chạy được emulator trên máy dev (RAM trống ~2,5 GB) nên chỉ kiểm chứng bằng test, `tsc`, ESLint, bundle Metro. Chấp nhận thêm `react-native-svg` + `lucide-react-native`. Giữ nguyên lớp dữ liệu (`api.ts`, hook, logic nghiệp vụ).
- **Quyết định của người dùng:** giao diện **tối là chính, tự theo hệ thống** (có bản sáng); **thêm thư viện icon**; **làm toàn bộ màn hình theo giai đoạn**.
- **Tham chiếu:** Material Design 3 (vai trò màu, thang chữ), WCAG 2.2 (tương phản 4.5:1, vùng chạm 44–48dp), giao diện bảng trạng thái phòng của phần mềm khách sạn (Flexkeeping/Cloudbeds), app karaoke/âm nhạc giao diện tối. Nguồn ở cuối `03-verdict.md`.
