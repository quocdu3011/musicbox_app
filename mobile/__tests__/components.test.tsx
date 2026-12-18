import React from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import ReactTestRenderer, { act, ReactTestInstance } from 'react-test-renderer';
import {
  Badge, BottomSheet, Button, Card, Chip, Empty, ErrorBox, Field, ListRow, ProgressBar, Screen, Skeleton, SkeletonCards, Stepper,
  ToastProvider, TOAST_MS, useAction, useToast, BADGE_ALPHA,
} from '../src/ui';
import { dark, light, ThemeProvider, TOUCH, withAlpha } from '../src/theme';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.setTimeout(30000);

let root: ReactTestRenderer.ReactTestRenderer;
const render = async (ui: React.ReactElement, scheme: 'dark' | 'light' = 'dark') => {
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider systemScheme={scheme}>{ui}</ThemeProvider>);
  });
  return root;
};
const flat = (s: unknown): Record<string, any> => {
  const out: Record<string, any> = {};
  const walk = (x: any) => (Array.isArray(x) ? x.forEach(walk) : x && typeof x === 'object' ? Object.assign(out, x) : null);
  walk(s);
  return out;
};
/** Style của một Pressable (có thể là hàm theo trạng thái nhấn). */
const styleOf = (n: ReactTestInstance, pressed = false) => flat(typeof n.props.style === 'function' ? n.props.style({ pressed }) : n.props.style);
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
/** Chỉ các View thật (host): tránh đếm trùng với thành phần bọc bên ngoài. */
const alerts = () => root.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityRole === 'alert');
/** Thành phần có `style` dạng hàm theo trạng thái nhấn (chính là Pressable). */
const pressable = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.style === 'function')[0];
const byLabel = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && typeof n.type !== 'string');

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Button', () => {
  test('vai trò, nhãn, trạng thái và vùng chạm ≥ 48dp', async () => {
    const onPress = jest.fn();
    await render(<Button title="Lưu" onPress={onPress} />);
    const b = byLabel('Lưu')[0];
    expect(b.props.accessibilityRole).toBe('button');
    expect(b.props.accessibilityState).toEqual({ disabled: false, busy: false });
    expect(styleOf(b).minHeight).toBeGreaterThanOrEqual(TOUCH);
    act(() => b.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  test('đang tải: vô hiệu và báo busy cho trình đọc màn hình', async () => {
    await render(<Button title="Gửi" loading onPress={jest.fn()} />);
    const b = byLabel('Gửi')[0];
    expect(b.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(b.props.disabled).toBe(true);
  });
  test('nút nhỏ vẫn đủ vùng chạm nhờ hitSlop (40 + 4 + 4)', async () => {
    await render(<Button title="Nhỏ" size="sm" onPress={jest.fn()} />);
    const b = byLabel('Nhỏ')[0];
    expect(styleOf(b).minHeight + b.props.hitSlop.top + b.props.hitSlop.bottom).toBeGreaterThanOrEqual(TOUCH);
  });
  test('màu theo chủ đề: nền primary + chữ onPrimary; nút danger dùng dangerFill', async () => {
    await render(<Button title="Xóa" variant="danger" onPress={jest.fn()} />, 'light');
    expect(styleOf(byLabel('Xóa')[0]).backgroundColor).toBe(light.dangerFill);
    await act(async () => root.unmount());
    await render(<Button title="OK" onPress={jest.fn()} />, 'dark');
    expect(styleOf(byLabel('OK')[0]).backgroundColor).toBe(dark.primary);
  });
});

describe('Field', () => {
  test('nhãn truy cập mặc định theo label; viền đổi khi focus và về lại khi blur', async () => {
    await render(<Field label="Email" value="" onChangeText={() => {}} />);
    const input = root.root.findByType(TextInput);
    expect(input.props.accessibilityLabel).toBe('Email');
    expect(flat(input.props.style).borderColor).toBe(dark.border);
    await act(async () => input.props.onFocus({}));
    expect(flat(root.root.findByType(TextInput).props.style).borderColor).toBe(dark.primaryText);
    await act(async () => root.root.findByType(TextInput).props.onBlur({}));
    expect(flat(root.root.findByType(TextInput).props.style).borderColor).toBe(dark.border);
  });
  test('lỗi: viền đỏ, thông báo hiện, ưu tiên hơn gợi ý; ô nhập đủ cao', async () => {
    await render(<Field label="Mật khẩu" value="" onChangeText={() => {}} error="Quá ngắn" helper="Ít nhất 8 ký tự" />);
    expect(flat(root.root.findByType(TextInput).props.style).borderColor).toBe(dark.danger);
    expect(flat(root.root.findByType(TextInput).props.style).minHeight).toBeGreaterThanOrEqual(TOUCH);
    expect(texts()).toContain('Quá ngắn');
    expect(texts()).not.toContain('Ít nhất 8 ký tự');
  });
  test('có gợi ý khi không lỗi; gọi tiếp onFocus/onBlur của người dùng', async () => {
    const onFocus = jest.fn();
    await render(<Field label="Tên" value="" onChangeText={() => {}} helper="Họ và tên" onFocus={onFocus} />);
    expect(texts()).toContain('Họ và tên');
    await act(async () => root.root.findByType(TextInput).props.onFocus({}));
    expect(onFocus).toHaveBeenCalled();
  });
});

test('Chip: báo selected cho trình đọc màn hình và đổi màu khi chọn', async () => {
  await render(<><Chip label="Tất cả" active onPress={() => {}} /><Chip label="Đã hủy" onPress={() => {}} /></>);
  expect(byLabel('Tất cả')[0].props.accessibilityState).toEqual({ selected: true });
  expect(byLabel('Đã hủy')[0].props.accessibilityState).toEqual({ selected: false });
  expect(styleOf(byLabel('Tất cả')[0]).backgroundColor).toBe(dark.primary);
  expect(styleOf(byLabel('Đã hủy')[0]).backgroundColor).toBe(dark.raised);
});

describe('Stepper', () => {
  test('nút ± đủ 48dp, có nhãn, chặn ở biên', async () => {
    const onChange = jest.fn();
    await render(<Stepper label="Số người" value={1} min={1} max={5} onChange={onChange} />);
    const minus = byLabel('Giảm Số người')[0];
    const plus = byLabel('Tăng Số người')[0];
    expect(minus.props.accessibilityState.disabled).toBe(true); // đang ở min
    expect(styleOf(plus).width).toBeGreaterThanOrEqual(TOUCH);
    expect(styleOf(plus).height).toBeGreaterThanOrEqual(TOUCH);
    act(() => plus.props.onPress());
    expect(onChange).toHaveBeenCalledWith(2);
  });
  test('trình đọc màn hình tăng/giảm bằng hành động adjustable, không vượt min/max', async () => {
    const onChange = jest.fn();
    await render(<Stepper label="Giờ" value={5} min={1} max={5} step={1} onChange={onChange} format={n => `${n} giờ`} />);
    const group = root.root.findAll(n => n.props.accessibilityRole === 'adjustable')[0];
    expect(group.props.accessibilityValue).toEqual({ text: '5 giờ' });
    group.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith(5);
    group.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(4);
  });
});

test('Badge: nhãn đọc được, nền nhạt theo chủ đề, màu theo trạng thái', async () => {
  await render(<Badge text="Đang hát" status="occupied" />, 'light');
  const view = root.root.findAll(n => n.props.accessibilityLabel === 'Đang hát')[0];
  expect(styleOf(view).backgroundColor).toBe(withAlpha(light.accent, BADGE_ALPHA.light));
  expect(flat(root.root.findAllByType(Text)[0].props.style).color).toBe(light.accent);
});

describe('Toast', () => {
  function Trigger({ kind, msg }: { kind: 'success' | 'error' | 'info'; msg: string }) {
    const t = useToast();
    return <Pressable accessibilityLabel={`go-${msg}`} onPress={() => t[kind](msg)} />;
  }
  const press = (msg: string) => act(async () => byLabel(`go-${msg}`)[0].props.onPress());

  test('hiện rồi tự ẩn đúng thời gian; lỗi lâu hơn và báo assertive', async () => {
    jest.useFakeTimers();
    await render(<ToastProvider><Trigger kind="success" msg="Đã lưu" /><Trigger kind="error" msg="Lỗi mạng" /></ToastProvider>);
    await press('Đã lưu');
    expect(texts()).toContain('Đã lưu');
    await act(async () => jest.advanceTimersByTime(TOAST_MS.success + 400));
    expect(texts()).not.toContain('Đã lưu');
    await press('Lỗi mạng');
    const alert = alerts()[0];
    expect(alert.props.accessibilityLiveRegion).toBe('assertive');
    await act(async () => jest.advanceTimersByTime(TOAST_MS.success + 400));
    expect(texts()).toContain('Lỗi mạng'); // lỗi vẫn còn sau thời gian của toast thường
    await act(async () => jest.advanceTimersByTime(TOAST_MS.error));
    expect(texts()).not.toContain('Lỗi mạng');
  });
  test('toast mới thay toast cũ (không chồng nhau)', async () => {
    jest.useFakeTimers();
    await render(<ToastProvider><Trigger kind="info" msg="A" /><Trigger kind="success" msg="B" /></ToastProvider>);
    await press('A');
    await press('B');
    expect(alerts()).toHaveLength(1);
    expect(texts()).toContain('B');
    expect(texts()).not.toContain('A');
  });
  test('useAction: thành công và lỗi đều báo bằng toast, trả true/false, busy trở lại false', async () => {
    jest.useFakeTimers();
    let result: boolean | undefined;
    let busyNow = true;
    function Host() {
      const { busy, run } = useAction();
      busyNow = busy;
      return (
        <>
          <Pressable accessibilityLabel="ok" onPress={async () => { result = await run(async () => {}, 'Xong rồi'); }} />
          <Pressable accessibilityLabel="bad" onPress={async () => { result = await run(async () => { throw new Error('Hỏng'); }); }} />
        </>
      );
    }
    await render(<ToastProvider><Host /></ToastProvider>);
    await act(async () => byLabel('ok')[0].props.onPress());
    expect(result).toBe(true);
    expect(texts()).toContain('Xong rồi');
    await act(async () => byLabel('bad')[0].props.onPress());
    expect(result).toBe(false);
    expect(texts()).toContain('Hỏng');
    expect(busyNow).toBe(false);
  });
  test('ngoài ToastProvider thì gọi toast không lỗi (no-op)', async () => {
    await render(<Trigger kind="success" msg="x" />);
    await act(async () => byLabel('go-x')[0].props.onPress());
  });
});

describe('BottomSheet', () => {
  test('hiện nội dung và tiêu đề khi mở; chạm nền tối hoặc Back để đóng', async () => {
    const onClose = jest.fn();
    await render(<BottomSheet visible title="Thao tác phòng" onClose={onClose}><Text>Nội dung</Text></BottomSheet>);
    expect(texts()).toEqual(expect.arrayContaining(['Thao tác phòng', 'Nội dung']));
    act(() => byLabel('Đóng')[0].props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => root.root.findByType('Modal' as never).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(root.root.findAll(n => n.props.accessibilityViewIsModal).length).toBeGreaterThan(0);
  });
  test('đóng thì không render nội dung', async () => {
    await render(<BottomSheet visible={false} title="Ẩn" onClose={() => {}}><Text>Không thấy</Text></BottomSheet>);
    expect(texts()).not.toContain('Không thấy');
  });
});

describe('Skeleton', () => {
  test('bật "giảm chuyển động" thì đứng yên (không vòng lặp hoạt ảnh)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const loop = jest.spyOn(require('react-native').Animated, 'loop');
    await render(<Skeleton />);
    await act(async () => {});
    expect(loop).not.toHaveBeenCalled();
  });
  test('mặc định có hoạt ảnh nhịp thở', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const loop = jest.spyOn(require('react-native').Animated, 'loop');
    await render(<Skeleton />);
    expect(loop).toHaveBeenCalled();
  });
  test('SkeletonCards: thông báo "Đang tải" cho trình đọc màn hình, đúng số thẻ', async () => {
    await render(<SkeletonCards count={4} />);
    const group = root.root.findAll(n => n.props.accessibilityLabel === 'Đang tải')[0];
    expect(group.props.accessibilityRole).toBe('progressbar');
    expect(root.root.findAllByType(Skeleton)).toHaveLength(12); // 3 dòng mỗi thẻ
  });
});

test('ProgressBar: kẹp 0..1 và công bố giá trị cho trình đọc màn hình', async () => {
  await render(<><ProgressBar value={1.7} label="Cao" /><ProgressBar value={-3} label="Thấp" /><ProgressBar value={0.4} label="Vừa" /></>);
  expect(byLabel('Cao')[0].props.accessibilityValue.now).toBe(100);
  expect(byLabel('Thấp')[0].props.accessibilityValue.now).toBe(0);
  expect(byLabel('Vừa')[0].props.accessibilityValue).toEqual({ min: 0, max: 100, now: 40 });
});

test('ListRow: đọc cả tiêu đề lẫn mô tả, có hàng ≥ 48dp, bấm được', async () => {
  const onPress = jest.fn();
  await render(<ListRow icon="users" title="Nhân sự" subtitle="Tài khoản và vai trò" onPress={onPress} />);
  const row = byLabel('Nhân sự. Tài khoản và vai trò')[0];
  expect(styleOf(row).minHeight).toBeGreaterThanOrEqual(TOUCH);
  act(() => row.props.onPress());
  expect(onPress).toHaveBeenCalled();
});

test('Empty có nút hành động; ErrorBox báo alert và cho thử lại', async () => {
  const act1 = jest.fn();
  const retry = jest.fn();
  await render(<><Empty text="Chưa có đơn" action={{ label: 'Đặt phòng', onPress: act1 }} /><ErrorBox message="Mất mạng" onRetry={retry} /></>);
  act(() => byLabel('Đặt phòng')[0].props.onPress());
  act(() => byLabel('Thử lại')[0].props.onPress());
  expect(act1).toHaveBeenCalled();
  expect(retry).toHaveBeenCalled();
  expect(alerts()).toHaveLength(1);
});

test('Card bấm được là nút có hiệu ứng nhấn; Card tĩnh là View; sáng có đổ bóng, tối chỉ có viền', async () => {
  await render(<><Card onPress={() => {}} accessibilityLabel="Thẻ A"><Text>a</Text></Card><Card><Text>b</Text></Card></>, 'light');
  expect(styleOf(pressable('Thẻ A')).elevation).toBe(1);
  expect(styleOf(pressable('Thẻ A'), true).opacity).toBeLessThan(1);
  await act(async () => root.unmount());
  await render(<Card onPress={() => {}} accessibilityLabel="Thẻ B"><Text>a</Text></Card>, 'dark');
  expect(styleOf(pressable('Thẻ B')).elevation).toBeUndefined();
  expect(styleOf(pressable('Thẻ B')).borderColor).toBe(dark.border);
});

test('Screen: có KeyboardAvoidingView để bàn phím không che ô nhập, nền theo chủ đề', async () => {
  await render(<Screen><Text>nội dung</Text></Screen>);
  const kav = root.root.findByType(KeyboardAvoidingView);
  expect(kav.props.behavior).toBe('padding');
  expect(flat(kav.props.style).backgroundColor).toBe(dark.bg);
  expect(root.root.findAllByType(View).length).toBeGreaterThan(0);
});
