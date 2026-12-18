import { tooMany, nowIso } from './errors.js';

export const MAX_IP_FAILS = 20;
export const IP_WINDOW_MINUTES = 15;

// shortcut: bộ đếm nằm trong SQLite của một instance, nâng lên kho dùng chung (Redis) khi chạy nhiều instance.
const windowStart = () => new Date(Date.now() - IP_WINDOW_MINUTES * 60000).toISOString();

/** Chặn (429) nếu IP đã có quá nhiều lần thất bại (đăng nhập sai, dò email) trong cửa sổ hiện tại. */
export function ipGuard(db, ip) {
  const row = db.prepare('SELECT fails, window_start FROM login_ip_attempts WHERE ip = ?').get(ip);
  if (row && row.window_start > windowStart() && row.fails >= MAX_IP_FAILS) {
    throw tooMany('Quá nhiều lần thất bại từ địa chỉ này. Vui lòng thử lại sau ít phút.');
  }
}

export function ipFail(db, ip) {
  db.prepare(
    `INSERT INTO login_ip_attempts (ip, fails, window_start) VALUES (?, 1, ?)
     ON CONFLICT(ip) DO UPDATE SET
       fails = CASE WHEN window_start > ? THEN fails + 1 ELSE 1 END,
       window_start = CASE WHEN window_start > ? THEN window_start ELSE excluded.window_start END`,
  ).run(ip, nowIso(), windowStart(), windowStart());
}
