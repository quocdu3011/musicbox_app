import React from 'react';
import { AppState, BackHandler, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { AdminScreen } from '../src/screens/manager/AdminScreen';
import { DashboardScreen, deltaText } from '../src/screens/manager/DashboardScreen';
import { auditDetail, auditTitle } from '../src/screens/manager/auditText';
import * as api from '../src/api';
import { ThemeProvider } from '../src/theme';
import { ToastProvider } from '../src/ui';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]), useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('react-native-image-picker', () => ({ launchImageLibrary: jest.fn() }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.mock('../src/AuthContext', () => ({ useAuth: () => ({ user: { id: 'm1', role: 'manager' } }) }));
jest.setTimeout(30000);

let root: ReactTestRenderer.ReactTestRenderer;
const render = async (el: React.ReactElement, scheme: 'dark' | 'light' = 'dark') => {
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider systemScheme={scheme}><ToastProvider>{el}</ToastProvider></ThemeProvider>);
  });
};
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const type = (label: string, v: string) => act(async () => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0].props.onChangeText(v));
const press = (label: string) => act(async () => btn(label).props.onPress());
const btn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel?.startsWith?.(label) && typeof n.props.onPress === 'function')[0];

const kpis = { revenue: 2000000, expenses: 500000, cogs: 100000, profit: 1400000, stays: 9, avg_bill: 222000, occupancy_rate: 0.25, bookings: 10, cancelled: 1, cancel_rate: 0.1 };
const overview = {
  days: 7, group: 'day', current: kpis, previous: { ...kpis, revenue: 1000000, cancel_rate: 0.05 },
  series: [{ period: '2026-03-09', revenue: 800000, profit: -200000 }, { period: '2026-03-10', revenue: 1200000, profit: 1600000 }],
  methods: [{ key: 'cash', amount: 1500000 }, { key: 'transfer', amount: 500000 }], expenses: [{ key: 'rent', amount: 500000 }], busy: [{ dow: 6, hour: 20, n: 5 }],
};
const attention = {
  low_stock: [{ id: 'm1', name: 'Snack', stock: 3 }], overdue_stays: [{ id: 's1', room_code: 'V01', end_at: '2026-03-10T10:00:00Z', customer_name: 'Anh Hùng' }],
  unpaid_stays: [{ id: 's2', room_code: 'M02', amount_due: 250000, refund_due: 0, customer_name: null }], pending_bookings: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(api, 'get').mockImplementation((async (p: string) => {
    if (p.startsWith('/users')) return { users: [{ id: 'u2', full_name: 'Trần NV', email: 'nv@x.vn', role: 'staff', active: true }] };
    if (p.startsWith('/audit')) return { logs: [], next_cursor: null };
    if (p.startsWith('/reports/summary')) return { date: '2026-03-10', revenue_today: 1250000, bookings_today: 7, active_stays: 3, rooms: [] };
    if (p.startsWith('/reports/overview')) return overview;
    if (p.startsWith('/reports/attention')) return attention;
    if (p.startsWith('/reports/items')) return { rows: [{ name: 'Bia', qty: 12, revenue: 300000, cost: 180000, gross_profit: 120000 }] };
    if (p.startsWith('/reports/by-room')) return { rows: [{ room_code: 'V01', room_type: 'VIP', stays: 4, used_hours: 10, billed: 900000, items_total: 100000, room_total: 800000 }] };
    if (p.startsWith('/reports/by-staff')) return { rows: [{ user_id: 'u2', full_name: 'Trần NV', transactions: 5, net: 700000 }] };
    if (p.startsWith('/reports/occupancy')) return { days: 7, rooms: 1, used_hours: 10, capacity_hours: 112, occupancy_rate: 0.09 };
    // các danh sách khác: đúng hình dạng phản hồi của server (mảng rỗng)
    return { room_types: [], rooms: [], items: [], expenses: [], total: 0, promos: [], price_rules: [], holidays: [], shifts: [], users: [], customers: [], payments: [], summary: { count: 0, collected: 0, refunded: 0 } };
  }) as never);
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

describe('AdminScreen', () => {
  test('mở ra danh sách nhóm chức năng có mô tả, không còn hàng chip', async () => {
    await render(<AdminScreen />);
    expect(texts()).toEqual(expect.arrayContaining(['Vận hành', 'Kinh doanh', 'Hệ thống', 'Phòng', 'Giá phòng', 'Khuyến mãi', 'Nhân sự', 'Nhật ký']));
    expect(btn('Nhân sự. Tài khoản và vai trò').props.accessibilityRole).toBe('button');
    expect(api.get).not.toHaveBeenCalled(); // chưa vào mục nào thì chưa tải gì
  });
  test('chọn một mục thì mở mục đó và có nút quay lại; quay lại thì về danh sách', async () => {
    await render(<AdminScreen />);
    await act(async () => btn('Nhân sự.').props.onPress());
    expect(texts()).toContain('Thêm nhân sự');
    expect(texts()).toContain('Trần NV');
    expect(texts()).not.toContain('Vận hành');
    await act(async () => btn('Quản trị · Nhân sự').props.onPress());
    expect(texts()).toContain('Vận hành');
  });
  test('nút Back phần cứng của Android quay lại danh sách thay vì thoát màn hình', async () => {
    let handler: (() => boolean) | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_e: string, h: () => boolean) => {
      handler = h;
      return { remove: jest.fn() };
    }) as never);
    await render(<AdminScreen />);
    expect(handler).toBeUndefined(); // ở danh sách gốc không chặn Back
    await act(async () => btn('Nhật ký.').props.onPress());
    expect(handler).toBeDefined();
    let handled = false;
    await act(async () => {
      handled = handler!();
    });
    expect(handled).toBe(true);
    expect(texts()).toContain('Vận hành');
  });
  test('mỗi nhóm mở đúng nội dung', async () => {
    for (const [row, heading] of [['Phòng.', 'Thêm phòng mới'], ['Thực đơn và kho.', 'Thêm món'], ['Chi phí.', 'Ghi khoản chi'], ['Khuyến mãi.', 'Tạo mã khuyến mãi'], ['Giá phòng.', 'Ngày lễ'], ['Ca làm.', 'Xếp ca mới'], ['Khách hàng.', 'Khách hàng (0)'], ['Giao dịch.', 'Danh sách giao dịch']] as const) {
      await render(<AdminScreen />);
      await act(async () => btn(row).props.onPress());
      expect(texts()).toContain(heading);
      await act(async () => root.unmount());
    }
    await render(<AdminScreen />); // để afterEach có gì để gỡ
  });
});

describe('nghiệp vụ trong khu quản trị', () => {
  const mockGet = (over: Record<string, unknown>) => {
    const base = (api.get as jest.Mock).getMockImplementation()!;
    (api.get as jest.Mock).mockImplementation(async (p: string) => {
      const hit = Object.keys(over).find(k => p.startsWith(k));
      return hit ? over[hit] : base(p);
    });
  };
  const openTab = async (tab: string) => render(<AdminScreen route={{ params: { tab: tab as never } }} />);

  test('mở thẳng một mục từ Tổng quan qua tham số', async () => {
    await openTab('menu');
    expect(texts()).toContain('Thêm món');
  });
  test('thực đơn: sửa giá không gửi tồn kho (tránh ghi đè số vừa bán); nhập kho cộng dồn; lọc sắp hết', async () => {
    const item = { id: 'm1', name: 'Snack', category: 'food', price: 20000, cost: 9000, stock: 3, active: true };
    mockGet({ '/menu': { items: [item, { ...item, id: 'm2', name: 'Bia', category: 'drink', stock: 90 }] } });
    const patch = jest.spyOn(api, 'patch').mockResolvedValue({} as never);
    const post = jest.spyOn(api, 'post').mockResolvedValue({} as never);
    await openTab('menu');
    await press('Sắp hết');
    expect(texts()).toContain('Snack');
    expect(texts()).not.toContain('Bia');
    await press('Sửa');
    await type('Giá bán (VND)', '22000');
    await press('Lưu món');
    expect(patch).toHaveBeenCalledWith('/menu/m1', { name: 'Snack', category: 'food', price: 22000, cost: 9000 });
    await press('Nhập kho');
    await type('Số lượng nhập thêm', '50');
    await press('Cộng vào kho');
    expect(post).toHaveBeenCalledWith('/menu/m1/restock', { qty: 50 });
  });
  test('ảnh món: gửi ảnh lỗi rồi lưu lại thì không tạo trùng món; bỏ ảnh; hủy chọn thì giữ nguyên', async () => {
    const picker = require('react-native-image-picker').launchImageLibrary as jest.Mock;
    mockGet({ '/menu': { items: [{ id: 'm1', name: 'Snack', category: 'food', price: 20000, cost: 9000, stock: null, active: true, image: '/menu-images/m1?v=1' }] } });
    const post = jest.spyOn(api, 'post').mockResolvedValue({ id: 'moi' } as never);
    const patch = jest.spyOn(api, 'patch').mockResolvedValue({} as never);
    const del = jest.spyOn(api, 'del').mockResolvedValue({} as never);
    const put = jest.spyOn(api, 'put').mockRejectedValueOnce(new api.ApiError(0, 'Mất mạng')).mockResolvedValue({} as never);
    await openTab('menu');
    await press('Thêm món');
    await type('Tên món', 'Khô bò');
    await type('Giá bán (VND)', '50000');
    picker.mockResolvedValue({ assets: [{ base64: 'AAAA' }] });
    await press('Chọn ảnh');
    await press('Lưu món');
    expect(texts()).toContain('Mất mạng');
    await press('Lưu món');
    expect(post).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith('/menu/moi', expect.objectContaining({ name: 'Khô bò' }));
    expect(put).toHaveBeenLastCalledWith('/menu/moi/image', { data: 'AAAA' });

    put.mockClear();
    await press('Sửa');
    picker.mockResolvedValue({ didCancel: true });
    await press('Đổi ảnh');
    await press('Lưu món');
    expect(put).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    await press('Sửa');
    await press('Bỏ ảnh');
    await press('Lưu món');
    expect(del).toHaveBeenCalledWith('/menu/m1/image');
  });
  test('giao dịch: hoàn tiền cần lý do và mật khẩu; lỗi hiện trong bảng, không mất dữ liệu; đã hoàn hết thì không còn nút', async () => {
    const p = { id: 'p1', kind: 'final', amount: 300000, refunded: 100000, method: 'cash', ref: 'PAY-1', created_at: '2026-03-10T10:00:00Z', room_code: 'S01', customer_name: 'Lan' };
    mockGet({ '/payments': { payments: [p, { ...p, id: 'p2', refunded: 300000 }], next_cursor: null, summary: { count: 2, collected: 600000, refunded: 400000 } } });
    const post = jest.spyOn(api, 'post').mockRejectedValue(new api.ApiError(403, 'Mật khẩu xác nhận không đúng'));
    await openTab('payments');
    expect(texts()).toEqual(expect.arrayContaining(['Thực thu', '200.000đ', 'Đã hoàn hết']));
    await press('Hoàn 200.000đ');
    expect(btn('Xác nhận hoàn tiền').props.accessibilityState.disabled).toBe(true);
    await type('Lý do hoàn (ít nhất 3 ký tự)', 'Khách phàn nàn');
    await type('Mật khẩu của bạn để xác nhận', 'sai');
    await press('Xác nhận hoàn tiền');
    expect(post).toHaveBeenCalledWith('/payments/p1/refund', { reason: 'Khách phàn nàn', password: 'sai' });
    expect(texts()).toContain('Mật khẩu xác nhận không đúng');
    expect(btn('Xác nhận hoàn tiền')).toBeDefined();
  });
  test('ca làm: hiện chênh lệch tiền mặt; ca cũ không có số đếm thì nói rõ', async () => {
    const s = { id: '1', full_name: 'Trần NV', start_at: '2026-03-10T03:00:00Z', end_at: '2026-03-10T11:00:00Z', opened_at: null, closed_at: null, status: 'closed', note: null, cash_expected: 450000, cash_counted: 440000 };
    mockGet({ '/shifts': { shifts: [s, { ...s, id: '2', cash_counted: 450000 }, { ...s, id: '3', cash_expected: null, cash_counted: null }] } });
    await openTab('shifts');
    expect(texts()).toEqual(expect.arrayContaining(['Thiếu 10.000đ', 'Khớp', 'Ca này không có số tiền đếm để đối soát']));
    await press('Lệch tiền');
    expect(texts()).toContain('Thiếu 10.000đ');
    expect(texts()).not.toContain('Khớp');
  });
  test('khách hàng: mở hồ sơ, bấm một đơn thì sang chi tiết đơn', async () => {
    const u = { id: 'c1', full_name: 'Đặng Bảo', email: 'b@x.vn', phone: null, active: true, created_at: '2026-01-01T00:00:00Z', visits: 2, spent: 600000, points: 60, last_visit: '2026-03-10T10:00:00Z' };
    mockGet({ '/customers/c1': { customer: { ...u, cancelled: 1 }, bookings: [{ id: 'b9', start_at: '2026-03-10T10:00:00Z', end_at: '2026-03-10T12:00:00Z', status: 'completed', total_estimate: 1, total_amount: 400000, room_code: 'V01' }] }, '/customers?': { customers: [u], total: 1 } });
    await openTab('customers');
    await press('Đặng Bảo');
    expect(texts()).toEqual(expect.arrayContaining(['Trung bình mỗi lượt', '300.000đ']));
    await press('V01 · 400.000đ');
    expect(mockNavigate).toHaveBeenCalledWith('BookingDetail', { id: 'b9' });
  });
  test('nhật ký đọc được bằng tiếng Việt, bỏ id kỹ thuật, thao tác lạ hiện nguyên mã', () => {
    expect(auditTitle('stay.check_out')).toBe('Trả phòng');
    expect(auditTitle('x.moi')).toBe('x.moi');
    expect(auditDetail({ before: { price: 10000, active: true }, change: { price: 12000, active: true } })).toBe('Giá bán: 10.000đ → 12.000đ');
    expect(auditDetail({ from: 'cleaning', to: 'available', la: 1 })).toBe('Từ: Đang dọn · Sang: Trống');
    expect(auditDetail({ from: '3001ac6d-1c9e-44b0-8b6b-fc786133a126' })).toBe('');
    expect(auditDetail({ from: '2026-03-01', to: '2026-03-10' })).toBe('Từ: 2026-03-01 · Đến: 2026-03-10');
    expect(auditDetail(null)).toBe('');
  });
});

describe('DashboardScreen', () => {
  test('hiện chỉ số, so sánh kỳ trước, việc cần xử lý, cơ cấu và xếp hạng', async () => {
    await render(<DashboardScreen />);
    const t = texts();
    expect(t).toEqual(expect.arrayContaining(['Doanh thu thực thu', '2.000.000đ', '100%', 'Lãi', '1.400.000đ', '5 điểm %', 'Cần xử lý (3)', 'V01 quá giờ', '1 món sắp hết hàng']));
    expect(t).toEqual(expect.arrayContaining(['1.500.000đ · 75%', 'Thuê mặt bằng', 'Đông nhất T7 20h–21h: 5 lượt', '12 phần · lãi gộp 120.000đ', 'Trần NV']));
    expect(t.some(x => x.includes('Giờ hát 800.000đ') && x.includes('Đồ ăn/uống 100.000đ'))).toBe(true);
    expect(t).not.toContain('NaNđ');
  });
  test('việc cần xử lý mở đúng nơi', async () => {
    await render(<DashboardScreen />);
    await press('M02 chưa thu tiền');
    expect(mockNavigate).toHaveBeenLastCalledWith('StayDetail', { id: 's2' });
    await press('1 món sắp hết hàng');
    expect(mockNavigate).toHaveBeenLastCalledWith('Admin', { tab: 'menu' });
  });
  test('đổi kỳ thì tải lại đúng khoảng ngày và không hiện số của kỳ cũ trong lúc chờ', async () => {
    await render(<DashboardScreen />);
    (api.get as jest.Mock).mockImplementation(() => new Promise(() => {}));
    await press('Hôm nay');
    const last = (api.get as jest.Mock).mock.calls.map(x => x[0] as string).filter(p => p.startsWith('/reports/overview')).pop()!;
    const [, from, to] = /from=(.*)&to=(.*)/.exec(last)!;
    expect(from).toBe(to);
    expect(texts()).not.toContain('2.000.000đ');
  });
  test('chạm vào biểu đồ cột thì hiện số của mốc đó, chạm lại thì về tổng', async () => {
    await render(<DashboardScreen />);
    expect(texts()).toContain('Tổng 2.000.000đ');
    const chart = () => root.root.findAll(n => n.props.accessibilityLabel === 'Biểu đồ doanh thu' && typeof n.props.onPress === 'function')[0];
    await act(async () => chart().props.onPress({ nativeEvent: { locationX: 60, locationY: 50 } }));
    expect(texts()).toContain('09/03: 800.000đ');
    await act(async () => chart().props.onPress({ nativeEvent: { locationX: 60, locationY: 50 } }));
    expect(texts()).toContain('Tổng 2.000.000đ');
    await act(async () => chart().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(texts()).toContain('10/03: 1.200.000đ');
  });
  test('lỗ hiển thị là "Lỗ" với số dương; kỳ trống không ra NaN', async () => {
    const zero = Object.fromEntries(Object.keys(kpis).map(k => [k, 0]));
    const base = (api.get as jest.Mock).getMockImplementation()!;
    (api.get as jest.Mock).mockImplementation(async (p: string) => (p.startsWith('/reports/overview')
      ? { ...overview, current: { ...zero, profit: -400000 }, previous: zero, series: [{ period: '2026-03-10', revenue: 0, profit: 0 }], methods: [], expenses: [], busy: [] } : base(p)));
    await render(<DashboardScreen />);
    expect(texts()).toEqual(expect.arrayContaining(['Lỗ', '400.000đ', 'Chưa có giao dịch trong kỳ này']));
    expect(texts().some(x => x.includes('NaN') || x.includes('Infinity'))).toBe(false);
  });
  test('so sánh kỳ trước: phần trăm, điểm phần trăm, kỳ trước bằng 0 hoặc lỗ', () => {
    expect(deltaText(150, 100)).toEqual({ text: '50%', dir: 1 });
    expect(deltaText(50, 100)).toEqual({ text: '50%', dir: -1 });
    expect(deltaText(5, 5)).toEqual({ text: 'Không đổi', dir: 0 });
    expect(deltaText(100, 0)).toEqual({ text: 'Kỳ trước 0', dir: 1 });
    expect(deltaText(100, -5000)).toEqual({ text: 'Kỳ trước −5.000đ', dir: 1 });
    expect(deltaText(0.25, 0.2, true)).toEqual({ text: '5 điểm %', dir: 1 });
  });
  test('lỗi tải báo hộp lỗi và thử lại được', async () => {
    (api.get as jest.Mock).mockRejectedValue(new Error('Mất mạng'));
    await render(<DashboardScreen />);
    expect(texts()).toContain('Mất mạng');
  });
  test('chạy được ở giao diện sáng', async () => {
    await render(<DashboardScreen />, 'light');
    expect(texts()).toContain('Doanh thu thực thu');
  });
});
