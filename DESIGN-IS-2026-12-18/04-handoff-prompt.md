# 04 — Bản giao cho bước lập kế hoạch/triển khai

````
/make-plan Redesign giao diện app MusicBox (mobile/). Bản hiện tại chấm 14/30 theo 10 nguyên tắc của Dieter Rams, thiếu hụt nặng ở #9 (không có chế độ tối: 0/3), #3, #7, #8 (mỗi mục 1/3).

Verdict:
> REDESIGN lớp giao diện và tương tác (không đụng lớp dữ liệu/nghiệp vụ), vì tổng 14/30 < 20 và không có hệ thống thiết kế nhìn thấy được (77 style viết tay, 13 giá trị khoảng cách, 10 cỡ chữ, 13 emoji làm icon).

Why redesign and not refine: không có hệ thống nào để tinh chỉnh; mọi thành phần phải dựng lại trên token chung.

Preserve:
- Màu thương hiệu tím #6D28D9 và hồng #DB2777 (mobile/src/theme.ts:2-4) làm nguồn cho bảng màu mới.
- Điều hướng theo vai trò (CustomerTabs/StaffTabs/ManagerTabs, App.tsx), API/hook (api.ts, useGet/usePaged/useAction/useUnread/usePasswordPrompt), toàn bộ test logic và format.ts.

Discard:
- Emoji làm icon tab/nút. Evidence: App.tsx:22. Failure #3, #7.
- Style viết tay rải khắp màn hình. Evidence: 77 chỗ `style={{`. Failure #3.
- Menu thao tác phòng bằng Alert 3 nút. Evidence: StaffScreens.tsx:29. Failure #2, #4.
- Một hàng 8 chip làm điều hướng Quản trị. Evidence: ManagerScreens.tsx:128-135. Failure #2, #4.
- Alert hệ thống làm phản hồi thành công. Evidence: ui.tsx:315. Failure #8.

Top moves:
1. #3/#10: token (lưới 4/8, thang chữ 6 bậc, bán kính, độ nổi) + thành phần dùng chung thay 77 style viết tay.
2. #9/#7: giao diện tối là mặc định theo hệ thống, có bản sáng, bộ icon lucide thay emoji.
3. #8: focus, skeleton, toast, KeyboardAvoidingView, nhãn/role truy cập, vùng chạm >= 48dp, sửa tương phản success/warning.
4. #2/#4: bottom sheet thao tác phòng; Quản trị thành danh sách nhóm chức năng có icon.
5. #1: sơ đồ phòng "tầng quán" có thời gian còn lại của phòng đang hát.

Redesign principles in priority order:
1. Useful (#2) — nhân viên mở phòng/check-out trong ít chạm nhất, một tay, trong phòng tối.
2. Aesthetic (#3) — một hệ thống nhìn thấy được; không còn giá trị khoảng cách/cỡ chữ ngoài thang.
3. Thorough (#8) — đủ trạng thái rỗng/tải/lỗi/thành công/focus/vô hiệu hóa và truy cập.

Deliverables: tokens + ThemeProvider (tối/sáng/hệ thống), thành phần dùng chung, 7 giai đoạn có commit, bảng kiểm trạng thái, kiểm tra tương phản bằng test, README/DESIGN.md.

Anti-patterns: bê cấu trúc cũ sang style mới; hai hệ thống song song vô thời hạn (phải xóa `colors` tĩnh ở giai đoạn cuối); thêm hoạt ảnh trang trí; dùng màu ngoài token.
````
