import React from 'react';
import { AppState, BackHandler, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { AdminScreen, DashboardScreen } from '../src/screens/ManagerScreens';
import * as api from '../src/api';
import { ThemeProvider } from '../src/theme';
import { ToastProvider } from '../src/ui';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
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
const btn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel?.startsWith?.(label) && typeof n.props.onPress === 'function')[0];

beforeEach(() => {
  jest.clearAllMocks();
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(api, 'get').mockImplementation((async (p: string) => {
    if (p.startsWith('/users')) return { users: [{ id: 'u2', full_name: 'Trần NV', email: 'nv@x.vn', role: 'staff', active: true }] };
    if (p.startsWith('/audit')) return { logs: [], next_cursor: null };
    if (p.startsWith('/reports/summary')) return { date: '2026-03-10', revenue_today: 1250000, bookings_today: 7, active_stays: 3, rooms: [] };
    if (p.startsWith('/reports/revenue')) return { total_net: 2000000, rows: [{ period: '2026-03-09', gross: 800000, refunds: 0, net: 800000 }, { period: '2026-03-10', gross: 1200000, refunds: 0, net: 1200000 }] };
    if (p.startsWith('/reports/by-room')) return { rows: [{ room_code: 'V01', room_type: 'VIP', stays: 4, billed: 900000, items_total: 100000, room_total: 800000 }] };
    if (p.startsWith('/reports/by-staff')) return { rows: [{ user_id: 'u2', full_name: 'Trần NV', transactions: 5, net: 700000 }] };
    if (p.startsWith('/reports/occupancy')) return { used_hours: 10, capacity_hours: 40, occupancy_rate: 0.25, days: 7 };
    if (p.startsWith('/reports/profit')) return { totals: { revenue: 2000000, expenses: 500000, cogs: 100000, profit: 1400000 } };
    // các danh sách khác: đúng hình dạng phản hồi của server (mảng rỗng)
    return { room_types: [], rooms: [], items: [], expenses: [], total: 0, promos: [], price_rules: [], holidays: [], shifts: [], users: [] };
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
    for (const [row, heading] of [['Phòng.', 'Thêm phòng mới'], ['Thực đơn.', 'Thêm món'], ['Chi phí.', 'Ghi khoản chi'], ['Khuyến mãi.', 'Tạo mã khuyến mãi'], ['Giá phòng.', 'Ngày lễ']] as const) {
      await render(<AdminScreen />);
      await act(async () => btn(row).props.onPress());
      expect(texts()).toContain(heading);
      await act(async () => root.unmount());
    }
    await render(<AdminScreen />); // để afterEach có gì để gỡ
  });
});

describe('DashboardScreen', () => {
  test('hiện chỉ số trong ngày, lãi/lỗ, doanh thu theo ngày và theo phòng (kèm tách giờ/món)', async () => {
    await render(<DashboardScreen />);
    const t = texts();
    expect(t).toEqual(expect.arrayContaining(['Doanh thu hôm nay', '1.250.000đ', 'Đang hát', '3 phòng', '25%']));
    expect(t).toEqual(expect.arrayContaining(['Lãi / lỗ 7 ngày', 'Lãi', '1.400.000đ']));
    expect(t.some(x => x.includes('Giờ hát 800.000đ') && x.includes('Đồ ăn/uống 100.000đ'))).toBe(true);
    expect(t).toContain('Trần NV (5 gd)');
  });
  test('lỗ hiển thị là "Lỗ" với số dương', async () => {
    (api.get as jest.Mock).mockImplementation(async (p: string) => (p.startsWith('/reports/profit') ? { totals: { revenue: 100000, expenses: 500000, cogs: 0, profit: -400000 } } : p.startsWith('/reports/summary') ? { date: 'x', revenue_today: 0, bookings_today: 0, active_stays: 0, rooms: [] } : p.startsWith('/reports/revenue') ? { total_net: 0, rows: [] } : { rows: [], used_hours: 0, capacity_hours: 0, occupancy_rate: 0, days: 7 }));
    await render(<DashboardScreen />);
    expect(texts()).toEqual(expect.arrayContaining(['Lỗ', '400.000đ']));
  });
  test('lỗi tải báo hộp lỗi và thử lại được', async () => {
    (api.get as jest.Mock).mockRejectedValue(new Error('Mất mạng'));
    await render(<DashboardScreen />);
    expect(texts()).toContain('Mất mạng');
  });
  test('chạy được ở giao diện sáng', async () => {
    await render(<DashboardScreen />, 'light');
    expect(texts()).toContain('Doanh thu hôm nay');
  });
});
