import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { badRequest, conflict, notFound, nowIso, uuid, parse } from '../errors.js';
import { audit } from '../audit.js';
import { computeAmount, depositFor, PENDING_HOLD_MINUTES } from '../pricing.js';
import { BUSY_UNTIL, getRules, isRoomFree, withBuffer } from '../services.js';

const iso = z.string().datetime({ offset: true });

export default function roomRoutes(db) {
  const r = Router();
  const manager = requireRole('manager');
  const staff = requireRole('staff', 'manager');

  // ---- Loại phòng ----
  r.get('/types', (_req, res) => {
    res.json({ room_types: db.prepare('SELECT * FROM room_types ORDER BY price_per_hour').all() });
  });

  r.post('/types', manager, (req, res) => {
    const b = parse(
      z.object({ name: z.string().min(1).max(60), capacity: z.number().int().min(1).max(50), price_per_hour: z.number().int().min(0) }),
      req.body,
    );
    const id = uuid();
    db.prepare('INSERT INTO room_types (id, name, capacity, price_per_hour) VALUES (?,?,?,?)').run(id, b.name, b.capacity, b.price_per_hour);
    audit(db, req, 'room_type.create', 'room_type', id, b);
    res.status(201).json({ id });
  });

  r.patch('/types/:id', manager, (req, res) => {
    const b = parse(
      z.object({
        name: z.string().min(1).max(60).optional(),
        capacity: z.number().int().min(1).max(50).optional(),
        price_per_hour: z.number().int().min(0).optional(),
      }),
      req.body,
    );
    const t = db.prepare('SELECT * FROM room_types WHERE id = ?').get(req.params.id);
    if (!t) throw notFound('Không tìm thấy loại phòng');
    db.prepare(
      'UPDATE room_types SET name = COALESCE(?, name), capacity = COALESCE(?, capacity), price_per_hour = COALESCE(?, price_per_hour) WHERE id = ?',
    ).run(b.name ?? null, b.capacity ?? null, b.price_per_hour ?? null, t.id);
    audit(db, req, 'room_type.update', 'room_type', t.id, { before: t, change: b });
    res.json({ ok: true });
  });

  // ---- Bảng giá theo khung giờ ----
  r.get('/price-rules', (_req, res) => {
    res.json({ price_rules: db.prepare('SELECT * FROM price_rules ORDER BY start_hour').all() });
  });

  r.post('/price-rules', manager, (req, res) => {
    const b = parse(
      z.object({
        name: z.string().min(1).max(60),
        start_hour: z.number().min(0).max(24),
        end_hour: z.number().min(0).max(24),
        multiplier: z.number().min(0.5).max(5),
        weekend_only: z.boolean().default(false),
      }),
      req.body,
    );
    if (b.end_hour <= b.start_hour) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu');
    const id = uuid();
    db.prepare('INSERT INTO price_rules (id, name, start_hour, end_hour, multiplier, weekend_only) VALUES (?,?,?,?,?,?)').run(
      id, b.name, b.start_hour, b.end_hour, b.multiplier, +b.weekend_only,
    );
    audit(db, req, 'price_rule.create', 'price_rule', id, b);
    res.status(201).json({ id });
  });

  r.delete('/price-rules/:id', manager, (req, res) => {
    const info = db.prepare('DELETE FROM price_rules WHERE id = ?').run(req.params.id);
    if (!info.changes) throw notFound('Không tìm thấy quy tắc giá');
    audit(db, req, 'price_rule.delete', 'price_rule', req.params.id);
    res.json({ ok: true });
  });

  // ---- Ngày lễ (hệ số giá, lấy hệ số lớn nhất khi trùng khung giờ/cuối tuần) ----
  r.get('/holidays', (_req, res) => {
    res.json({ holidays: db.prepare('SELECT * FROM holidays ORDER BY date').all() });
  });

  r.post('/holidays', manager, (req, res) => {
    const b = parse(
      z.object({
        date: z.string().regex(/^(\d{4}-)?\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD hoặc MM-DD'),
        name: z.string().min(1).max(60),
        multiplier: z.number().min(0.5).max(5),
      }),
      req.body,
    );
    const [y, m, d] = b.date.length === 10 ? b.date.split('-').map(Number) : [2024, ...b.date.split('-').map(Number)]; // 2024 nhuận: 02-29 hợp lệ
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) throw badRequest('Ngày không tồn tại');
    if (db.prepare('SELECT 1 FROM holidays WHERE date = ?').get(b.date)) throw conflict('Ngày lễ này đã có');
    const id = uuid();
    db.prepare('INSERT INTO holidays (id, date, name, multiplier) VALUES (?,?,?,?)').run(id, b.date, b.name, b.multiplier);
    audit(db, req, 'holiday.create', 'holiday', id, b);
    res.status(201).json({ id });
  });

  r.delete('/holidays/:id', manager, (req, res) => {
    const info = db.prepare('DELETE FROM holidays WHERE id = ?').run(req.params.id);
    if (!info.changes) throw notFound('Không tìm thấy ngày lễ');
    audit(db, req, 'holiday.delete', 'holiday', req.params.id);
    res.json({ ok: true });
  });

  // ---- Phòng ----
  r.get('/', (_req, res) => {
    const rooms = db
      .prepare(
        `SELECT r.id, r.code, r.status, rt.name AS room_type, rt.capacity, rt.price_per_hour, rt.id AS room_type_id
         FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id ORDER BY r.code`,
      )
      .all();
    res.json({ rooms });
  });

  // Phòng còn trống trong một khung giờ + giá ước tính
  r.get('/availability', (req, res) => {
    const q = parse(z.object({ start: iso, end: iso, guests: z.coerce.number().int().min(1).optional() }), req.query);
    const s = new Date(q.start).toISOString();
    const e = new Date(q.end).toISOString();
    if (e <= s) throw badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    const rules = getRules(db);
    const rooms = db
      .prepare(
        `SELECT r.id, r.code, r.status, rt.name AS room_type, rt.capacity, rt.price_per_hour
         FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.status != 'maintenance' ORDER BY r.code`,
      )
      .all();
    const out = rooms
      .filter((x) => !q.guests || x.capacity >= q.guests)
      .map((x) => {
        const price = computeAmount(x.price_per_hour, Date.parse(s), Date.parse(e), rules);
        return { ...x, available: isRoomFree(db, x.id, s, e), price_estimate: price, deposit_estimate: depositFor(price) };
      });
    res.json({ rooms: out });
  });

  // Lịch kín/trống của từng phòng trong một khung giờ (chỉ trả khoảng thời gian, không lộ thông tin khách)
  r.get('/schedule', (req, res) => {
    const q = parse(z.object({ start: iso, end: iso }), req.query);
    const s = new Date(q.start).toISOString();
    const e = new Date(q.end).toISOString();
    if (e <= s) throw badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    const holdCutoff = new Date(Date.now() - PENDING_HOLD_MINUTES * 60000).toISOString();
    const rooms = db
      .prepare(
        `SELECT r.id, r.code, r.status, rt.name AS room_type, rt.capacity, rt.price_per_hour
         FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id ORDER BY r.code`,
      )
      .all();
    // Khoảng bận đã gồm đệm dọn phòng (kéo dài về hai phía) để lưới đặt phòng không cho chọn ô không đặt được.
    const [from, to] = withBuffer(s, e);
    const busy = db
      .prepare(
        `SELECT room_id, start_at, ${BUSY_UNTIL} AS end_at FROM bookings
         WHERE start_at < ? AND ${BUSY_UNTIL} > ?
           AND (status IN ('confirmed','checked_in') OR (status = 'pending' AND created_at > ?))`,
      )
      .all(nowIso(), to, nowIso(), from, holdCutoff)
      .map((b) => {
        const [start_at, end_at] = withBuffer(b.start_at, b.end_at);
        return { room_id: b.room_id, start_at, end_at };
      });
    res.json({
      rooms: rooms.map((x) => ({
        ...x,
        busy: busy.filter((b) => b.room_id === x.id).map((b) => ({ start_at: b.start_at, end_at: b.end_at })),
      })),
    });
  });

  // Sơ đồ phòng cho nhân viên: phiên đang hát, đơn kế tiếp trong 12 giờ, phiên đã trả phòng mà chưa thu tiền
  r.get('/board', staff, (req, res) => {
    const rooms = db
      .prepare(
        `SELECT r.id, r.code, r.status, rt.name AS room_type, rt.capacity,
                s.id AS stay_id, s.checkin_at, b.end_at, b.guest_name, u.full_name AS customer_name
         FROM rooms r
         JOIN room_types rt ON rt.id = r.room_type_id
         LEFT JOIN stays s ON s.room_id = r.id AND s.status = 'active'
         LEFT JOIN bookings b ON b.id = s.booking_id
         LEFT JOIN users u ON u.id = b.user_id
         ORDER BY r.code`,
      )
      .all();
    const now = Date.now();
    const upcoming = db
      .prepare(
        `SELECT b.id, b.room_id, b.start_at, COALESCE(u.full_name, b.guest_name) AS customer_name
         FROM bookings b LEFT JOIN users u ON u.id = b.user_id
         WHERE b.status = 'confirmed' AND b.end_at > ? AND b.start_at <= ? ORDER BY b.start_at`,
      )
      .all(new Date(now).toISOString(), new Date(now + 12 * 3600000).toISOString());
    const unpaid = db
      .prepare(
        `SELECT s.id, r.code AS room_code, s.amount_due, s.refund_due, COALESCE(u.full_name, b.guest_name) AS customer_name
         FROM stays s JOIN rooms r ON r.id = s.room_id JOIN bookings b ON b.id = s.booking_id LEFT JOIN users u ON u.id = b.user_id
         WHERE s.status = 'completed' AND s.paid = 0 ORDER BY s.checkout_at`,
      )
      .all();
    res.json({
      rooms: rooms.map((x) => {
        const next = upcoming.find((b) => b.room_id === x.id);
        return { ...x, next_booking: next ? { id: next.id, start_at: next.start_at, customer_name: next.customer_name } : null };
      }),
      unpaid,
      shift_open: !!db.prepare("SELECT 1 FROM shifts WHERE user_id = ? AND status = 'open'").get(req.user.id),
    });
  });

  r.post('/', manager, (req, res) => {
    const b = parse(z.object({ code: z.string().min(1).max(20), room_type_id: z.string().uuid() }), req.body);
    if (!db.prepare('SELECT 1 FROM room_types WHERE id = ?').get(b.room_type_id)) throw badRequest('Loại phòng không tồn tại');
    if (db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(b.code)) throw conflict('Mã phòng đã tồn tại');
    const id = uuid();
    db.prepare("INSERT INTO rooms (id, code, room_type_id, status) VALUES (?,?,?,'available')").run(id, b.code, b.room_type_id);
    audit(db, req, 'room.create', 'room', id, b);
    res.status(201).json({ id });
  });

  r.patch('/:id/status', staff, (req, res) => {
    const b = parse(z.object({ status: z.enum(['available', 'cleaning', 'maintenance']) }), req.body);
    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(req.params.id);
    if (!room) throw notFound('Không tìm thấy phòng');
    if (room.status === 'occupied') throw conflict('Phòng đang có khách, hãy check-out trước');
    db.prepare('UPDATE rooms SET status = ? WHERE id = ?').run(b.status, room.id);
    audit(db, req, 'room.set_status', 'room', room.id, { from: room.status, to: b.status });
    res.json({ ok: true });
  });

  return r;
}
