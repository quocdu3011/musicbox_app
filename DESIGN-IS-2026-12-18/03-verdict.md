# 03 — Kết luận

**REDESIGN** (tổng 14/30 < 20; theo luật cơ học của skill). Phạm vi là **lớp giao diện và tương tác**: giữ nguyên lớp dữ liệu, nghiệp vụ, điều hướng theo vai trò, tông màu tím/hồng thương hiệu.

Điều này không phải "làm lại app": `api.ts`, hook `useGet/usePaged/useAction/useUnread`, kiểm tra hợp lệ ở `format.ts` và toàn bộ test logic được giữ.

## 5 việc có đòn bẩy lớn nhất
1. **#3 Aesthetic / #10:** thay 77 style viết tay bằng một hệ token (lưới 4/8, thang chữ 6 bậc theo kiểu M3, bán kính, độ nổi) và bộ thành phần dùng chung. Bằng chứng: 01-evidence → Hình ảnh.
2. **#9 / #7:** chế độ tối là mặc định, tự theo hệ thống, có bản sáng; thay 13 emoji bằng bộ icon thống nhất. Bằng chứng: `useColorScheme` = 0; `App.tsx:22`.
3. **#8 Thorough:** bổ sung trạng thái còn thiếu: vòng focus, skeleton khi tải, toast thay hộp thoại thành công, `KeyboardAvoidingView`, nhãn/role truy cập, vùng chạm ≥ 48dp, sửa tương phản `success`/`warning` (3.77, 3.19). Bằng chứng: 01-evidence → Hình ảnh, Khả năng tiếp cận.
4. **#2 / #4 Useful, Understandable:** thay `Alert` 3 nút ở sơ đồ phòng bằng bảng thao tác (bottom sheet) có nhãn rõ; tách 8 chip Quản trị thành danh sách nhóm chức năng có icon. Bằng chứng: `StaffScreens.tsx:29`, `ManagerScreens.tsx:128-135`.
5. **#1 Innovative:** sơ đồ phòng "tầng quán" hiển thị trạng thái bằng màu + icon + thời gian còn lại của phòng đang hát (thanh tiến độ), đặc thù cho karaoke thay vì thẻ chung chung.

## Nguồn tham chiếu
- Material Design 3 màu/chữ: https://developer.android.com/design/ui/mobile/guides/styles/color
- WCAG/vùng chạm cho app di động: https://developer.mozilla.org/en-US/docs/Web/Accessibility/Mobile_Accessibility_Checklist
- Tài liệu truy cập của React Native: https://reactnative.dev/docs/accessibility
- Lucide cho React Native: https://lucide.dev/guide/packages/lucide-react-native
- Mẫu bảng trạng thái phòng: https://help.mews.com/s/article/mobile-room-overview , https://www.cloudbeds.com/housekeeping-software/
- Cảm hứng giao diện tối/âm nhạc: https://designmodo.com/dark-mobile-apps , https://uxplanet.org/ui-inspiration-15-interface-designs-based-on-the-elegance-of-darkness-22444315572b
