# 01 — Bằng chứng (đo từ code, ngày 2026-12-18)

Mọi con số là số đếm/đo thật bằng script trên `mobile/src`, `mobile/App.tsx`. Phần "INFERRED" là suy từ code, chưa chạy trên máy.

## Cấu trúc
- Style viết tay `style={{…}}`: **77** chỗ; `StyleSheet.create`: chỉ **2** (ui.tsx + 1). Rải rác trong 7 màn hình.
- Lặp mẫu: 8 chip tab trong Quản trị (`ManagerScreens.tsx:128-135`) xếp chung một hàng tự xuống dòng.
- Menu thao tác phòng dựng bằng hộp thoại hệ thống: `StaffScreens.tsx:29` (`Alert.alert` 3 nút).
- Thông báo thành công/lỗi đều qua `Alert.alert` (`ui.tsx:315,319`; `BookingScreens.tsx:82`; `BookRoomScreen.tsx:72`).

## Hình ảnh
- Giá trị khoảng cách dùng: 0,3,4,6,8,10,12,14,16,24,28,32,40 (**13** giá trị, không theo lưới 4/8: 3, 6, 10, 14, 28).
- Cỡ chữ dùng: 10,11,12,13,15,16,18,20,22,34 (**10** cỡ; 12px dùng 19 lần, có 10–11px).
- Biểu tượng: **13 emoji** làm icon tab/nút (`App.tsx:22`, ví dụ 📅💳🔔🎤) — hiển thị khác nhau giữa các phiên bản Android.
- Header đặc màu tím + chữ trắng (`App.tsx:23`); toàn bộ thẻ có viền (`ui.tsx` style `card`).
- Màu cố định ngoài theme: `#EDE9FE` (ui.tsx:394 và nơi khác), `#fff`.
- Tương phản (tính bằng công thức WCAG): chữ chính/nền **15.3**; muted/nền **4.9**; trắng/primary **7.1**; trắng/accent **4.6**; trắng/danger **4.8**; **success/trắng 3.77 (không đạt 4.5)**; **warning/trắng 3.19 (không đạt 4.5)**. Chữ `success` dùng cho số tiền "+..." (`BookingScreens.tsx` thẻ Payment), `warning` dùng cho huy hiệu "Chờ cọc".
- Trạng thái: Empty 11, ErrorBox 13 (có). Loading: chỉ chữ "Đang tải…" 5 nơi + 4 `ActivityIndicator`, **không skeleton**. **Focus ô nhập: không có** (`ui.tsx:390` input chỉ có viền cố định). Disabled: opacity 0.5 (có). Thành công: hộp thoại hệ thống, **không toast**.
- **Chế độ tối: không có** (`useColorScheme` = 0 lần), trong khi `StatusBar` cố định `light-content` (`App.tsx:101`).

## Văn bản & trung thực
- Chữ tiếng Việt nhất quán, nhãn khớp hành vi trong các màn đã đọc (đăng nhập, phòng, hóa đơn). Chưa rà soát 100% chuỗi → ghi nhận giới hạn.
- "Giá" ước tính luôn gắn nhãn "tạm tính"/"ước tính"; thanh toán cọc "sandbox" chưa gắn nhãn rõ cho khách trong UI (INFERRED).

## Trọng lượng
- Bundle JS (Metro, release): **1.287.708 byte (~1,29 MB)** (đo ngày 2026-12-18, trước khi thêm thư viện icon). Không hoạt ảnh (0 `Animated`/`LayoutAnimation`). 1 poll thông báo/phút khi app hiện.

## Khả năng tiếp cận
- Thuộc tính `accessibilityLabel/Role/State`: **0** trong toàn app. `KeyboardAvoidingView`: **0** (bàn phím che ô nhập ở form dài, INFERRED).
- Vùng chạm: `Button` min 44dp (`ui.tsx:389`) < 48dp Android; **Chip ~36dp** (`ui.tsx:393`, paddingVertical 8 + chữ 15); **nút Stepper 36×36dp** (`ui.tsx:394`).
- Chữ nhỏ: 12px cho thông tin chính ở thẻ phòng ("Vào hh:mm · đến hh:mm") — khó đọc trong phòng tối.

## Khoảng trống
Chưa chụp màn hình thật (không chạy được emulator). Điểm #3, #5, #7 dựa vào code/token, đánh dấu INFERRED.
