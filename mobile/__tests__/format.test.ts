import { fmtDateTime, fmtRange, isoDateVn, money, vnToIso } from '../src/format';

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
