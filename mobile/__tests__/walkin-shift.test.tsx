import React from 'react';
import { Text, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { ShiftScreen, WalkInScreen } from '../src/screens/StaffScreens';
import * as api from '../src/api';
import { ThemeProvider } from '../src/theme';
import { ToastProvider } from '../src/ui';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
  useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.mock('../src/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'staff' } }) }));
jest.setTimeout(30000);

let root: ReactTestRenderer.ReactTestRenderer;
const render = async (el: React.ReactElement) => {
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider systemScheme="dark"><ToastProvider>{el}</ToastProvider></ThemeProvider>);
  });
};
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const btn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button')[0];
const input = (label: string) => root.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === label)!;
const type = (label: string, v: string) => act(async () => input(label).props.onChangeText(v));
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

describe('WalkInScreen', () => {
  const nav = { replace: jest.fn() } as any;
  const route = { params: { room: { id: 'r1', code: 'V01', capacity: 6 } } } as any;
  beforeEach(() => {
    nav.replace.mockClear();
    jest.spyOn(api, 'post').mockResolvedValue({ stay: { id: 'st9' } } as never);
  });
  test('hiện phòng và sức chứa; phải có tên khách mới bắt đầu được', async () => {
    await render(<WalkInScreen navigation={nav} route={route} />);
    expect(texts()).toEqual(expect.arrayContaining(['Phòng V01', 'Tối đa 6 người']));
    expect(btn('Bắt đầu tính giờ').props.accessibilityState.disabled).toBe(true);
    await type('Tên khách', '   ');
    expect(btn('Bắt đầu tính giờ').props.accessibilityState.disabled).toBe(true); // chỉ có khoảng trắng
    await type('Tên khách', 'Anh Nam');
    expect(btn('Bắt đầu tính giờ').props.accessibilityState.disabled).toBe(false);
  });
  test('gửi đúng dữ liệu rồi chuyển sang phiên hát; số điện thoại để trống thì không gửi', async () => {
    await render(<WalkInScreen navigation={nav} route={route} />);
    await type('Tên khách', ' Anh Nam ');
    await act(async () => btn('Bắt đầu tính giờ').props.onPress());
    expect(api.post).toHaveBeenCalledWith('/stays/walk-in', { room_id: 'r1', planned_minutes: 60, guest_name: 'Anh Nam', guests: 2 });
    expect(nav.replace).toHaveBeenCalledWith('StayDetail', { id: 'st9' });
  });
  test('có số điện thoại thì gửi kèm; số người không vượt sức chứa', async () => {
    await render(<WalkInScreen navigation={nav} route={route} />);
    await type('Tên khách', 'Chị Lan');
    await type('Số điện thoại (không bắt buộc)', ' 0900000001 ');
    for (let i = 0; i < 10; i++) await act(async () => btn('Tăng Số người').props.onPress());
    await act(async () => btn('Bắt đầu tính giờ').props.onPress());
    expect(api.post).toHaveBeenCalledWith('/stays/walk-in', expect.objectContaining({ guests: 6, guest_phone: '0900000001' }));
  });
  test('lỗi (phòng bận) báo toast, ở lại màn hình', async () => {
    (api.post as jest.Mock).mockRejectedValue(new api.ApiError(409, 'Phòng hiện occupied'));
    await render(<WalkInScreen navigation={nav} route={route} />);
    await type('Tên khách', 'A');
    await act(async () => btn('Bắt đầu tính giờ').props.onPress());
    expect(texts()).toContain('Phòng hiện occupied');
    expect(nav.replace).not.toHaveBeenCalled();
  });
});

describe('ShiftScreen', () => {
  const shifts = (list: unknown[]) => jest.spyOn(api, 'get').mockResolvedValue({ shifts: list } as never);
  const open = { id: 's1', status: 'open', start_at: '2026-03-10T03:00:00Z', end_at: '2026-03-10T11:00:00Z', opened_at: '2026-03-10T03:05:00Z', note: null };
  test('chưa mở ca: có nút mở ca và gọi API', async () => {
    shifts([]);
    jest.spyOn(api, 'post').mockResolvedValue({} as never);
    await render(<ShiftScreen />);
    expect(texts()).toEqual(expect.arrayContaining(['Chưa mở ca', 'Chưa có ca nào']));
    await act(async () => btn('Mở ca làm việc').props.onPress());
    expect(api.post).toHaveBeenCalledWith('/shifts/open');
  });
  test('đang trong ca: có ô kiểm đếm tiền; số không hợp lệ chặn nút Đóng ca', async () => {
    shifts([open]);
    await render(<ShiftScreen />);
    expect(texts()).toContain('Đang trong ca');
    expect(btn('Đóng ca').props.accessibilityState.disabled).toBe(false);
    await type('Tiền mặt kiểm đếm cuối ca (VNĐ)', '12.5');
    expect(texts()).toContain('Nhập số tiền hợp lệ');
    expect(btn('Đóng ca').props.accessibilityState.disabled).toBe(true);
    await type('Tiền mặt kiểm đếm cuối ca (VNĐ)', '150000');
    expect(btn('Đóng ca').props.accessibilityState.disabled).toBe(false);
  });
  test('lịch ca hiện trạng thái từng ca', async () => {
    shifts([open, { ...open, id: 's2', status: 'closed', note: 'Ca tối' }, { ...open, id: 's3', status: 'scheduled' }]);
    await render(<ShiftScreen />);
    expect(texts()).toEqual(expect.arrayContaining(['Đang mở', 'Đã đóng', 'Đã xếp', 'Ca tối']));
  });
});
