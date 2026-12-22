// Hệ token thiết kế của MusicBox. Mọi màu/khoảng cách/cỡ chữ trong app phải lấy từ đây.
// Màu thương hiệu: tím #6D28D9 và hồng #DB2777 (bản cũ) → tối ưu thành hai bảng màu tối/sáng đã kiểm tra WCAG
// (xem __tests__/tokens.test.ts: mọi chữ ≥ 4.5:1, nút/biểu tượng ≥ 3:1).

export type Palette = {
  bg: string; // nền màn hình
  surface: string; // thẻ, thanh điều hướng
  raised: string; // ô nhập, chip, phần nổi trên thẻ
  border: string;
  text: string;
  muted: string;
  primary: string; // nền nút chính
  onPrimary: string; // chữ trên nền primary
  primaryText: string; // chữ/biểu tượng màu thương hiệu trên bg/surface
  accent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  dangerFill: string; // nền nút nguy hiểm (chữ trắng)
  scrim: string; // lớp phủ cửa sổ nổi
};

export const dark: Palette = {
  bg: '#0D0A17',
  surface: '#161226',
  raised: '#1F1A38',
  border: '#2D2748',
  text: '#F5F3FF',
  muted: '#A9A3C8',
  primary: '#7C3AED',
  onPrimary: '#FFFFFF',
  primaryText: '#B79DFB',
  accent: '#F472B6',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  info: '#60A5FA',
  dangerFill: '#DC2626',
  scrim: 'rgba(0,0,0,0.6)',
};

export const light: Palette = {
  bg: '#F6F4FF',
  surface: '#FFFFFF',
  raised: '#FFFFFF',
  border: '#DDD8F2',
  text: '#1A1530',
  muted: '#5A5578',
  primary: '#6D28D9',
  onPrimary: '#FFFFFF',
  primaryText: '#5B21B6',
  accent: '#BE185D',
  success: '#05694C',
  warning: '#A04A08',
  danger: '#B91C1C',
  info: '#1D4ED8',
  dangerFill: '#B91C1C',
  scrim: 'rgba(20,10,40,0.45)',
};

/**
 * Màu phân loại trong biểu đồ cơ cấu, gán theo thứ tự cố định cho từng hạng mục (không theo thứ hạng).
 * Thứ tự này đã qua kiểm tra mù màu và tương phản trên `surface`; đổi màu hoặc đổi thứ tự thì phải kiểm lại.
 * Vài màu bản sáng dưới 3:1 nên chú giải luôn ghi tên và số tiền bên cạnh.
 */
export const SERIES = {
  dark: ['#338CED', '#E76624', '#00A888', '#D28E05', '#E24D8B', '#0AAC23'],
  light: ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17'],
} as const;

// Lưới 4: mọi khoảng cách là bội của 4.
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;
/** Vùng chạm tối thiểu (dp): đủ cho Android (48) và iOS (44). */
export const TOUCH = 48;

// Thang chữ 6 bậc (kiểu Material 3). Dòng cao ≥ 1.35 để dấu tiếng Việt không bị cắt.
export type Variant = 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption';
export const type: Record<Variant, { fontSize: number; lineHeight: number; fontWeight: '400' | '600' | '700' | '800' }> = {
  display: { fontSize: 32, lineHeight: 42, fontWeight: '800' },
  title: { fontSize: 22, lineHeight: 30, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 26, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
};

/** Màu trạng thái theo vai trò (phòng + đơn). Giá trị là khóa của Palette. */
export const STATUS_ROLE: Record<string, keyof Palette> = {
  available: 'success',
  occupied: 'accent',
  cleaning: 'warning',
  maintenance: 'muted',
  pending: 'warning',
  confirmed: 'info',
  checked_in: 'accent',
  completed: 'success',
  cancelled: 'muted',
};

/** '#RRGGBB' + alpha (0..1) → 'rgba(...)', dùng cho nền nhạt của huy hiệu. */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
