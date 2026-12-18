import { badRequest } from './errors.js';

// Phân trang theo con trỏ (keyset) trên cặp (mốc sắp xếp, id): không sót/trùng khi có bản ghi trùng mốc thời gian,
// và không chậm dần như OFFSET. Con trỏ là chuỗi mờ; sai định dạng → 400.
export const encodeCursor = (ts, id) => Buffer.from(JSON.stringify([ts, id])).toString('base64url');

export function decodeCursor(s) {
  try {
    const [ts, id] = JSON.parse(Buffer.from(String(s), 'base64url').toString());
    if (typeof ts === 'string' && typeof id === 'string') return { ts, id };
  } catch {
    /* rơi xuống lỗi bên dưới */
  }
  throw badRequest('Con trỏ phân trang không hợp lệ');
}

/** Điều kiện "đứng sau con trỏ" khi sắp xếp giảm dần theo (tsCol, idCol). */
export function afterCursor(cursor, tsCol, idCol) {
  if (!cursor) return { sql: '', args: [] };
  const c = decodeCursor(cursor);
  return { sql: `(${tsCol} < ? OR (${tsCol} = ? AND ${idCol} < ?))`, args: [c.ts, c.ts, c.id] };
}

/** Truy vấn lấy limit+1 dòng; cắt bớt và trả con trỏ trang kế tiếp (null nếu hết). */
export function pageOf(rows, limit, tsKey) {
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  return { rows: page, next_cursor: more && last ? encodeCursor(last[tsKey], last.id) : null };
}
