import { uuid, nowIso, notFound, conflict } from './errors.js';
import { PENDING_HOLD_MINUTES, NO_SHOW_GRACE_MINUTES, CLEANING_BUFFER_MINUTES, roundMoney,
  POINT_EARN_PER_VND, POINT_VALUE_VND, MAX_POINTS_SHARE } from './pricing.js';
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

export function getStayOr404(db, id) {
  const s = db
    .prepare(
      `SELECT s.*, r.code AS room_code, rt.name AS room_type, rt.price_per_hour, b.end_at, b.start_at, b.guests, b.note,
              COALESCE(u.full_name, b.guest_name) AS customer_name
       FROM stays s JOIN rooms r ON r.id = s.room_id JOIN room_types rt ON rt.id = r.room_type_id
       JOIN bookings b ON b.id = s.booking_id LEFT JOIN users u ON u.id = b.user_id WHERE s.id = ?`,
    )
    .get(id);
  if (!s) throw notFound('Không tìm thấy phiên hát');
  s.items = db.prepare('SELECT id, menu_item_id, name, unit_price, qty, voided, created_at FROM stay_items WHERE stay_id = ? ORDER BY created_at').all(s.id);
  s.items_total = s.items.filter((i) => !i.voided).reduce((sum, i) => sum + i.unit_price * i.qty, 0);
  return s;
}

/** Khoảng [startIso, endIso) cộng đệm dọn phòng hai đầu: hai ca phải cách nhau ít nhất CLEANING_BUFFER_MINUTES. */
export function withBuffer(startIso, endIso) {
  const buf = CLEANING_BUFFER_MINUTES * 60000;
  return [new Date(Date.parse(startIso) - buf).toISOString(), new Date(Date.parse(endIso) + buf).toISOString()];
}

/** Giờ kết thúc thực tế của một đơn trong SQL (tham số: hiện tại): khách hát quá giờ vẫn đang chiếm phòng đến lúc này. */
export const BUSY_UNTIL = "CASE WHEN status = 'checked_in' THEN MAX(end_at, ?) ELSE end_at END";

/** Phòng có trống trong [startIso, endIso) không? (có đệm dọn phòng; bỏ qua đơn excludeId). */
export function isRoomFree(db, roomId, startIso, endIso, excludeId = null) {
  const holdCutoff = new Date(Date.now() - PENDING_HOLD_MINUTES * 60000).toISOString();
  const [from, to] = withBuffer(startIso, endIso);
  const hit = db
    .prepare(
      `SELECT 1 FROM bookings
       WHERE room_id = ? AND id IS NOT ?
         AND start_at < ? AND ${BUSY_UNTIL} > ?
         AND (status IN ('confirmed','checked_in') OR (status = 'pending' AND created_at > ?))
       LIMIT 1`,
    )
    .get(roomId, excludeId, to, nowIso(), from, holdCutoff);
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
    const sweep = (sql, cutoff, from, action, message) => {
      const rows = db.prepare(sql).all(cutoff);
      for (const b of rows) {
        cancel.run(b.id, from);
        audit(db, null, action, 'booking', b.id);
        notify(db, b.user_id, {
          type: action, title: 'Đơn đặt phòng đã bị hủy', body: message(b), entity: 'booking', entityId: b.id, dedupe: `${action}:${b.id}`,
        });
      }
      return rows.length;
    };
    const base = 'SELECT b.id, b.user_id, b.start_at, r.code FROM bookings b JOIN rooms r ON r.id = b.room_id';
    return {
      expired: sweep(`${base} WHERE b.status = 'pending' AND b.created_at <= ?`, pendingCutoff, 'pending', 'booking.expire',
        (b) => `Đơn phòng ${b.code} lúc ${vnTime(b.start_at)} đã hết thời gian giữ chỗ vì chưa thanh toán cọc.`),
      noShow: sweep(`${base} WHERE b.status = 'confirmed' AND b.start_at <= ?`, noShowCutoff, 'confirmed', 'booking.no_show',
        (b) => `Đơn phòng ${b.code} lúc ${vnTime(b.start_at)} bị hủy do quá ${NO_SHOW_GRACE_MINUTES} phút chưa đến; tiền cọc không được hoàn.`),
    };
  });
}

export const vnd = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}đ`;
/** Giờ địa phương UTC+7, dạng "19:30 05/09". */
export const vnTime = (iso) => {
  const d = new Date(Date.parse(iso) + 7 * 3600000).toISOString();
  return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

/** Ghi thông báo cho một người dùng. `dedupe` giống nhau thì chỉ ghi một lần. Không có người nhận thì bỏ qua. */
export function notify(db, userId, { type, title, body, entity = null, entityId = null, dedupe = null }) {
  if (!userId) return false;
  const r = db
    .prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, entity, entity_id, created_at, dedupe_key)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(uuid(), userId, type, title, body, entity, entityId, nowIso(), dedupe);
  return r.changes > 0;
}

/** Gửi cùng một thông báo cho mọi nhân viên và quản lý đang hoạt động. `dedupe` được tách riêng theo từng người. */
export function notifyTeam(db, n) {
  for (const { id } of db.prepare("SELECT id FROM users WHERE role IN ('staff','manager') AND active = 1").all()) {
    notify(db, id, { ...n, dedupe: `${n.dedupe}:${id}` });
  }
}

export const REMINDER_MINUTES = 60;

/** Nhắc khách có đơn đã xác nhận sắp bắt đầu trong REMINDER_MINUTES phút. Chạy lại nhiều lần không tạo trùng. */
export function sendReminders(db, now = Date.now()) {
  const rows = db
    .prepare(
      `SELECT b.id, b.user_id, b.start_at, r.code FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE b.status = 'confirmed' AND b.user_id IS NOT NULL AND b.start_at > ? AND b.start_at <= ?`,
    )
    .all(new Date(now).toISOString(), new Date(now + REMINDER_MINUTES * 60000).toISOString());
  let sent = 0;
  for (const b of rows) {
    sent += notify(db, b.user_id, {
      type: 'booking.reminder',
      title: 'Sắp đến giờ hát',
      body: `Phòng ${b.code} của bạn bắt đầu lúc ${vnTime(b.start_at)}.`,
      entity: 'booking',
      entityId: b.id,
      dedupe: `reminder:${b.id}`,
    });
  }
  return sent;
}

/**
 * Kiểm tra mã khuyến mãi với hóa đơn gộp `gross` và tính mức giảm. Mã sai/hết hạn/hết lượt/chưa đủ tối thiểu → 409.
 * Giảm không vượt quá hóa đơn. Gọi trong transaction khi check-out để used_count không lệch.
 */
export function evaluatePromo(db, rawCode, gross, now = Date.now()) {
  const code = String(rawCode).trim().toUpperCase();
  const p = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
  if (!p || !p.active) throw conflict('Mã khuyến mãi không hợp lệ');
  const iso = new Date(now).toISOString();
  if ((p.valid_from && iso < p.valid_from) || (p.valid_to && iso > p.valid_to)) throw conflict('Mã khuyến mãi chưa đến hạn hoặc đã hết hạn');
  if (p.max_uses !== null && p.used_count >= p.max_uses) throw conflict('Mã khuyến mãi đã hết lượt dùng');
  if (gross < p.min_total) throw conflict(`Hóa đơn cần tối thiểu ${vnd(p.min_total)} để dùng mã này`);
  const raw = p.kind === 'percent' ? roundMoney((gross * p.value) / 100) : p.value;
  return { promo: p, discount: Math.min(raw, gross) };
}

export const loyaltyBalance = (db, userId) =>
  userId ? db.prepare('SELECT COALESCE(SUM(delta), 0) AS b FROM loyalty_ledger WHERE user_id = ?').get(userId).b : 0;

/** Số điểm dùng được và phần giảm tương ứng cho hóa đơn `payable` (sau khuyến mãi): không quá số dư và không quá 50% hóa đơn. */
export function planPoints(balance, payable) {
  const cap = Math.floor((payable * MAX_POINTS_SHARE) / POINT_VALUE_VND);
  const used = Math.max(Math.min(balance, cap), 0);
  return { used, discount: used * POINT_VALUE_VND };
}

export const pointsEarned = (total) => Math.floor(total / POINT_EARN_PER_VND);
