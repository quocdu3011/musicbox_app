import { z } from 'zod';

/** Ngày 'YYYY-MM-DD' có thật, theo giờ địa phương UTC+7. */
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}, 'Ngày không tồn tại');

/** [from 00:00, to+1 00:00) theo giờ VN, đổi sang UTC ISO. */
export function bounds({ from, to }) {
  return {
    from: new Date(`${from}T00:00:00+07:00`).toISOString(),
    to: new Date(Date.parse(`${to}T00:00:00+07:00`) + 86400000).toISOString(),
  };
}

export const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
