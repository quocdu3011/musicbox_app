import { CATEGORY_LABEL, EXPENSE_LABEL, KIND_LABEL, METHOD_LABEL, ROLE_LABEL, ROOM_STATUS, fmtDateTime, money } from '../../format';

const TITLE: Record<string, string> = {
  'auth.login': 'Đăng nhập', 'auth.login_failed': 'Đăng nhập sai', 'auth.login_locked': 'Khóa đăng nhập do sai nhiều lần', 'auth.login_blocked': 'Chặn đăng nhập',
  'auth.refresh_reuse': 'Phát hiện dùng lại phiên cũ', 'auth.change_password': 'Đổi mật khẩu', 'auth.change_password_failed': 'Đổi mật khẩu thất bại',
  'booking.create': 'Tạo đơn đặt phòng', 'booking.cancel': 'Hủy đơn đặt phòng', 'booking.expire': 'Đơn hết hạn giữ chỗ', 'booking.no_show': 'Khách không đến',
  'payment.deposit': 'Thu tiền cọc', 'payment.refund': 'Hoàn tiền',
  'stay.check_in': 'Nhận phòng', 'stay.walk_in': 'Mở phòng khách vãng lai', 'stay.extend': 'Gia hạn giờ hát', 'stay.change_room': 'Đổi phòng', 'stay.add_item': 'Gọi món',
  'stay.void_item': 'Hủy món đã gọi', 'stay.check_out': 'Trả phòng', 'stay.pay': 'Thu tiền phiên hát',
  'menu.create': 'Thêm món', 'menu.update': 'Sửa món', 'menu.restock': 'Nhập kho', 'menu.set_image': 'Đổi ảnh món', 'menu.remove_image': 'Bỏ ảnh món',
  'room.create': 'Thêm phòng', 'room.set_status': 'Đổi trạng thái phòng', 'room_type.create': 'Thêm loại phòng', 'room_type.update': 'Sửa loại phòng',
  'price_rule.create': 'Thêm khung giá', 'price_rule.delete': 'Xóa khung giá', 'holiday.create': 'Thêm ngày lễ', 'holiday.delete': 'Xóa ngày lễ',
  'promo.create': 'Tạo mã khuyến mãi', 'promo.update': 'Sửa mã khuyến mãi', 'expense.create': 'Ghi khoản chi', 'expense.void': 'Hủy khoản chi',
  'shift.schedule': 'Xếp ca', 'shift.delete': 'Xóa ca', 'shift.open': 'Mở ca', 'shift.close': 'Đóng ca',
  'user.register': 'Khách đăng ký', 'user.create': 'Tạo tài khoản', 'user.update': 'Sửa tài khoản', 'user.update_profile': 'Sửa hồ sơ cá nhân', 'customer.view': 'Xem hồ sơ khách', 'report.view': 'Xem báo cáo',
};
/** Thao tác chưa có tên tiếng Việt thì hiện nguyên mã, không giấu. */
export const auditTitle = (action: string) => TITLE[action] ?? action;

const text = (v: unknown) => String(v);
const vnd = (v: unknown) => money(Number(v));
const yesNo = (v: unknown) => (v ? 'có' : 'không');
const from = (map: Record<string, string>) => (v: unknown) => map[String(v)] ?? String(v);

const FIELD: Record<string, [string, (v: unknown) => string]> = {
  name: ['Tên', text], full_name: ['Họ tên', text], email: ['Email', text], phone: ['Điện thoại', text], code: ['Mã', text], reason: ['Lý do', text], note: ['Ghi chú', text],
  role: ['Vai trò', from(ROLE_LABEL)], active: ['Hoạt động', yesNo], category: ['Nhóm', from({ ...CATEGORY_LABEL, ...EXPENSE_LABEL })],
  method: ['Phương thức', from(METHOD_LABEL)], kind: ['Loại', from({ ...KIND_LABEL, percent: 'theo %', fixed: 'số tiền' })],
  price: ['Giá bán', vnd], cost: ['Giá vốn', vnd], price_per_hour: ['Giá mỗi giờ', vnd], amount: ['Số tiền', vnd], total: ['Tổng', vnd], room_amount: ['Tiền giờ', vnd],
  items_total: ['Tiền món', vnd], discount: ['Giảm', vnd], due: ['Phải thu', vnd], refund: ['Trả lại', vnd], amount_due: ['Phải thu', vnd], refund_due: ['Trả lại', vnd],
  refunded: ['Đã hoàn', vnd], deposit_held: ['Cọc đang giữ', vnd], collected: ['Tổng thu', vnd], cash_expected: ['Tiền mặt hệ thống', vnd], cash_counted: ['Tiền mặt đếm', vnd],
  min_total: ['Hóa đơn tối thiểu', vnd], qty: ['Số lượng', text], stock: ['Tồn kho', text], minutes: ['Số phút', text], max_uses: ['Lượt tối đa', text], multiplier: ['Hệ số', text],
  capacity: ['Sức chứa', text], promo_code: ['Mã giảm', text], points_used: ['Điểm dùng', text], points_earned: ['Điểm cộng', text], spent_on: ['Ngày chi', text], date: ['Ngày', text],
  start_at: ['Bắt đầu', v => fmtDateTime(String(v))], end_at: ['Kết thúc', v => fmtDateTime(String(v))], valid_to: ['Hạn', v => fmtDateTime(String(v))],
  from: ['Từ', from(ROOM_STATUS)], to: ['Sang', from(ROOM_STATUS)],
};
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Chi tiết nhật ký thành câu ngắn: "Giá bán: 10.000đ → 12.000đ". Bỏ qua id kỹ thuật, ô trống và trường không rõ nghĩa. */
export function auditDetail(detail: unknown): string {
  if (!isObject(detail)) {
    return '';
  }
  const change = isObject(detail.change) ? detail.change : null;
  const before = change && isObject(detail.before) ? detail.before : {};
  const parts: string[] = [];
  for (const [k, v] of Object.entries(change ?? detail)) {
    const field = FIELD[k];
    if (!field || v === null || v === undefined || v === '' || isObject(v) || UUID.test(String(v))) {
      continue;
    }
    const [name, show] = field;
    const label = k === 'to' && /^\d{4}-/.test(String(v)) ? 'Đến' : name; // khoảng ngày của báo cáo, không phải trạng thái phòng
    const old = before[k];
    if (old === v) {
      continue;
    }
    parts.push(`${label}: ${old !== undefined && old !== null ? `${show(old)} → ` : ''}${show(v)}`);
  }
  return parts.join(' · ');
}
