import React from 'react';
import { Alert, AppState, Text, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { StayDetailScreen } from '../src/screens/StayDetailScreen';
import * as api from '../src/api';
import { ThemeProvider } from '../src/theme';
import { ToastProvider } from '../src/ui';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.setTimeout(30000);

const NOW = Date.parse('2026-03-10T11:35:00.000Z');
const ACTIVE = {
  id: 's1', status: 'active', room_code: 'V01', room_type: 'VIP', price_per_hour: 300000, guests: 4, customer_name: 'Lê An', paid: 0,
  checkin_at: '2026-03-10T10:00:00.000Z', end_at: '2026-03-10T12:00:00.000Z', checkout_at: null,
  items: [{ id: 'i1', menu_item_id: 'm1', name: 'Bia Tiger', unit_price: 25000, qty: 2, voided: 0 }, { id: 'i2', menu_item_id: 'm1', name: 'Snack', unit_price: 20000, qty: 1, voided: 1 }],
  items_total: 50000,
};
const MENU = [
  { id: 'm1', name: 'Bia Tiger', price: 25000, stock: 10, active: true },
  { id: 'm2', name: 'Trái cây', price: 90000, stock: null, active: true },
  { id: 'm3', name: 'Nước suối', price: 10000, stock: 0, active: true },
  { id: 'm4', name: 'Món ngừng bán', price: 1, stock: null, active: false },
];
const BOARD = [
  { id: 'r1', code: 'V02', status: 'available', room_type: 'VIP', capacity: 15 },
  { id: 'r2', code: 'M01', status: 'available', room_type: 'Mini', capacity: 2 }, // quá nhỏ cho 4 người
  { id: 'r3', code: 'S01', status: 'occupied', room_type: 'Standard', capacity: 8 },
];

let stay: Record<string, unknown>;
let root: ReactTestRenderer.ReactTestRenderer;
const nav = { popToTop: jest.fn() } as any;
const render = async () => {
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider systemScheme="dark"><ToastProvider><StayDetailScreen navigation={nav} route={{ params: { id: 's1' } } as any} /></ToastProvider></ThemeProvider>);
  });
};
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const btn = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const press = (label: string) => act(async () => btn(label).props.onPress());
/** Bấm nút xác nhận (không phải "Không") của hộp thoại hệ thống. */
const confirmAlert = () => act(async () => {
  const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[];
  buttons.find(b => b.text !== 'Không')!.onPress!();
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  (AppState as { currentState: string }).currentState = 'active';
  jest.clearAllMocks();
  stay = { ...ACTIVE };
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(api, 'get').mockImplementation((async (p: string) => {
    if (p === '/stays/s1') return { stay };
    if (p === '/menu') return { items: MENU };
    if (p === '/rooms/board') return { rooms: BOARD };
    if (p.startsWith('/stays/s1/bill')) return { room: 300000, items: 50000, gross: 350000, discount: 35000, payable: 315000, promo_error: null, points_balance: 40, points_used: 0 };
    throw new Error('unexpected GET ' + p);
  }) as never);
  jest.spyOn(api, 'post').mockResolvedValue({} as never);
  jest.spyOn(api, 'del').mockResolvedValue({} as never);
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('phiên đang hát: phòng, còn bao nhiêu phút, món còn hiệu lực (bỏ món đã hủy), tiền món', async () => {
  await render();
  const t = texts();
  expect(t).toEqual(expect.arrayContaining(['V01', 'Đang hát', 'Còn 25 phút', '2 × Bia Tiger']));
  expect(t.some(x => x.includes('Snack'))).toBe(false); // dòng đã hủy không hiện
  expect(t.some(x => x.includes('50.000đ'))).toBe(true); // 2 × 25.000 (dòng đã hủy không cộng)
});

test('gọi món: chọn nhiều món rồi gửi một lượt; món ngừng bán không hiện, hết hàng không có nút, không vượt tồn kho', async () => {
  await render();
  await press('Thêm món');
  expect(texts()).toEqual(expect.arrayContaining(['Trái cây', 'Nước suối', 'Hết hàng']));
  expect(texts()).not.toContain('Món ngừng bán');
  expect(btn('Thêm Nước suối')).toBeUndefined();
  expect(btn('Chọn món để thêm').props.accessibilityState.disabled).toBe(true);
  for (let i = 0; i < 10; i++) await press('Thêm Bia Tiger');
  expect(btn('Thêm Bia Tiger')).toBeUndefined(); // tồn kho 10
  await press('Bớt Bia Tiger');
  await press('Thêm Trái cây');
  await press('Bớt Trái cây');
  await press('Thêm Trái cây');
  await press('Thêm 10 món · 315.000đ');
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenCalledWith('/stays/s1/items', { items: [{ menu_item_id: 'm1', qty: 9 }, { menu_item_id: 'm2', qty: 1 }] });
  expect(texts()).toContain('Đã thêm 10 món');
  expect((api.get as jest.Mock).mock.calls.filter(c => c[0] === '/stays/s1').length).toBeGreaterThanOrEqual(2);
  await press('Thêm món');
  expect(btn('Chọn món để thêm')).toBeDefined(); // mở lại thì giỏ trống
});

test('gọi món lỗi: báo ngay trong bảng và giữ nguyên món đã chọn', async () => {
  (api.post as jest.Mock).mockRejectedValueOnce(new api.ApiError(409, 'Bia Tiger chỉ còn 1'));
  await render();
  await press('Thêm món');
  await press('Thêm Bia Tiger');
  await press('Thêm 1 món · 25.000đ');
  expect(texts()).toContain('Bia Tiger chỉ còn 1');
  expect(btn('Thêm 1 món · 25.000đ')).toBeDefined();
});

test('hủy món: hỏi xác nhận rồi gọi DELETE', async () => {
  await render();
  await press('Hủy món Bia Tiger');
  expect(Alert.alert).toHaveBeenCalledWith('Hủy món?', '2 × Bia Tiger', expect.any(Array));
  expect(api.del).not.toHaveBeenCalled(); // chưa xác nhận thì chưa xóa
  await confirmAlert();
  expect(api.del).toHaveBeenCalledWith('/stays/s1/items/i1');
});

test('gia hạn 30 phút và 1 giờ', async () => {
  await render();
  await press('+30 phút');
  expect(api.post).toHaveBeenLastCalledWith('/stays/s1/extend', { minutes: 30 });
  await press('+1 giờ');
  expect(api.post).toHaveBeenLastCalledWith('/stays/s1/extend', { minutes: 60 });
  expect(texts()).toContain('Đã gia hạn 1 giờ');
});

test('đổi phòng: chỉ gợi ý phòng trống đủ chỗ; xác nhận rồi gọi API', async () => {
  await render();
  await press('Đổi phòng');
  const t = texts();
  expect(t).toContain('V02 · VIP');
  expect(t).not.toContain('M01 · Mini'); // sức chứa 2 < 4 khách
  expect(t).not.toContain('S01 · Standard'); // đang có khách
  const row = root.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('V02 · VIP') && typeof n.props.onPress === 'function')[0];
  await act(async () => row.props.onPress());
  await confirmAlert();
  expect(api.post).toHaveBeenCalledWith('/stays/s1/change-room', { room_id: 'r1' });
});

test('xem trước hóa đơn với mã; chip dùng điểm xuất hiện và đổi truy vấn; check-out gửi đúng mã và use_points', async () => {
  await render();
  await act(async () => root.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === 'Mã khuyến mãi (nếu có)')!.props.onChangeText('giam10'));
  await press('Xem hóa đơn tạm tính');
  expect(api.get).toHaveBeenCalledWith('/stays/s1/bill?promo_code=GIAM10');
  expect(texts()).toEqual(expect.arrayContaining(['Tạm tính phải trả']));
  // khách có 40 điểm: chip hiện; bật rồi xem lại → truy vấn có use_points
  await press('Dùng điểm (khách có 40 điểm ≈ 4.000đ)');
  expect(texts().includes('Tạm tính phải trả')).toBe(false); // bản xem trước cũ bị xóa vì đã đổi lựa chọn
  await press('Xem hóa đơn tạm tính');
  expect(api.get).toHaveBeenLastCalledWith('/stays/s1/bill?promo_code=GIAM10&use_points=true');
  await press('Check-out & tính tiền');
  await confirmAlert();
  expect(api.post).toHaveBeenLastCalledWith('/stays/s1/check-out', { promo_code: 'GIAM10', use_points: true });
});

test('mã khuyến mãi sai: lỗi từ bản xem trước hiện màu cảnh báo, không chặn check-out', async () => {
  (api.get as jest.Mock).mockImplementation(async (p: string) => {
    if (p === '/stays/s1') return { stay };
    if (p.startsWith('/stays/s1/bill')) return { room: 300000, items: 0, gross: 300000, discount: 0, payable: 300000, promo_error: 'Mã khuyến mãi đã hết lượt dùng', points_balance: null, points_used: 0 };
    return {};
  });
  await render();
  await act(async () => root.root.findAllByType(TextInput)[0].props.onChangeText('abc'));
  await press('Xem hóa đơn tạm tính');
  expect(texts()).toContain('Mã khuyến mãi đã hết lượt dùng');
  expect(root.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Dùng điểm'))).toHaveLength(0); // khách vãng lai: không có điểm
  expect(btn('Check-out & tính tiền').props.accessibilityState.disabled).toBe(false);
});

describe('sau check-out', () => {
  const done = { ...ACTIVE, status: 'completed', checkout_at: '2026-03-10T11:30:00.000Z', total_amount: 315000, discount: 35000, promo_code: 'GIAM10', points_used: 0, deposit_paid: 100000, amount_due: 215000, refund_due: 0, paid: 0, items_total: 50000 };
  test('hóa đơn tách từng khoản, hiện mã giảm giá; chưa thu thì có nút thu tiền', async () => {
    stay = done;
    await render();
    const t = texts();
    expect(t).toEqual(expect.arrayContaining(['Chờ thanh toán', 'Tiền giờ hát', 'Tổng cộng', 'Khách cần trả', 'Giảm giá (GIAM10)']));
    expect(btn('Check-out & tính tiền')).toBeUndefined();
    const given = (v: string) => act(async () => root.root.findAllByType(TextInput)[0].props.onChangeText(v));
    await given('500000');
    expect(texts()).toEqual(expect.arrayContaining(['Tiền thừa trả khách', '285.000đ']));
    await given('200000');
    expect(texts()).toEqual(expect.arrayContaining(['Còn thiếu', '15.000đ']));
    await press('Đã nhận tiền mặt');
    expect(api.post).toHaveBeenLastCalledWith('/stays/s1/pay', { method: 'cash' });
    await press('Đã nhận chuyển khoản');
    expect(api.post).toHaveBeenLastCalledWith('/stays/s1/pay', { method: 'transfer' });
  });
  test('đã thanh toán: chỉ còn nút về sơ đồ phòng; không sửa được món', async () => {
    stay = { ...done, paid: 1, amount_due: 0 };
    await render();
    expect(texts()).toContain('Đã thanh toán');
    expect(btn('Đã nhận tiền mặt')).toBeUndefined();
    expect(btn('Hủy món Bia Tiger')).toBeUndefined();
    expect(btn('Thêm món')).toBeUndefined();
    await press('Về sơ đồ phòng');
    expect(nav.popToTop).toHaveBeenCalled();
  });
  test('có hoàn lại cho khách thì hiện dòng hoàn', async () => {
    stay = { ...done, amount_due: 0, refund_due: 20000 };
    await render();
    expect(texts()).toContain('Hoàn lại cho khách');
    expect(btn('Đã nhận tiền mặt')).toBeUndefined(); // đang trả lại, không phải thu
    await press('Đã trả lại bằng tiền mặt');
    expect(api.post).toHaveBeenLastCalledWith('/stays/s1/pay', { method: 'cash' });
  });
});

test('lỗi tải: hộp lỗi + thử lại', async () => {
  (api.get as jest.Mock).mockRejectedValueOnce(new Error('Mất mạng'));
  await render();
  expect(texts()).toContain('Mất mạng');
  await press('Thử lại');
  expect(texts()).toContain('V01');
});
