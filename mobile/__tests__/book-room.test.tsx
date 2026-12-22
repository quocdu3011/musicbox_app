import React from 'react';
import { AppState, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { BookRoomScreen } from '../src/screens/BookRoomScreen';
import * as api from '../src/api';
import { ThemeProvider } from '../src/theme';
import { ToastProvider } from '../src/ui';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.setTimeout(30000);

// 09:00 giờ VN ngày 2026-03-10 (02:00 UTC). Lưới 08:00–24:00, ô 30 phút → các ô trước 09:00 đã qua.
const NOW = Date.parse('2026-03-10T02:00:00.000Z');
const vn = (h: number, m = 0) => new Date(Date.parse('2026-03-10T00:00:00+07:00') + (h * 60 + m) * 60000).toISOString();
const ROOMS = [
  { id: 'r1', code: 'M01', status: 'available', room_type: 'Mini', capacity: 4, busy: [{ start_at: vn(12), end_at: vn(13) }] },
  { id: 'r2', code: 'V01', status: 'available', room_type: 'VIP', capacity: 15, busy: [] },
  { id: 'r3', code: 'S01', status: 'maintenance', room_type: 'Standard', capacity: 8, busy: [] },
];

let root: ReactTestRenderer.ReactTestRenderer;
const nav = { replace: jest.fn() } as any;
const render = async (forGuest = false) => {
  await act(async () => {
    root = ReactTestRenderer.create(
      <ThemeProvider systemScheme="dark"><ToastProvider><BookRoomScreen navigation={nav} route={{ params: forGuest ? { forGuest: true } : undefined } as any} /></ToastProvider></ThemeProvider>,
    );
  });
};
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const cell = (room: string, hhmm: string) => root.root.findAll(n => n.props.accessibilityLabel?.startsWith?.(`Phòng ${room}, ${hhmm},`) && typeof n.props.onPress === 'function')[0];
const state = (room: string, hhmm: string) => cell(room, hhmm).props.accessibilityLabel.split(', ')[2];
const tap = (room: string, hhmm: string) => act(async () => cell(room, hhmm).props.onPress());
const btn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  (AppState as { currentState: string }).currentState = 'active';
  jest.clearAllMocks();
  jest.spyOn(api, 'get').mockImplementation((async (p: string) => {
    if (p.startsWith('/rooms/schedule')) return { rooms: ROOMS };
    if (p.startsWith('/rooms/availability')) return { rooms: [{ id: 'r2', price_estimate: 360000, deposit_estimate: 108000 }, { id: 'r1', price_estimate: 150000, deposit_estimate: 45000 }] };
    throw new Error('unexpected ' + p);
  }) as never);
  jest.spyOn(api, 'post').mockResolvedValue({ booking: { id: 'bk1' } } as never);
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('mỗi ô lưới có nhãn đọc được: phòng, giờ, trạng thái (trống / đã đặt / không đặt được)', async () => {
  await render();
  expect(state('V01', '10:00')).toBe('trống');
  expect(state('M01', '12:00')).toBe('đã đặt');
  expect(state('M01', '12:30')).toBe('đã đặt');
  expect(state('M01', '13:00')).toBe('trống'); // hết khoảng bận
  expect(state('V01', '08:00')).toBe('không đặt được'); // đã qua
  expect(state('S01', '15:00')).toBe('không đặt được'); // đang bảo trì
  expect(cell('V01', '10:00').props.accessibilityRole).toBe('button');
  expect(cell('M01', '12:00').props.accessibilityState.disabled).toBe(true);
});

test('đổi số người làm các phòng quá nhỏ không đặt được', async () => {
  await render();
  expect(state('M01', '10:00')).toBe('trống'); // 2 người, Mini chứa 4
  for (let i = 0; i < 4; i++) await act(async () => btn('Tăng Số người').props.onPress());
  expect(state('M01', '10:00')).toBe('không đặt được'); // 6 người > 4
  expect(state('V01', '10:00')).toBe('trống');
});

test('chạm một ô tự chọn tối thiểu 1 giờ (2 ô); hiện giờ, tổng giờ và giá do máy chủ tính', async () => {
  await render();
  expect(btn('Tiếp theo').props.accessibilityState.disabled).toBe(true);
  await tap('V01', '10:00');
  expect(state('V01', '10:00')).toBe('đang chọn');
  expect(state('V01', '10:30')).toBe('đang chọn');
  expect(state('V01', '11:00')).toBe('trống');
  expect(texts()).toEqual(expect.arrayContaining(['V01 · 10:00–11:00', 'Tổng giờ: 1h00', 'Tổng tiền: 360.000đ']));
  expect(api.get).toHaveBeenCalledWith(expect.stringMatching(/^\/rooms\/availability\?start=.*&end=.*&guests=2$/));
  expect(btn('Tiếp theo').props.accessibilityState.disabled).toBe(false);
});

test('chạm ô thứ hai mở rộng khoảng; không mở rộng xuyên qua ô đã đặt; chạm lại ô đầu thì bỏ chọn', async () => {
  await render();
  await tap('M01', '10:00');
  await tap('M01', '11:30');
  expect(texts()).toContain('M01 · 10:00–12:00');
  await tap('M01', '13:00'); // vượt qua khoảng đã đặt 12:00–13:00: bắt đầu chọn mới thay vì mở rộng
  expect(texts()).not.toContain('M01 · 10:00–13:30');
  await tap('M01', '13:00');
  expect(btn('Tiếp theo').props.accessibilityState.disabled).toBe(true); // chạm lại ô bắt đầu: bỏ chọn
});

test('ô đã đặt hoặc đã qua không chọn được', async () => {
  await render();
  await tap('M01', '12:00');
  await tap('V01', '08:00');
  expect(btn('Tiếp theo').props.accessibilityState.disabled).toBe(true);
});

test('chọn ngày khác tải lại lịch của ngày đó; nút ngày báo đang chọn', async () => {
  await render();
  const dayBtn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel?.includes?.(label) && typeof n.props.onPress === 'function')[0];
  expect(dayBtn('ngày 10 tháng 3').props.accessibilityState).toEqual({ selected: true });
  expect(dayBtn('ngày 11 tháng 3').props.accessibilityState).toEqual({ selected: false });
  await act(async () => dayBtn('ngày 11 tháng 3').props.onPress());
  expect((api.get as jest.Mock).mock.calls.filter(c => String(c[0]).startsWith('/rooms/schedule'))).toHaveLength(2);
  expect(dayBtn('ngày 11 tháng 3').props.accessibilityState).toEqual({ selected: true });
  expect(dayBtn('ngày 10 tháng 3').props.accessibilityState).toEqual({ selected: false });
  expect(dayBtn('ngày 10 tháng 3').props.accessibilityLabel.startsWith('Hôm nay')).toBe(true);
});

test('Tiếp theo mở bảng xác nhận (giá, cọc, chính sách hủy) chứ chưa đặt; Đặt phòng gửi đúng phòng, giờ UTC, số người', async () => {
  await render();
  await tap('V01', '10:00');
  await tap('V01', '11:00');
  await act(async () => btn('Tiếp theo').props.onPress());
  expect(api.post).not.toHaveBeenCalled();
  expect(texts()).toEqual(expect.arrayContaining(['V01 · VIP', 'T3 10/3, 10:00–11:30', 'Đặt cọc (30%)', '108.000đ']));
  await act(async () => btn('Đặt phòng').props.onPress());
  expect(api.post).toHaveBeenCalledWith('/bookings', {
    room_id: 'r2', start_at: vn(10), end_at: vn(11, 30), guests: 2,
  });
  expect(nav.replace).toHaveBeenCalledWith('BookingDetail', { id: 'bk1' });
});

test('đặt hộ khách: phải có tên khách mới đi tiếp, gửi kèm tên và số điện thoại', async () => {
  await render(true);
  await tap('V01', '10:00');
  await act(async () => btn('Tiếp theo').props.onPress());
  expect(btn('Đặt phòng').props.accessibilityState.disabled).toBe(true);
  const { TextInput } = require('react-native');
  const input = (l: string) => root.root.findAllByType(TextInput).find((i: any) => i.props.accessibilityLabel === l);
  await act(async () => input('Tên khách')!.props.onChangeText('Chị Hoa'));
  await act(async () => input('Số điện thoại (không bắt buộc)')!.props.onChangeText('0900000007'));
  await act(async () => input('Ghi chú cho quán (không bắt buộc)')!.props.onChangeText(' Sinh nhật '));
  await act(async () => btn('Đặt phòng').props.onPress());
  expect(api.post).toHaveBeenCalledWith('/bookings', expect.objectContaining({ guest_name: 'Chị Hoa', guest_phone: '0900000007', room_id: 'r2', note: 'Sinh nhật' }));
});

test('có người vừa đặt mất: lỗi hiện trong bảng, đóng bảng thì tải lại lịch', async () => {
  (api.post as jest.Mock).mockRejectedValue(new api.ApiError(409, 'Phòng đã có người đặt trong khung giờ này'));
  await render();
  const schedules = () => (api.get as jest.Mock).mock.calls.filter(c => String(c[0]).startsWith('/rooms/schedule')).length;
  await tap('V01', '10:00');
  await act(async () => btn('Tiếp theo').props.onPress());
  await act(async () => btn('Đặt phòng').props.onPress());
  expect(texts()).toContain('Phòng đã có người đặt trong khung giờ này');
  expect(schedules()).toBe(1);
  await act(async () => root.root.findAll(n => n.props.accessibilityLabel === 'Đóng' && typeof n.props.onPress === 'function').at(-1)!.props.onPress());
  expect(schedules()).toBe(2);
});

test('lỗi tải lịch báo bằng toast', async () => {
  (api.get as jest.Mock).mockRejectedValueOnce(new api.ApiError(500, 'Lỗi máy chủ'));
  await render();
  expect(texts()).toContain('Lỗi máy chủ');
});
