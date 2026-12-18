# 02 — Bảng điểm (0–3, chấm điểm theo trường hợp xấu nhất; không chắc thì lấy thấp hơn)

1. Innovative — **1/3**. Bộ cục tím/trắng, thẻ có viền là mẫu phổ thông; chưa có gì đặc thù cho bài toán phòng karaoke. Bằng chứng: `theme.ts`, `ui.tsx` style `card`.
2. Useful — **2/3**. Tác vụ chính làm được, nhưng nhân viên phải qua hộp thoại 3 nút để mở phòng (`StaffScreens.tsx:29`) và Quản trị gom 8 chức năng vào một hàng chip (`ManagerScreens.tsx:128-135`).
3. Aesthetic — **1/3**. Không có hệ thống nhìn thấy được: 77 style viết tay, 13 giá trị khoảng cách, 10 cỡ chữ, emoji làm icon (01-evidence: Hình ảnh).
4. Understandable — **2/3**. Nhãn rõ, nhưng thao tác phòng ẩn sau chạm-vào-thẻ rồi mới hiện menu; icon emoji không nhất quán.
5. Unobtrusive — **2/3**. Nội dung là chính nhưng header đặc màu và viền mọi thẻ làm khung nổi hơn cần thiết (INFERRED).
6. Honest — **2/3**. Không thấy cường điệu hay mẹo ép người dùng; chưa rà soát hết chuỗi nên lấy thấp (tie-breaker).
7. Long-lasting — **1/3**. 2–3 dấu hiệu lỗi thời: emoji làm icon, nền lavender nhạt + tím mặc định, viền dày khắp nơi.
8. Thorough — **1/3**. Thiếu focus ô nhập, thiếu skeleton, thành công chỉ bằng hộp thoại hệ thống, không tránh bàn phím, 0 nhãn truy cập, hai thành phần dưới 44dp (01-evidence).
9. Environmentally friendly — **0/3**. Bỏ qua chế độ tối (tiêu chí 0 theo thang). Bundle ~1,29 MB là mức 1; không animation là điểm cộng nhưng không đủ nâng mức.
10. As little design as possible — **2/3**. Không trang trí thừa; có lặp mẫu (chip tab, `Alert` menu) có thể gộp.

**Tổng: 14/30.**
