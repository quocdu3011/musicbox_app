# Hệ thiết kế MusicBox (mobile)

Mọi giao diện lấy từ một nguồn: `src/theme/tokens.ts` (token) + `src/components.tsx`, `src/sheet.tsx`, `src/toast.tsx` (thành phần), import qua `src/ui.tsx`.

- **Chủ đề:** tối là chính, tự theo hệ thống; người dùng đổi ở Tài khoản → Giao diện (lưu bằng AsyncStorage). Lấy màu bằng `const { c } = useTheme()`, không dùng màu hex trong màn hình.
- **Khoảng cách:** `space` (4, 8, 12, 16, 24, 32). **Chữ:** 6 bậc `display/title/heading/body/label/caption` qua `<T variant>`; số tiền dùng `tabular`.
- **Vùng chạm:** ≥ 48dp (`TOUCH`); chip và nút nhỏ dùng `hitSlop`.
- **Tương phản:** mọi chữ ≥ 4.5:1 trên `bg/surface/raised`, kể cả chữ trên nền huy hiệu pha màu (`__tests__/tokens.test.ts`). Đổi màu phải giữ test này xanh.
- **Trạng thái cần có ở mỗi màn hình:** tải (`SkeletonCards`), rỗng (`Empty`), lỗi (`ErrorBox`), thành công/lỗi thao tác (toast qua `useAction`), focus và lỗi ô nhập (`Field`), vô hiệu hóa.
- **Truy cập:** nút/chip/thẻ bấm được đều có `accessibilityRole/Label/State` (đã có sẵn trong thành phần). Icon chỉ trang trí, nghĩa nằm ở nhãn chữ.
- **Icon:** thêm vào `src/icons.tsx` (import từng icon từ `lucide-react-native/icons/<tên>`, KHÔNG import cả thư viện: bundle tăng ~2 MB).
- **Chuyển động:** chỉ skeleton và toast; tắt khi bật "giảm chuyển động" (`useReduceMotion`). Đồng hồ còn lại của phòng (`useNow`) dừng khi app ở nền.
- **Biểu đồ:** chỉ dùng `src/charts.tsx` (`TimeChart`, `Donut`, `BusyGrid`, `RankList`), vẽ bằng `react-native-svg`. Một trục, một màu cho một chuỗi. Màu phân loại lấy từ `SERIES` theo thứ tự cố định của hạng mục; chú giải luôn ghi tên và số tiền.
- **Khu quản trị:** mỗi mục một tệp trong `src/screens/manager/`. Bộ lọc dùng `Filter` của `src/forms.tsx` (một hàng cuộn ngang), form thêm/sửa dùng `FormSheet` (lỗi hiện trong bảng vì toast nằm dưới Modal).
- **Thao tác nhiều lựa chọn:** `BottomSheet` + `ListRow`, không dùng `Alert` nhiều nút. `Alert` chỉ còn cho xác nhận hành động hủy/xóa (`confirm`).

Chưa kiểm chứng trên máy thật: hình ảnh thực tế, độ cân đối, hiệu năng. Xem `DESIGN-IS-2026-12-18/` cho bằng chứng và điểm trước khi làm lại.
