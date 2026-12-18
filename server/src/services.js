import { uuid, nowIso, notFound } from './errors.js';
import { PENDING_HOLD_MINUTES, NO_SHOW_GRACE_MINUTES, CLEANING_BUFFER_MINUTES } from './pricing.js';
import { tx } from './db.js';
import { audit } from './audit.js';

export const BOOKING_SELECT = `
  SELECT b.*, r.code AS room_code, rt.name AS room_type, rt.price_per_hour,
         u.full_name AS customer_name, u.phone AS customer_phone
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
  JOIN room_types rt ON rt.id = r.room_type_id
  LEFT JOIN users u ON u.id = b.user_id`;

/** Quy tắc giá: khung giờ/cuối tuần + ngày lễ (đưa về cùng dạng để pricing.js xử lý một chỗ). */
export function getRules(db) {
  const holidays = db.prepare('SELECT name, date, multiplier FROM holidays').all()
    .map((h) => ({ ...h, start_hour: 0, end_hour: 24, weekend_only: 0 }));
  return [...db.prepare('SELECT * FROM price_rules').all(), ...holidays];
}

export function getBookingOr404(db, id) {
  const b = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id);
  if (!b) throw notFound('Không tìm thấy đơn đặt phòng');
  return b;
}

/** Khoảng [startIso, endIso) cộng đệm dọn phòng hai đầu: hai ca phải cách nhau ít nhất CLEANING_BUFFER_MINUTES. */
export function withBuffer(startIso, endIso) {
  const buf = CLEANING_BUFFER_MINUTES * 60000;
  return [new Date(Date.parse(startIso) - buf).toISOString(), new Date(Date.parse(endIso) + buf).toISOString()];
}

/** Phòng có trống trong [startIso, endIso) không? (có đệm dọn phòng; bỏ qua đơn excludeId). */
export function isRoomFree(db, roomId, startIso, endIso, excludeId = null) {
  const holdCutoff = new Date(Date.now() - PENDING_HOLD_MINUTES * 60000).toISOString();
  const [from, to] = withBuffer(startIso, endIso);
  const hit = db
    .prepare(
      `SELECT 1 FROM bookings
       WHERE room_id = ? AND id IS NOT ?
         AND start_at < ? AND end_at > ?
         AND (status IN ('confirmed','checked_in') OR (status = 'pending' AND created_at > ?))
       LIMIT 1`,
    )
    .get(roomId, excludeId, to, from, holdCutoff);
  return !hit;
}

export function recordPayment(db, p) {
  const id = uuid();
  db.prepare(
    `INSERT INTO payments (id, booking_id, stay_id, user_id, kind, amount, method, status, ref, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    p.booking_id ?? null,
    p.stay_id ?? null,
    p.user_id ?? null,
    p.kind,
    p.amount,
    p.method,
    'paid',
    p.ref ?? `${p.method === 'sandbox' ? 'SBX' : 'PAY'}-${uuid().slice(0, 8).toUpperCase()}`,
    p.created_by ?? null,
    nowIso(),
  );
  return id;
}

/** Tiền cọc đã nhận và còn giữ (đã trừ hoàn) của một đơn. */
export function depositHeld(db, bookingId) {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount WHEN 'refund' THEN -amount ELSE 0 END), 0) AS held
       FROM payments WHERE booking_id = ? AND stay_id IS NULL`,
    )
    .get(bookingId);
  return r.held;
}

export function canSee(user, booking) {
  return user.role !== 'customer' || booking.user_id === user.id;
}

/**
 * Dọn đơn quá hạn: đơn chờ cọc quá PENDING_HOLD_MINUTES bị hủy; đơn đã cọc nhưng khách không đến
 * sau NO_SHOW_GRACE_MINUTES kể từ giờ bắt đầu cũng bị hủy và không hoàn cọc.
 */
export function expireBookings(db, now = Date.now()) {
  const pendingCutoff = new Date(now - PENDING_HOLD_MINUTES * 60000).toISOString();
  const noShowCutoff = new Date(now - NO_SHOW_GRACE_MINUTES * 60000).toISOString();
  return tx(db, () => {
    const cancel = db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = ?");
    const sweep = (sql, cutoff, from, action) => {
      const ids = db.prepare(sql).all(cutoff).map((r) => r.id);
      for (const id of ids) {
        cancel.run(id, from);
        audit(db, null, action, 'booking', id);
      }
      return ids.length;
    };
    return {
      expired: sweep("SELECT id FROM bookings WHERE status = 'pending' AND created_at <= ?", pendingCutoff, 'pending', 'booking.expire'),
      noShow: sweep("SELECT id FROM bookings WHERE status = 'confirmed' AND start_at <= ?", noShowCutoff, 'confirmed', 'booking.no_show'),
    };
  });
}
