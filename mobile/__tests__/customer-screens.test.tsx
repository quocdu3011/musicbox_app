import React from 'react';
import { Alert, AppState, Text, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { BookingDetailScreen, BookingsScreen, PaymentsScreen } from '../src/screens/BookingScreens';
import { NotificationsScreen } from '../src/screens/NotificationsScreen';
import { ProfileScreen } from '../src/screens/ProfileScreen';
import * as api from '../src/api';
import { Mode, ThemeProvider } from '../src/theme';
import { ToastProvider } from '../src/ui';

const mockNav = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
  useNavigation: () => mockNav,
}));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
let mockRole = 'customer';
const mockLogout = jest.fn();
jest.mock('../src/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', role: mockRole, full_name: 'Lê An', email: 'an@x.vn', phone: null }, logout: mockLogout, setUser: jest.fn() }),
}));
jest.setTimeout(30000);

const booking = (over: Record<string, unknown> = {}) => ({
  id: 'b1', room_code: 'V01', room_type: 'VIP', status: 'pending', start_at: '2026-03-10T12:00:00.000Z', end_at: '2026-03-10T13:00:00.000Z',
  guests: 4, total_estimate: 300000, deposit: 90000, customer_name: 'Lê An', guest_name: null, customer_phone: '0900', guest_phone: null, ...over,
});

let root: ReactTestRenderer.ReactTestRenderer;
let onMode: jest.Mock;
const render = async (el: React.ReactElement, initialMode: Mode = 'dark') => {
  onMode = jest.fn();
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider initialMode={initialMode} onModeChange={onMode}><ToastProvider>{el}</ToastProvider></ThemeProvider>);
  });
};
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const btn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const starts = (prefix: string) => root.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(prefix) && typeof n.props.onPress === 'function')[0];
const press = (label: string) => act(async () => btn(label).props.onPress());
const confirmAlert = () => act(async () => {
  const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[];
  buttons.find(b => b.text !== 'Không')!.onPress!();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'customer';
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(api, 'post').mockResolvedValue({ stay: { id: 'st1' } } as never);
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

describe('BookingsScreen', () => {
  const rooms = [{ id: 'r1', code: 'M01' }, { id: 'r2', code: 'V01' }];
  const list = (rows: unknown[], next: string | null = null) => jest.spyOn(api, 'get').mockImplementation((async (p: string) => (p === '/rooms' ? { rooms } : { bookings: rows, next_cursor: next })) as never);
  test('nhân viên lọc theo phòng, kết hợp được với trạng thái; khách không có bộ lọc phòng', async () => {
    mockRole = 'staff';
    list([]);
    await render(<BookingsScreen />);
    const last = () => (api.get as jest.Mock).mock.calls.map(x => x[0] as string).filter(p => p.startsWith('/bookings')).at(-1);
    await press('V01');
    expect(last()).toBe('/bookings?room_id=r2&limit=30');
    expect(texts()).toContain('Không có đơn nào khớp bộ lọc');
    await press('Đã hủy');
    expect(last()).toBe('/bookings?status=cancelled&room_id=r2&limit=30');
    await press('Mọi phòng');
    expect(last()).toBe('/bookings?status=cancelled&limit=30');
    await press('Hôm nay');
    expect(last()).toMatch(/^\/bookings\?status=cancelled&date=\d{4}-\d{2}-\d{2}&limit=30$/);
    await act(async () => root.unmount());
    mockRole = 'customer';
    (api.get as jest.Mock).mockClear();
    await render(<BookingsScreen />);
    expect(btn('Mọi phòng')).toBeUndefined();
    expect(api.get).not.toHaveBeenCalledWith('/rooms');
  });
  test('khách: nút đặt phòng mới; thẻ đơn có nhãn đọc đủ và mở chi tiết', async () => {
    list([booking()]);
    await render(<BookingsScreen />);
    expect(btn('Đặt phòng mới')).toBeTruthy();
    expect(btn('Đặt phòng hộ khách')).toBeUndefined();
    const card = starts('Phòng V01, VIP, Chờ đặt cọc');
    expect(card.props.accessibilityLabel).toContain('300.000đ');
    await act(async () => card.props.onPress());
    expect(mockNav.navigate).toHaveBeenCalledWith('BookingDetail', { id: 'b1' });
  });
  test('nhân viên: đặt hộ khách và thấy tên khách trên thẻ', async () => {
    mockRole = 'staff';
    list([booking({ customer_name: null, guest_name: 'Khách lẻ' })]);
    await render(<BookingsScreen />);
    expect(btn('Đặt phòng hộ khách')).toBeTruthy();
    expect(texts()).toContain('Khách: Khách lẻ');
    await act(async () => btn('Đặt phòng hộ khách').props.onPress());
    expect(mockNav.navigate).toHaveBeenCalledWith('BookRoom', { forGuest: true });
  });
  test('lọc theo trạng thái gọi lại API với bộ lọc, chip báo đang chọn', async () => {
    list([]);
    await render(<BookingsScreen />);
    expect(texts()).toContain('Chưa có đơn đặt phòng');
    await press('Chờ cọc');
    expect(api.get).toHaveBeenLastCalledWith('/bookings?status=pending&limit=30');
    expect(btn('Chờ cọc').props.accessibilityState).toEqual({ selected: true });
    expect(btn('Tất cả').props.accessibilityState).toEqual({ selected: false });
  });
  test('mất kết nối: chỉ báo lỗi, không nói là chưa có đơn', async () => {
    jest.spyOn(api, 'get').mockRejectedValue(new api.ApiError(0, 'Không kết nối được máy chủ'));
    await render(<BookingsScreen />);
    expect(texts()).toContain('Không kết nối được máy chủ');
    expect(texts()).not.toContain('Chưa có đơn đặt phòng');
  });
  test('còn trang sau thì có nút Tải thêm', async () => {
    list([booking()], 'CURSOR');
    await render(<BookingsScreen />);
    await press('Tải thêm');
    expect(api.get).toHaveBeenLastCalledWith('/bookings?limit=30&before=CURSOR');
  });
});

describe('BookingDetailScreen', () => {
  const nav = { replace: jest.fn() } as any;
  const open = async (b: Record<string, unknown>, payments: unknown[] = [], extra: Record<string, unknown> = {}) => {
    jest.spyOn(api, 'get').mockResolvedValue({ booking: b, payments, ...extra } as never);
    await render(<BookingDetailScreen navigation={nav} route={{ params: { id: 'b1' } } as any} />);
  };
  test('khách, chờ cọc: thanh toán cọc qua cổng thử nghiệm (gắn nhãn rõ), có ghi chú giữ chỗ 15 phút', async () => {
    await open(booking());
    expect(texts()).toEqual(expect.arrayContaining(['Phòng V01', 'Chờ đặt cọc', 'Đơn được giữ chỗ 15 phút, cần đặt cọc để xác nhận.']));
    expect(btn('Thu cọc tiền mặt 90.000đ')).toBeUndefined();
    await press('Thanh toán cọc 90.000đ (cổng thử nghiệm)');
    expect(api.post).toHaveBeenCalledWith('/bookings/b1/pay-deposit', { method: 'sandbox' });
  });
  test('chờ cọc: đếm ngược hạn giữ chỗ; hết hạn thì báo rõ', async () => {
    await open(booking({ note: 'Trang trí sinh nhật' }), [], { pay_before: new Date(Date.now() + 7 * 60000 + 5000).toISOString() });
    expect(texts()).toEqual(expect.arrayContaining(['Còn 7 phút để đặt cọc, sau đó đơn tự hủy.', 'Ghi chú: Trang trí sinh nhật']));
    await act(async () => root.unmount());
    await open(booking(), [], { pay_before: new Date(Date.now() - 1000).toISOString() });
    expect(texts()).toContain('Đã hết thời gian giữ chỗ. Đơn sẽ tự hủy, hãy đặt lại.');
  });
  test('hủy đơn: nói đúng số tiền được hoàn hoặc bị mất của chính đơn này', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600000).toISOString();
    await open(booking({ status: 'confirmed' }), [], { cancel: { held: 90000, free_until: at(5) } });
    await press('Hủy đơn');
    expect((Alert.alert as jest.Mock).mock.calls.at(-1)![1]).toContain('Sẽ hoàn cọc 90.000đ');
    await act(async () => root.unmount());
    await open(booking({ status: 'confirmed' }), [], { cancel: { held: 90000, free_until: at(-1) } });
    await press('Hủy đơn');
    expect((Alert.alert as jest.Mock).mock.calls.at(-1)![1]).toContain('90.000đ sẽ không được hoàn');
  });
  test('khách xem hóa đơn phiên của mình, không có nút thu tiền; nhân viên mở được phiên chưa thu', async () => {
    const stay = { id: 'st9', status: 'completed', paid: 0, checkin_at: '2026-03-10T12:00:00Z', checkout_at: '2026-03-10T13:00:00Z', end_at: '2026-03-10T13:00:00Z', total_amount: 350000, discount: 0, deposit_paid: 90000, amount_due: 260000, refund_due: 0, items_total: 50000, items: [{ id: 'i', name: 'Bia', unit_price: 25000, qty: 2 }] };
    await open(booking({ status: 'completed' }), [], { stay });
    expect(texts()).toEqual(expect.arrayContaining(['Hóa đơn', '2 × Bia', '350.000đ', 'Chờ thanh toán']));
    expect(btn('Thu tiền phiên này')).toBeUndefined();
    await act(async () => root.unmount());
    mockRole = 'staff';
    await open(booking({ status: 'completed' }), [], { stay });
    await press('Thu tiền phiên này');
    expect(nav.replace).toHaveBeenCalledWith('StayDetail', { id: 'st9' });
  });
  test('nhân viên, chờ cọc: thu cọc tiền mặt hoặc chuyển khoản; thấy liên hệ khách', async () => {
    mockRole = 'staff';
    await open(booking());
    expect(texts()).toContain('Liên hệ');
    await press('Thu cọc tiền mặt 90.000đ');
    expect(api.post).toHaveBeenLastCalledWith('/bookings/b1/pay-deposit', { method: 'cash' });
    await press('Thu cọc chuyển khoản');
    expect(api.post).toHaveBeenLastCalledWith('/bookings/b1/pay-deposit', { method: 'transfer' });
  });
  test('nhân viên, đã xác nhận: check-in rồi chuyển sang phiên hát', async () => {
    mockRole = 'staff';
    await open(booking({ status: 'confirmed' }));
    await press('Check-in (mở phòng)');
    expect(api.post).toHaveBeenCalledWith('/stays/check-in/b1');
    expect(nav.replace).toHaveBeenCalledWith('StayDetail', { id: 'st1' });
  });
  test('hủy đơn hỏi xác nhận trước; hủy thường không gửi mật khẩu', async () => {
    (api.post as jest.Mock).mockResolvedValue({ booking: {}, refunded: 90000 });
    await open(booking({ status: 'confirmed' }));
    await press('Hủy đơn');
    expect(api.post).not.toHaveBeenCalled();
    await confirmAlert();
    expect(api.post).toHaveBeenCalledWith('/bookings/b1/cancel', { force_refund: false, confirm_password: undefined });
  });
  test('quản lý ép hoàn cọc: phải nhập lại mật khẩu trong bảng xác nhận; hủy bảng thì không gọi API', async () => {
    mockRole = 'manager';
    (api.post as jest.Mock).mockResolvedValue({ booking: {}, refunded: 90000 });
    await open(booking({ status: 'confirmed' }));
    await press('Hủy & hoàn cọc (ngoại lệ)');
    await confirmAlert();
    expect(texts()).toContain('Xác nhận hoàn cọc ngoại lệ');
    await act(async () => btn('Hủy').props.onPress());
    expect(api.post).not.toHaveBeenCalled();
    await press('Hủy & hoàn cọc (ngoại lệ)');
    await confirmAlert();
    await act(async () => root.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === 'Nhập mật khẩu của bạn để xác nhận')!.props.onChangeText('Manager@123'));
    await press('Xác nhận');
    expect(api.post).toHaveBeenCalledWith('/bookings/b1/cancel', { force_refund: true, confirm_password: 'Manager@123' });
  });
  test('giao dịch của đơn: hoàn tiền dấu − , thu dấu +', async () => {
    await open(booking({ status: 'cancelled' }), [
      { id: 'p1', kind: 'deposit', amount: 90000, method: 'sandbox', ref: 'SBX-1', created_at: '2026-03-10T05:00:00Z' },
      { id: 'p2', kind: 'refund', amount: 90000, method: 'sandbox', ref: 'SBX-2', created_at: '2026-03-10T05:10:00Z' },
    ]);
    expect(texts()).toEqual(expect.arrayContaining(['+90.000đ', '−90.000đ']));
    expect(btn('Hủy đơn')).toBeUndefined(); // đơn đã hủy không còn nút hủy
  });
});

test('PaymentsScreen: dấu +/−, trạng thái rỗng', async () => {
  jest.spyOn(api, 'get').mockResolvedValue({ payments: [{ id: 'p1', kind: 'final', amount: 200000, method: 'cash', ref: 'PAY-1', created_at: '2026-03-10T05:00:00Z' }], next_cursor: null } as never);
  await render(<PaymentsScreen />);
  expect(texts()).toContain('+200.000đ');
  await act(async () => root.unmount());
  jest.spyOn(api, 'get').mockResolvedValue({ payments: [], next_cursor: null } as never);
  await render(<PaymentsScreen />);
  expect(texts()).toContain('Chưa có giao dịch');
});

describe('NotificationsScreen', () => {
  const notes = [
    { id: 'n1', type: 'booking.confirmed', title: 'Đặt phòng thành công', body: 'Phòng V01 đã xác nhận', entity: 'booking', entity_id: 'b1', read_at: null, created_at: '2026-03-10T05:00:00Z' },
    { id: 'n2', type: 'x', title: 'Cũ', body: 'đã đọc', entity: null, entity_id: null, read_at: '2026-03-10T05:30:00Z', created_at: '2026-03-09T05:00:00Z' },
  ];
  beforeEach(() => {
    jest.spyOn(api, 'get').mockImplementation((async (p: string) => (p.startsWith('/notifications/unread') ? { unread: 1 } : { notifications: notes, next_cursor: null })) as never);
  });
  test('thông báo chưa đọc được đánh dấu cho trình đọc màn hình; chạm thì đánh dấu đã đọc và mở đơn', async () => {
    await render(<NotificationsScreen />);
    expect(starts('Chưa đọc. Đặt phòng thành công').props.accessibilityLabel).toContain('Phòng V01 đã xác nhận');
    expect(starts('Cũ.').props.accessibilityLabel.startsWith('Chưa đọc')).toBe(false);
    await act(async () => starts('Chưa đọc. Đặt phòng thành công').props.onPress());
    expect(api.post).toHaveBeenCalledWith('/notifications/read', { ids: ['n1'] });
    expect(mockNav.navigate).toHaveBeenCalledWith('BookingDetail', { id: 'b1' });
  });
  test('"Đánh dấu đã đọc tất cả" hiện số chưa đọc và gọi đúng API', async () => {
    await render(<NotificationsScreen />);
    await press('Đánh dấu đã đọc tất cả (1)');
    expect(api.post).toHaveBeenCalledWith('/notifications/read', { all: true });
  });
});

describe('ProfileScreen', () => {
  beforeEach(() => {
    jest.spyOn(api, 'get').mockResolvedValue({ balance: 25, rules: { earn_per_vnd: 10000, point_value_vnd: 100, max_share: 0.5 }, history: [{ id: 'h1', delta: 25, reason: 'earn', stay_id: 's', created_at: '2026-03-10T05:00:00Z' }] } as never);
  });
  test('chọn giao diện Theo hệ thống / Tối / Sáng, báo ra ngoài để lưu', async () => {
    await render(<ProfileScreen />, 'dark');
    expect(btn('Tối').props.accessibilityState).toEqual({ selected: true });
    expect(btn('Theo hệ thống').props.accessibilityState).toEqual({ selected: false });
    await press('Sáng');
    expect(onMode).toHaveBeenCalledWith('light');
    expect(btn('Sáng').props.accessibilityState).toEqual({ selected: true });
    await press('Theo hệ thống');
    expect(onMode).toHaveBeenLastCalledWith('system');
  });
  test('khách thấy điểm thân thiết; nhân viên thì không', async () => {
    await render(<ProfileScreen />);
    expect(texts()).toEqual(expect.arrayContaining(['25 điểm', 'Điểm thân thiết']));
    await act(async () => root.unmount());
    mockRole = 'staff';
    await render(<ProfileScreen />);
    expect(texts()).not.toContain('Điểm thân thiết');
  });
  test('đăng xuất hỏi xác nhận', async () => {
    await render(<ProfileScreen />);
    await press('Đăng xuất');
    expect(mockLogout).not.toHaveBeenCalled();
    await confirmAlert();
    expect(mockLogout).toHaveBeenCalled();
  });
});
