import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { dark, light, Palette, STATUS_ROLE } from './tokens';

export * from './tokens';

// Bảng màu đang hoạt động, ghi bởi ThemeProvider khi render (chỉ phục vụ `colors` tạm thời bên dưới).
let activePalette: Palette = dark;

export type Mode = 'system' | 'dark' | 'light';
export type Scheme = 'dark' | 'light';

type ThemeValue = { c: Palette; scheme: Scheme; mode: Mode; setMode: (m: Mode) => void };

/** Chế độ hiệu lực: 'system' theo điện thoại; nếu hệ thống không báo thì mặc định tối (hợp không khí quán). */
export function resolveScheme(mode: Mode, system: string | null | undefined): Scheme {
  if (mode === 'dark' || mode === 'light') {
    return mode;
  }
  return system === 'light' ? 'light' : 'dark';
}

export const paletteFor = (scheme: Scheme): Palette => (scheme === 'dark' ? dark : light);

const Ctx = createContext<ThemeValue>({ c: dark, scheme: 'dark', mode: 'system', setMode: () => {} });

export function ThemeProvider({
  children,
  initialMode = 'system',
  onModeChange,
  systemScheme,
}: {
  children: React.ReactNode;
  initialMode?: Mode;
  onModeChange?: (m: Mode) => void;
  /** Chỉ dùng trong test: ép giá trị hệ thống thay vì đọc từ useColorScheme. */
  systemScheme?: string | null;
}) {
  const hook = useColorScheme();
  const [mode, setModeState] = useState<Mode>(initialMode);
  const scheme = resolveScheme(mode, systemScheme === undefined ? hook : systemScheme);
  const value = useMemo<ThemeValue>(
    () => ({
      c: paletteFor(scheme),
      scheme,
      mode,
      setMode: (m: Mode) => {
        setModeState(m);
        onModeChange?.(m);
      },
    }),
    [scheme, mode, onModeChange],
  );
  activePalette = value.c; // cho `colors` tạm thời (xem bên dưới)
  // key theo scheme: đổi giao diện sáng/tối thì dựng lại cây, để các nơi còn dùng `colors` tĩnh cũng đổi màu theo.
  return (
    <Ctx.Provider value={value}>
      <React.Fragment key={scheme}>{children}</React.Fragment>
    </Ctx.Provider>
  );
}

export const useTheme = () => useContext(Ctx);

/** Màu của một trạng thái (phòng/đơn) theo bảng màu hiện tại. */
export const statusColorOf = (c: Palette, status: string | undefined): string => c[STATUS_ROLE[status ?? ''] ?? 'muted'];

// ---------------------------------------------------------------------------------------------------------------
// Tương thích tạm thời cho các màn hình chưa chuyển sang useTheme(): `colors.x` và `statusColor[x]` luôn trả màu
// của bảng màu đang hoạt động. Sẽ xóa ở giai đoạn cuối khi mọi màn hình đã dùng useTheme().
const LEGACY: Record<string, keyof Palette> = { card: 'surface', primaryDark: 'primaryText' };
export const colors: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_t, k: string) => activePalette[(LEGACY[k] ?? k) as keyof Palette],
});
export const statusColor: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_t, k: string) => statusColorOf(activePalette, k),
});
