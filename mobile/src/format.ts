// Giờ hiển thị cố định theo UTC+7 để khớp với server, bất kể múi giờ của thiết bị.
const VN = 7 * 3600000;
const p2 = (n: number) => String(n).padStart(2, '0');

export function money(n: number | null | undefined): string {
  if (n === null || n === undefined) {
    return '—';
  }
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
}

export function vnParts(iso: string) {
  const d = new Date(Date.parse(iso) + VN);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    dow: d.getUTCDay(),
  };
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const t = vnParts(iso);
  return `${p2(t.h)}:${p2(t.mi)}`;
}

export function fmtDate(iso: string): string {
  const t = vnParts(iso);
  return `${p2(t.d)}/${p2(t.mo)}/${t.y}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const t = vnParts(iso);
  return `${p2(t.h)}:${p2(t.mi)} ${p2(t.d)}/${p2(t.mo)}`;
}

export function fmtRange(startIso: string, endIso: string): string {
  return `${fmtDate(startIso)}  ${fmtTime(startIso)} – ${fmtTime(endIso)}`;
}

/** Tạo ISO UTC từ ngày giờ theo giờ Việt Nam. */
export function vnToIso(y: number, mo: number, d: number, h: number, mi: number): string {
  return new Date(`${y}-${p2(mo)}-${p2(d)}T${p2(h)}:${p2(mi)}:00+07:00`).toISOString();
}

export function todayVn(): { y: number; mo: number; d: number } {
  const t = vnParts(new Date().toISOString());
  return { y: t.y, mo: t.mo, d: t.d };
}

export function isoDateVn(offsetDays = 0): string {
  const d = new Date(Date.now() + VN + offsetDays * 86400000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const dowLabel = (n: number) => DOW[n];

export const BOOKING_STATUS: Record<string, string> = {
  pending: 'Chờ đặt cọc',
  confirmed: 'Đã xác nhận',
  checked_in: 'Đang hát',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
};

export const ROOM_STATUS: Record<string, string> = {
  available: 'Trống',
  occupied: 'Đang hát',
  cleaning: 'Đang dọn',
  maintenance: 'Bảo trì',
};

export const ROLE_LABEL: Record<string, string> = {
  customer: 'Khách hàng',
  staff: 'Nhân viên',
  manager: 'Quản lý',
};

export const METHOD_LABEL: Record<string, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  sandbox: 'Cổng online (thử nghiệm)',
};

export const KIND_LABEL: Record<string, string> = {
  deposit: 'Đặt cọc',
  final: 'Thanh toán',
  refund: 'Hoàn tiền',
};

/**
 * Tách hóa đơn đã check-out. `total` là số phải trả sau giảm; tiền giờ = total + giảm − tiền món
 * (không âm). Khi giảm vượt tiền giờ, phần dư được tính cho đồ ăn/uống nên tiền giờ về 0.
 */
export function billBreakdown(total: number | null | undefined, itemsTotal: number | null | undefined, discount?: number | null) {
  const items = itemsTotal ?? 0;
  const off = discount ?? 0;
  const t = total ?? 0;
  return { room: Math.max(t + off - items, 0), items, discount: off, total: t };
}

/** Ngày lễ nhập tay: 'YYYY-MM-DD' (một ngày) hoặc 'MM-DD' (lặp hằng năm); phải là ngày có thật (02-29 chấp nhận). */
export function isValidHolidayDate(s: string): boolean {
  const m = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) {
    return false;
  }
  const y = m[1] ? Number(m[1]) : 2024; // 2024 là năm nhuận
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** Ngày đầy đủ 'YYYY-MM-DD' và có thật. */
export function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) && isValidHolidayDate(s);
}

export const EXPENSE_LABEL: Record<string, string> = {
  rent: 'Thuê mặt bằng',
  salary: 'Lương',
  utilities: 'Điện nước',
  supplies: 'Vật tư',
  maintenance: 'Bảo trì',
  other: 'Khác',
};

export const CATEGORY_LABEL: Record<string, string> = { drink: 'Đồ uống', food: 'Đồ ăn', other: 'Khác' };

/** Đối soát tiền mặt cuối ca: "Khớp", "Thiếu 10.000đ", "Thừa 5.000đ". */
export function cashDiffText(expected: number, counted: number): string {
  const diff = counted - expected;
  return diff === 0 ? 'Khớp' : `${diff < 0 ? 'Thiếu' : 'Thừa'} ${money(Math.abs(diff))}`;
}

/** Số tiền rút gọn cho trục biểu đồ và ô hẹp: 1,2 tỷ · 3,5 tr · 850k. */
export function compactMoney(n: number): string {
  const units: [number, string][] = [[1e9, ' tỷ'], [1e6, ' tr'], [1e3, 'k']];
  const abs = Math.abs(n);
  for (const [size, unit] of units) {
    if (abs >= size * 0.9995) { // 999.950 là "1 tr", không phải "1000k"
      const digits = size === 1e3 ? 1 : 10;
      return `${n < 0 ? '−' : ''}${String(Math.round((abs / size) * digits) / digits).replace('.', ',')}${unit}`;
    }
  }
  return String(Math.round(n)).replace('-', '−');
}

export const percent = (ratio: number) => `${String(Math.round(ratio * 1000) / 10).replace('.', ',')}%`;

export type PeriodKey = 'today' | '7d' | '30d' | 'month';
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Hôm nay' },
  { key: '7d', label: '7 ngày' },
  { key: '30d', label: '30 ngày' },
  { key: 'month', label: 'Tháng này' },
];
/** Khoảng ngày (giờ VN, gồm cả hai đầu) của một kỳ báo cáo, kết thúc ở hôm nay. */
export function periodRange(key: PeriodKey): { from: string; to: string } {
  const to = isoDateVn(0);
  return { from: key === 'month' ? `${to.slice(0, 8)}01` : isoDateVn(key === '7d' ? -6 : key === '30d' ? -29 : 0), to };
}

/** 'YYYY-MM-DD' → 'DD/MM'. */
export const dayMonth = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/** Điểm đổi ra tiền theo quy tắc của server (1 điểm = point_value_vnd đồng). */
export const pointsToVnd = (points: number, pointValue = 100) => points * pointValue;

/**
 * Tiến độ phiên hát: tỉ lệ thời gian đã qua (0..1) và số phút còn lại (âm nếu quá giờ).
 * Dữ liệu thiếu/sai thì ratio 0 và valid=false để giao diện không hiện số vô nghĩa.
 */
export function stayProgress(checkinIso: string | null | undefined, endIso: string | null | undefined, nowMs: number) {
  const s = Date.parse(checkinIso ?? '');
  const e = Date.parse(endIso ?? '');
  if (!isFinite(s) || !isFinite(e) || e <= s) {
    return { valid: false, ratio: 0, minutesLeft: 0, overdue: false };
  }
  const minutesLeft = Math.ceil((e - nowMs) / 60000);
  return { valid: true, ratio: Math.min(Math.max((nowMs - s) / (e - s), 0), 1), minutesLeft, overdue: minutesLeft < 0 };
}

const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} phút`);

/** "Còn 25 phút", "Còn 1 giờ 05", "Quá 10 phút". */
export function fmtRemaining(minutesLeft: number): string {
  return minutesLeft >= 0 ? `Còn ${hm(minutesLeft)}` : `Quá ${hm(-minutesLeft)}`;
}
