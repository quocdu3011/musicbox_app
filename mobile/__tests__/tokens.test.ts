import { dark, light, Palette, radius, space, STATUS_ROLE, TOUCH, type as typeScale, withAlpha } from '../src/theme/tokens';
import { BADGE_ALPHA } from '../src/components';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaInsetsContext: require('react').createContext(null) }));

const rgb = (hex: string) => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
};
const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** Màu thật hiển thị khi phủ `tone` với độ đậm `alpha` lên nền `under`. */
const blend = (tone: string, alpha: number, under: string) => {
  const t = rgb(tone);
  const u = rgb(under);
  return '#' + t.map((v, i) => Math.round(v * alpha + u[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
};

const SCHEMES: [string, Palette][] = [['tối', dark], ['sáng', light]];
const TEXT_TOKENS: (keyof Palette)[] = ['text', 'muted', 'primaryText', 'accent', 'success', 'warning', 'danger', 'info'];
const GROUNDS: (keyof Palette)[] = ['bg', 'surface', 'raised'];

describe.each(SCHEMES)('bảng màu %s đạt WCAG', (_name, p) => {
  test.each(TEXT_TOKENS)('chữ %s ≥ 4.5:1 trên bg/surface/raised', t => {
    for (const g of GROUNDS) {
      expect(contrast(p[t], p[g])).toBeGreaterThanOrEqual(4.5);
    }
  });
  test('chữ trên nút chính và nút nguy hiểm ≥ 4.5:1', () => {
    expect(contrast(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.onPrimary, p.dangerFill)).toBeGreaterThanOrEqual(4.5);
  });
  test('nút chính tách khỏi nền ≥ 3:1 (thành phần giao diện)', () => {
    expect(contrast(p.primary, p.bg)).toBeGreaterThanOrEqual(3);
  });
  test('mọi màu trạng thái dùng làm chữ huy hiệu ≥ 4.5:1 trên nền nhạt của chính nó', () => {
    const scheme = p === dark ? 'dark' : 'light';
    for (const [status, role] of Object.entries(STATUS_ROLE)) {
      const tone = p[role];
      for (const g of ['surface', 'bg'] as const) {
        const bg = blend(tone, BADGE_ALPHA[scheme], p[g]);
        expect(`${status}/${g}: ${contrast(tone, bg) >= 4.5}`).toBe(`${status}/${g}: true`);
      }
    }
  });
  test('viền thẻ nhìn thấy được trên nền (không trùng màu)', () => {
    expect(contrast(p.border, p.bg)).toBeGreaterThan(1.2);
    expect(contrast(p.border, p.surface)).toBeGreaterThan(1.2);
  });
});

test('mọi khóa của bảng màu tối và sáng giống nhau, đều là #RRGGBB (trừ scrim)', () => {
  expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  for (const p of [dark, light]) {
    for (const [k, v] of Object.entries(p)) {
      if (k !== 'scrim') {
        expect(v).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
  }
});

test('khoảng cách và bán kính theo lưới 4, vùng chạm tối thiểu 48dp', () => {
  for (const v of Object.values(space)) {
    expect(v % 4).toBe(0);
  }
  for (const v of Object.values(radius)) {
    expect(v % 4 === 0 || v === 999).toBe(true);
  }
  expect(TOUCH).toBeGreaterThanOrEqual(48);
});

test('thang chữ: 6 bậc, dòng cao ≥ 1.3× (dấu tiếng Việt), cỡ tối thiểu 12', () => {
  expect(Object.keys(typeScale)).toHaveLength(6);
  const sizes = Object.values(typeScale).map(t => t.fontSize);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  expect(new Set(sizes).size).toBe(sizes.length); // mỗi bậc một cỡ riêng
  for (const t of Object.values(typeScale)) {
    expect(t.lineHeight / t.fontSize).toBeGreaterThanOrEqual(1.3);
  }
});

test('withAlpha chuyển hex sang rgba', () => {
  expect(withAlpha('#FF8000', 0.5)).toBe('rgba(255,128,0,0.5)');
  expect(withAlpha('#000000', 1)).toBe('rgba(0,0,0,1)');
});

test('mọi trạng thái phòng/đơn đều có màu và tên hợp lệ trong bảng màu', () => {
  for (const role of Object.values(STATUS_ROLE)) {
    expect(Object.keys(dark)).toContain(role);
  }
  expect(Object.keys(STATUS_ROLE).sort()).toEqual(
    ['available', 'cancelled', 'checked_in', 'cleaning', 'completed', 'confirmed', 'maintenance', 'occupied', 'pending'],
  );
});
