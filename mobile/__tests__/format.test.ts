import { compactMoney, fmtDateTime, fmtRange, isoDateVn, money, periodRange, vnToIso } from '../src/format';
import { niceTicks } from '../src/charts';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaInsetsContext: require('react').createContext(null) }));

test('money format dùng dấu chấm ngăn cách nghìn', () => {
  expect(money(0)).toBe('0đ');
  expect(money(1234567)).toBe('1.234.567đ');
  expect(money(null)).toBe('—');
});

test('thời gian hiển thị theo giờ Việt Nam (UTC+7)', () => {
  // 19:30 giờ VN = 12:30 UTC
  expect(fmtDateTime('2030-01-02T12:30:00.000Z')).toBe('19:30 02/01');
  expect(fmtRange('2030-01-02T12:00:00.000Z', '2030-01-02T14:00:00.000Z')).toBe('02/01/2030  19:00 – 21:00');
});

test('vnToIso chuyển giờ VN sang UTC', () => {
  expect(vnToIso(2030, 1, 2, 19, 30)).toBe('2030-01-02T12:30:00.000Z');
});

test('isoDateVn trả về định dạng YYYY-MM-DD', () => {
  expect(isoDateVn(0)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

import { billBreakdown } from '../src/format';

describe('billBreakdown', () => {
  test('tách tiền giờ và tiền món từ tổng gộp', () => {
    expect(billBreakdown(250000, 70000)).toEqual({ room: 180000, items: 70000, discount: 0, total: 250000 });
  });
  test('không có món hoặc thiếu dữ liệu thì tiền món bằng 0, tiền giờ không âm', () => {
    expect(billBreakdown(180000, undefined)).toEqual({ room: 180000, items: 0, discount: 0, total: 180000 });
    expect(billBreakdown(null, null)).toEqual({ room: 0, items: 0, discount: 0, total: 0 });
    expect(billBreakdown(50000, 90000).room).toBe(0);
  });
});

import { isValidHolidayDate } from '../src/format';

describe('isValidHolidayDate', () => {
  test.each(['09-02', '02-29', '2027-02-06', '12-31'])('%s hợp lệ', d => expect(isValidHolidayDate(d)).toBe(true));
  test.each(['02-30', '13-01', '2027-02-29', '2026-9-2', '', 'abc', '09/02', '00-10'])('%s không hợp lệ', d => expect(isValidHolidayDate(d)).toBe(false));
});

import { EXPENSE_LABEL, isValidDate } from '../src/format';

describe('isValidDate / EXPENSE_LABEL', () => {
  test('chỉ nhận ngày đầy đủ có thật', () => {
    expect(isValidDate('2026-03-10')).toBe(true);
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('03-10')).toBe(false);
    expect(isValidDate('2026-3-10')).toBe(false);
  });
  test('đủ nhãn cho các nhóm chi phí của server', () => {
    expect(Object.keys(EXPENSE_LABEL).sort()).toEqual(['maintenance', 'other', 'rent', 'salary', 'supplies', 'utilities']);
  });
});

describe('billBreakdown với giảm giá', () => {
  test('tiền giờ = tổng + giảm − món', () => {
    expect(billBreakdown(225000, 70000, 25000)).toEqual({ room: 180000, items: 70000, discount: 25000, total: 225000 });
  });
  test('không giảm giá thì như cũ; giảm vượt tiền giờ thì tiền giờ về 0, không âm', () => {
    expect(billBreakdown(250000, 70000)).toEqual({ room: 180000, items: 70000, discount: 0, total: 250000 });
    expect(billBreakdown(0, 90000, 90000).room).toBe(0);
  });
});

import { pointsToVnd } from '../src/format';

test('pointsToVnd: 1 điểm = 100đ mặc định, theo quy tắc server nếu khác', () => {
  expect(pointsToVnd(25)).toBe(2500);
  expect(pointsToVnd(25, 200)).toBe(5000);
  expect(pointsToVnd(0)).toBe(0);
});

import { fmtRemaining, stayProgress } from '../src/format';

describe('stayProgress / fmtRemaining', () => {
  const start = '2026-03-10T10:00:00.000Z';
  const end = '2026-03-10T12:00:00.000Z';
  const at = (iso: string) => Date.parse(iso);
  test('giữa phiên: tỉ lệ và số phút còn lại', () => {
    const p = stayProgress(start, end, at('2026-03-10T10:30:00.000Z'));
    expect(p).toEqual({ valid: true, ratio: 0.25, minutesLeft: 90, overdue: false });
  });
  test('chưa tới/đúng giờ kết thúc/quá giờ', () => {
    expect(stayProgress(start, end, at('2026-03-10T09:00:00.000Z')).ratio).toBe(0);
    expect(stayProgress(start, end, at(end))).toMatchObject({ ratio: 1, minutesLeft: 0, overdue: false });
    const late = stayProgress(start, end, at('2026-03-10T12:10:00.000Z'));
    expect(late).toMatchObject({ ratio: 1, minutesLeft: -10, overdue: true });
  });
  test('làm tròn lên số phút còn lại (còn 30 giây vẫn là "1 phút")', () => {
    expect(stayProgress(start, end, at(end) - 30000).minutesLeft).toBe(1);
  });
  test('dữ liệu thiếu hoặc sai thì không hiện số vô nghĩa', () => {
    expect(stayProgress(null, end, 0).valid).toBe(false);
    expect(stayProgress(start, undefined, 0).valid).toBe(false);
    expect(stayProgress(end, start, 0).valid).toBe(false);
    expect(stayProgress('abc', end, 0)).toEqual({ valid: false, ratio: 0, minutesLeft: 0, overdue: false });
  });
  test('fmtRemaining', () => {
    expect(fmtRemaining(25)).toBe('Còn 25 phút');
    expect(fmtRemaining(0)).toBe('Còn 0 phút');
    expect(fmtRemaining(60)).toBe('Còn 1 giờ');
    expect(fmtRemaining(65)).toBe('Còn 1 giờ 05');
    expect(fmtRemaining(-10)).toBe('Quá 10 phút');
    expect(fmtRemaining(-125)).toBe('Quá 2 giờ 05');
  });
});

test('compactMoney: đơn vị, làm tròn lên đơn vị kế, số âm', () => {
  expect([0, 500, 850000, 999950, 1250000, 25000000, 1200000000, -400000].map(compactMoney)).toEqual(['0', '500', '850k', '1 tr', '1,3 tr', '25 tr', '1,2 tỷ', '−400k']);
});

test('periodRange: gồm cả hai đầu, kết thúc hôm nay theo giờ VN', () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-03-09T18:00:00Z')); // 01:00 ngày 10/03 giờ VN
  expect(periodRange('today')).toEqual({ from: '2026-03-10', to: '2026-03-10' });
  expect(periodRange('7d')).toEqual({ from: '2026-03-04', to: '2026-03-10' });
  expect(periodRange('30d')).toEqual({ from: '2026-02-09', to: '2026-03-10' });
  expect(periodRange('month')).toEqual({ from: '2026-03-01', to: '2026-03-10' });
  jest.useRealTimers();
});

test('niceTicks: tròn số, phủ hết dữ liệu, luôn có 0', () => {
  expect(niceTicks([0, 0])).toEqual([0]);
  for (const v of [[3, 1234567], [-200000, 1600000], [-5, -1], [7]]) {
    const t = niceTicks(v);
    expect(t).toContain(0);
    expect(t[0]).toBeLessThanOrEqual(Math.min(...v));
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(Math.max(0, ...v));
    expect(t.length).toBeLessThanOrEqual(6);
  }
});
