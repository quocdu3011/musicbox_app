import React from 'react';
import { AppState, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { RoomBoardScreen } from '../src/screens/StaffScreens';
import * as api from '../src/api';
import { ThemeProvider, dark } from '../src/theme';
import { ToastProvider } from '../src/ui';

const mockNav = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
  useNavigation: () => mockNav,
}));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
let mockRole = 'staff';
jest.mock('../src/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: mockRole } }) }));
jest.setTimeout(30000);

const NOW = Date.parse('2026-03-10T11:35:00.000Z');
const room = (over: Record<string, unknown>) => ({ id: 'r?', code: 'X', status: 'available', room_type: 'Mini', capacity: 4, ...over });
const ROOMS = [
  room({ id: 'a1', code: 'M01', status: 'available' }),
  room({ id: 'o1', code: 'V01', status: 'occupied', room_type: 'VIP', capacity: 15, stay_id: 's1', customer_name: 'Lê An', checkin_at: '2026-03-10T10:00:00.000Z', end_at: '2026-03-10T12:00:00.000Z' }),
  room({ id: 'o2', code: 'S02', status: 'occupied', room_type: 'Standard', capacity: 8, stay_id: 's2', guest_name: 'Khách lẻ', checkin_at: '2026-03-10T09:00:00.000Z', end_at: '2026-03-10T11:25:00.000Z' }),
  room({ id: 'c1', code: 'M02', status: 'cleaning' }),
  room({ id: 'm1', code: 'M03', status: 'maintenance' }),
];

let root: ReactTestRenderer.ReactTestRenderer;
const render = async () => {
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider systemScheme="dark"><ToastProvider><RoomBoardScreen /></ToastProvider></ThemeProvider>);
  });
};
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const press = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const tapLabelStartingWith = (prefix: string) => root.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(prefix) && typeof n.props.onPress === 'function')[0];

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  mockRole = 'staff';
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(api, 'get').mockResolvedValue({ rooms: ROOMS } as never);
  jest.spyOn(api, 'patch').mockResolvedValue({} as never);
  jest.spyOn(api, 'post').mockResolvedValue({ stay: { id: 'moi' } } as never);
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('hiện từng phòng với đếm theo trạng thái trên bộ lọc', async () => {
  await render();
  expect(api.get).toHaveBeenCalledWith('/rooms/board');
  const t = texts();
  expect(t).toEqual(expect.arrayContaining(['M01', 'V01', 'S02', 'M02', 'M03']));
  expect(root.root.findAll(n => n.props.accessibilityLabel === 'Tất cả 5')).not.toHaveLength(0);
  expect(root.root.findAll(n => n.props.accessibilityLabel === 'Đang hát 2')).not.toHaveLength(0);
  expect(root.root.findAll(n => n.props.accessibilityLabel === 'Trống 1')).not.toHaveLength(0);
});

test('phòng đang hát: tên khách và thời gian còn lại tính theo giờ hiện tại; quá giờ báo màu đỏ', async () => {
  await render();
  expect(texts()).toEqual(expect.arrayContaining(['Lê An', 'Khách lẻ']));
  const line = (txt: string) => root.root.findAllByType(Text).find(x => [x.props.children].flat().join('').includes(txt))!;
  const vip = line('Còn 25 phút');
  expect(vip).toBeTruthy();
  const flat = (s: unknown) => [s].flat(3).reduce<Record<string, any>>((a, x: any) => ({ ...a, ...(x || {}) }), {});
  expect(flat(vip.props.style).color).toBe(dark.muted); // còn nhiều thời gian
  const late = line('Quá 10 phút');
  expect(flat(late.props.style).color).toBe(dark.danger); // quá giờ
});

test('nhãn truy cập của thẻ đọc đủ: phòng, loại, sức chứa, trạng thái, thời gian còn lại', async () => {
  await render();
  const tile = tapLabelStartingWith('Phòng V01');
  expect(tile.props.accessibilityLabel).toBe('Phòng V01, VIP, 15 người, Đang hát, Còn 25 phút');
});

test('đồng hồ chạy: sau 30 giây (kèm 5 phút trôi qua) số phút còn lại cập nhật', async () => {
  await render();
  await act(async () => {
    jest.setSystemTime(NOW + 20 * 60000);
    jest.advanceTimersByTime(30000);
  });
  expect(texts().some(x => x.includes('Còn 5 phút'))).toBe(true);
});

test('bộ lọc theo trạng thái chỉ hiện đúng phòng', async () => {
  await render();
  await act(async () => press('Cần dọn 1').props.onPress());
  const t = texts();
  expect(t).toContain('M02');
  expect(t).not.toContain('M01');
  expect(t).not.toContain('V01');
  await act(async () => press('Bảo trì 1').props.onPress());
  expect(texts()).toContain('M03');
});

test('chạm phòng trống: bảng thao tác có mở phòng vãng lai; nhân viên không thấy "bảo trì"', async () => {
  await render();
  await act(async () => tapLabelStartingWith('Phòng M01').props.onPress());
  expect(texts()).toEqual(expect.arrayContaining(['Phòng M01 · Mini', 'Mở phòng cho khách vãng lai']));
  expect(texts()).not.toContain('Chuyển sang bảo trì');
  await act(async () => tapLabelStartingWith('Mở phòng cho khách vãng lai').props.onPress());
  expect(mockNav.navigate).toHaveBeenCalledWith('WalkIn', { room: { id: 'a1', code: 'M01', capacity: 4 } });
});

test('quản lý thấy thêm "Chuyển sang bảo trì" và gọi đúng API rồi tải lại', async () => {
  mockRole = 'manager';
  await render();
  await act(async () => tapLabelStartingWith('Phòng M01').props.onPress());
  await act(async () => tapLabelStartingWith('Chuyển sang bảo trì').props.onPress());
  expect(api.patch).toHaveBeenCalledWith('/rooms/a1/status', { status: 'maintenance' });
  expect(api.get).toHaveBeenCalledTimes(2); // tải lại sơ đồ sau khi đổi
  expect(texts()).not.toContain('Chuyển sang bảo trì'); // bảng đã đóng
});

test('phòng cần dọn: một chạm "Đã dọn xong" đưa về trống', async () => {
  await render();
  await act(async () => tapLabelStartingWith('Phòng M02').props.onPress());
  await act(async () => tapLabelStartingWith('Đã dọn xong').props.onPress());
  expect(api.patch).toHaveBeenCalledWith('/rooms/c1/status', { status: 'available' });
});

test('phòng đang hát: mở màn chi tiết phiên hát', async () => {
  await render();
  await act(async () => tapLabelStartingWith('Phòng V01').props.onPress());
  await act(async () => tapLabelStartingWith('Xem phiên hát').props.onPress());
  expect(mockNav.navigate).toHaveBeenCalledWith('StayDetail', { id: 's1' });
});

test('lỗi tải: hiện hộp lỗi và thử lại được; chưa có phòng: trạng thái rỗng', async () => {
  (api.get as jest.Mock).mockRejectedValueOnce(new Error('Mất mạng'));
  await render();
  expect(texts()).toContain('Mất mạng');
  await act(async () => press('Thử lại').props.onPress());
  expect(texts()).toContain('M01');
  await act(async () => root.unmount());
  (api.get as jest.Mock).mockResolvedValue({ rooms: [] });
  await render();
  expect(texts()).toContain('Chưa có phòng nào');
});

test('lỗi khi đổi trạng thái báo bằng toast, không văng', async () => {
  (api.patch as jest.Mock).mockRejectedValueOnce(new api.ApiError(409, 'Phòng đang có khách'));
  await render();
  await act(async () => tapLabelStartingWith('Phòng M02').props.onPress());
  await act(async () => tapLabelStartingWith('Đã dọn xong').props.onPress());
  expect(texts()).toContain('Phòng đang có khách');
});

test('đồng hồ không chạy khi app ở nền (tiết kiệm pin), chạy lại khi quay về', async () => {
  await render();
  (AppState as { currentState: string }).currentState = 'background';
  await act(async () => {
    jest.setSystemTime(NOW + 20 * 60000);
    jest.advanceTimersByTime(60000);
  });
  expect(texts().some(x => x.includes('Còn 25 phút'))).toBe(true); // vẫn giá trị cũ
  (AppState as { currentState: string }).currentState = 'active';
  await act(async () => jest.advanceTimersByTime(30000));
  expect(texts().some(x => x.includes('Còn 4 phút'))).toBe(true);
});

test('đơn kế tiếp: hiện trên thẻ; trong 30 phút tới thì nhận phòng ngay từ sơ đồ, sớm hơn thì chỉ xem đơn', async () => {
  const at = (min: number) => new Date(NOW + min * 60000).toISOString();
  (api.get as jest.Mock).mockResolvedValue({ rooms: [
    { ...ROOMS[0], next_booking: { id: 'b1', start_at: at(20), customer_name: 'Chị Lan' } },
    room({ id: 'a2', code: 'M09', next_booking: { id: 'b2', start_at: at(120), customer_name: null } }),
  ] });
  await render();
  expect(texts()).toContain('Kế tiếp 18:55 · Chị Lan');
  await act(async () => tapLabelStartingWith('Phòng M09').props.onPress());
  expect(texts()).not.toContain('Nhận phòng cho đơn đã đặt');
  await act(async () => tapLabelStartingWith('Xem đơn kế tiếp').props.onPress());
  expect(mockNav.navigate).toHaveBeenLastCalledWith('BookingDetail', { id: 'b2' });
  await act(async () => tapLabelStartingWith('Phòng M01').props.onPress());
  await act(async () => tapLabelStartingWith('Nhận phòng cho đơn đã đặt').props.onPress());
  expect(api.post).toHaveBeenCalledWith('/stays/check-in/b1');
  expect(mockNav.navigate).toHaveBeenLastCalledWith('StayDetail', { id: 'moi' });
});

test('phiên chưa thu tiền và nhắc mở ca; quản lý không bị nhắc mở ca', async () => {
  (api.get as jest.Mock).mockResolvedValue({ rooms: ROOMS, shift_open: false, unpaid: [{ id: 's9', room_code: 'S03', amount_due: 555000, refund_due: 0, customer_name: 'Anh Nam' }] });
  await render();
  await act(async () => tapLabelStartingWith('S03 chưa thu 555.000đ').props.onPress());
  expect(mockNav.navigate).toHaveBeenLastCalledWith('StayDetail', { id: 's9' });
  await act(async () => tapLabelStartingWith('Bạn chưa mở ca').props.onPress());
  expect(mockNav.navigate).toHaveBeenLastCalledWith('Shift');
  await act(async () => root.unmount());
  mockRole = 'manager';
  await render();
  expect(tapLabelStartingWith('Bạn chưa mở ca')).toBeUndefined();
});

test('tự tải lại mỗi 30 giây khi app đang hiện, dừng khi ở nền', async () => {
  await render();
  await act(async () => jest.advanceTimersByTime(30000));
  expect(api.get).toHaveBeenCalledTimes(2);
  (AppState as { currentState: string }).currentState = 'background';
  await act(async () => jest.advanceTimersByTime(60000));
  expect(api.get).toHaveBeenCalledTimes(2);
});
