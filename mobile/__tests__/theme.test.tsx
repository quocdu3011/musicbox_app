import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { colors, dark, light, Mode, paletteFor, resolveScheme, statusColor, statusColorOf, ThemeProvider, useTheme } from '../src/theme';

jest.setTimeout(20000);

describe('resolveScheme', () => {
  test('chế độ cố định luôn thắng hệ thống', () => {
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('light', 'dark')).toBe('light');
  });
  test('"system" theo điện thoại; không rõ thì mặc định tối (hợp không khí quán)', () => {
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', null)).toBe('dark');
    expect(resolveScheme('system', undefined)).toBe('dark');
  });
});

test('paletteFor trả đúng bảng màu', () => {
  expect(paletteFor('dark')).toBe(dark);
  expect(paletteFor('light')).toBe(light);
});

let seen: ReturnType<typeof useTheme>;
function Probe() {
  seen = useTheme();
  return <Text>{seen.scheme}</Text>;
}
const mount = async (props: Partial<React.ComponentProps<typeof ThemeProvider>>) => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<ThemeProvider {...props}><Probe /></ThemeProvider>);
  });
  return r;
};

test('ThemeProvider: theo hệ thống sáng/tối', async () => {
  await mount({ systemScheme: 'light' });
  expect(seen.scheme).toBe('light');
  expect(seen.c).toBe(light);
  await mount({ systemScheme: 'dark' });
  expect(seen.scheme).toBe('dark');
  expect(seen.c).toBe(dark);
});

test('ThemeProvider: chế độ khởi tạo ghi đè hệ thống; setMode đổi giao diện và báo ra ngoài để lưu', async () => {
  const saved: Mode[] = [];
  await mount({ systemScheme: 'light', initialMode: 'dark', onModeChange: m => saved.push(m) });
  expect(seen.scheme).toBe('dark');
  expect(seen.mode).toBe('dark');
  await act(async () => seen.setMode('light'));
  expect(seen.scheme).toBe('light');
  await act(async () => seen.setMode('system'));
  expect(seen.mode).toBe('system');
  expect(saved).toEqual(['light', 'system']);
});

test('tương thích tạm thời: colors/statusColor luôn theo bảng màu đang hoạt động, kể cả khi đổi chế độ', async () => {
  await mount({ systemScheme: 'dark' });
  expect(colors.bg).toBe(dark.bg);
  expect(colors.card).toBe(dark.surface); // tên cũ ánh xạ sang tên mới
  expect(colors.primaryDark).toBe(dark.primaryText);
  expect(statusColor.occupied).toBe(dark.accent);
  expect(statusColor.unknown_status).toBe(dark.muted); // trạng thái lạ rơi về muted, không undefined
  await act(async () => seen.setMode('light'));
  expect(colors.bg).toBe(light.bg);
  expect(statusColor.available).toBe(light.success);
});

test('statusColorOf: mỗi trạng thái một vai trò màu, không rõ → muted', () => {
  expect(statusColorOf(dark, 'available')).toBe(dark.success);
  expect(statusColorOf(dark, 'cleaning')).toBe(dark.warning);
  expect(statusColorOf(light, 'confirmed')).toBe(light.info);
  expect(statusColorOf(light, undefined)).toBe(light.muted);
});

test('useTheme ngoài Provider vẫn dùng được (mặc định tối), không văng lỗi', async () => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<Probe />);
  });
  expect(seen.scheme).toBe('dark');
  expect(r.toJSON()).toBeTruthy();
});
