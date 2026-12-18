import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict, notFound, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';
import { tx } from '../db.js';
import { computeAmount, MIN_BILL_MINUTES, MIN_BOOKING_MINUTES, MAX_BOOKING_MINUTES } from '../pricing.js';
import { getRules, getBookingOr404, isRoomFree, recordPayment, depositHeld, evaluatePromo,
  loyaltyBalance, planPoints, pointsEarned, notify } from '../services.js';

// Nghiệp vụ vận hành phòng. Mount kèm requireRole('staff','manager') ở app.js.
export default function stayRoutes(db) {
  const r = Router();

  const getStay = (id) => {
    const s = db
      .prepare(
        `SELECT s.*, r.code AS room_code, rt.name AS room_type, rt.price_per_hour, b.end_at, b.start_at, b.guests,
                COALESCE(u.full_name, b.guest_name) AS customer_name
         FROM stays s JOIN rooms r ON r.id = s.room_id JOIN room_types rt ON rt.id = r.room_type_id
         JOIN bookings b ON b.id = s.booking_id LEFT JOIN users u ON u.id = b.user_id WHERE s.id = ?`,
      )
      .get(id);
    if (!s) throw notFound('Không tìm thấy phiên hát');
    s.items = db.prepare('SELECT id, menu_item_id, name, unit_price, qty, voided, created_at FROM stay_items WHERE stay_id = ? ORDER BY created_at').all(s.id);
    s.items_total = s.items.filter((i) => !i.voided).reduce((sum, i) => sum + i.unit_price * i.qty, 0);
    return s;
  };

  r.get('/', (req, res) => {
    const status = req.query.status === 'completed' ? 'completed' : 'active';
    const rows = db
      .prepare(
        `SELECT s.id, s.booking_id, s.status, s.checkin_at, s.checkout_at, s.total_amount, s.amount_due, s.refund_due, s.paid,
                r.code AS room_code, b.end_at, COALESCE(u.full_name, b.guest_name) AS customer_name
         FROM stays s JOIN rooms r ON r.id = s.room_id JOIN bookings b ON b.id = s.booking_id
         LEFT JOIN users u ON u.id = b.user_id WHERE s.status = ? ORDER BY s.checkin_at DESC LIMIT 100`,
      )
      .all(status);
    res.json({ stays: rows });
  });

  r.get('/:id', (req, res) => res.json({ stay: getStay(req.params.id) }));

  // Check-in cho đơn đã đặt (cho phép sớm tối đa 30 phút)
  r.post('/check-in/:bookingId', (req, res) => {
    const b = getBookingOr404(db, req.params.bookingId);
    if (b.status !== 'confirmed') throw conflict('Đơn chưa được xác nhận (cần thanh toán cọc)');
    if (Date.now() < Date.parse(b.start_at) - 30 * 60000) throw conflict('Chưa đến giờ check-in (sớm nhất 30 phút)');
    if (Date.now() > Date.parse(b.end_at)) throw conflict('Đơn đã quá giờ');
    const stayId = tx(db, () => {
      const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(b.room_id);
      if (room.status !== 'available') throw conflict(`Phòng hiện ${room.status}, chưa thể check-in`);
      const id = uuid();
      db.prepare("INSERT INTO stays (id, booking_id, room_id, staff_id, checkin_at, status) VALUES (?,?,?,?,?,'active')").run(
        id, b.id, b.room_id, req.user.id, nowIso(),
      );
      db.prepare("UPDATE bookings SET status = 'checked_in' WHERE id = ?").run(b.id);
      db.prepare("UPDATE rooms SET status = 'occupied' WHERE id = ?").run(b.room_id);
      return id;
    });
    audit(db, req, 'stay.check_in', 'stay', stayId, { booking_id: b.id });
    res.status(201).json({ stay: getStay(stayId) });
  });

  // Khách vãng lai: mở phòng ngay
  r.post('/walk-in', (req, res) => {
    const body = parse(
      z.object({
        room_id: z.string().uuid(),
        planned_minutes: z.number().int().min(MIN_BOOKING_MINUTES).max(MAX_BOOKING_MINUTES).default(60),
        guest_name: z.string().min(1).max(100),
        guest_phone: z.string().max(20).optional(),
        guests: z.number().int().min(1).max(50).default(1),
      }),
      req.body,
    );
    const now = new Date();
    const end = new Date(now.getTime() + body.planned_minutes * 60000);
    const stayId = tx(db, () => {
      const room = db
        .prepare('SELECT r.*, rt.capacity, rt.price_per_hour FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = ?')
        .get(body.room_id);
      if (!room) throw notFound('Không tìm thấy phòng');
      if (room.status !== 'available') throw conflict(`Phòng hiện ${room.status}`);
      if (body.guests > room.capacity) throw badRequest(`Phòng chỉ chứa tối đa ${room.capacity} người`);
      if (!isRoomFree(db, room.id, now.toISOString(), end.toISOString())) throw conflict('Phòng đã có đơn đặt sắp tới trùng giờ');
      const total = computeAmount(room.price_per_hour, now.getTime(), end.getTime(), getRules(db));
      const bid = uuid();
      db.prepare(
        `INSERT INTO bookings (id, user_id, guest_name, guest_phone, room_id, start_at, end_at, guests, status,
                               total_estimate, deposit, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,'checked_in',?,0,?,?)`,
      ).run(bid, null, body.guest_name, body.guest_phone ?? null, room.id, now.toISOString(), end.toISOString(), body.guests, total, req.user.id, nowIso());
      const id = uuid();
      db.prepare("INSERT INTO stays (id, booking_id, room_id, staff_id, checkin_at, status) VALUES (?,?,?,?,?,'active')").run(
        id, bid, room.id, req.user.id, now.toISOString(),
      );
      db.prepare("UPDATE rooms SET status = 'occupied' WHERE id = ?").run(room.id);
      return id;
    });
    audit(db, req, 'stay.walk_in', 'stay', stayId);
    res.status(201).json({ stay: getStay(stayId) });
  });

  r.post('/:id/extend', (req, res) => {
    const body = parse(z.object({ minutes: z.number().int().min(15).max(240) }), req.body);
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    const newEnd = new Date(Date.parse(s.end_at) + body.minutes * 60000).toISOString();
    tx(db, () => {
      if (!isRoomFree(db, s.room_id, s.end_at, newEnd, s.booking_id)) throw conflict('Phòng đã có đơn đặt ngay sau, không thể gia hạn');
      db.prepare('UPDATE bookings SET end_at = ? WHERE id = ?').run(newEnd, s.booking_id);
    });
    audit(db, req, 'stay.extend', 'stay', s.id, { minutes: body.minutes });
    res.json({ stay: getStay(s.id) });
  });

  // Đổi phòng giữa phiên. Tiền tính theo đơn giá của phòng tại thời điểm check-out.
  r.post('/:id/change-room', (req, res) => {
    const body = parse(z.object({ room_id: z.string().uuid() }), req.body);
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    if (body.room_id === s.room_id) throw badRequest('Đã ở phòng này');
    tx(db, () => {
      const room = db.prepare('SELECT r.*, rt.capacity FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = ?').get(body.room_id);
      if (!room) throw notFound('Không tìm thấy phòng');
      if (room.status !== 'available') throw conflict(`Phòng mới hiện ${room.status}`);
      if (s.guests > room.capacity) throw badRequest(`Phòng mới chỉ chứa tối đa ${room.capacity} người`);
      if (!isRoomFree(db, room.id, nowIso(), s.end_at, s.booking_id)) throw conflict('Phòng mới đã có đơn đặt trùng giờ');
      db.prepare("UPDATE rooms SET status = 'cleaning' WHERE id = ?").run(s.room_id);
      db.prepare("UPDATE rooms SET status = 'occupied' WHERE id = ?").run(room.id);
      db.prepare('UPDATE stays SET room_id = ? WHERE id = ?').run(room.id, s.id);
      db.prepare('UPDATE bookings SET room_id = ? WHERE id = ?').run(room.id, s.booking_id);
    });
    audit(db, req, 'stay.change_room', 'stay', s.id, { from: s.room_id, to: body.room_id });
    res.json({ stay: getStay(s.id) });
  });

  // Gọi món cho phiên đang hát. Có theo dõi tồn kho thì trừ kho ngay trong transaction.
  r.post('/:id/items', (req, res) => {
    const body = parse(z.object({ menu_item_id: z.string().uuid(), qty: z.number().int().min(1).max(99).default(1) }), req.body);
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc, không gọi thêm món');
    const itemId = tx(db, () => {
      const m = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(body.menu_item_id);
      if (!m || !m.active) throw notFound('Món không có trong thực đơn');
      if (m.stock !== null) {
        if (m.stock < body.qty) throw conflict(`${m.name} chỉ còn ${m.stock}`);
        db.prepare('UPDATE menu_items SET stock = stock - ? WHERE id = ?').run(body.qty, m.id);
      }
      const id = uuid();
      db.prepare('INSERT INTO stay_items (id, stay_id, menu_item_id, name, unit_price, unit_cost, qty, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(
        id, s.id, m.id, m.name, m.price, m.cost, body.qty, req.user.id, nowIso(),
      );
      return id;
    });
    audit(db, req, 'stay.add_item', 'stay', s.id, { item_id: itemId, menu_item_id: body.menu_item_id, qty: body.qty });
    res.status(201).json({ stay: getStay(s.id) });
  });

  // Hủy một dòng gọi món (gọi nhầm): giữ lại dòng để đối soát, hoàn tồn kho.
  r.delete('/:id/items/:itemId', (req, res) => {
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc, không hủy món được nữa');
    tx(db, () => {
      const it = db.prepare('SELECT * FROM stay_items WHERE id = ? AND stay_id = ?').get(req.params.itemId, s.id);
      if (!it) throw notFound('Không tìm thấy dòng gọi món');
      if (it.voided) throw conflict('Dòng này đã được hủy');
      db.prepare('UPDATE stay_items SET voided = 1 WHERE id = ?').run(it.id);
      db.prepare('UPDATE menu_items SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL').run(it.qty, it.menu_item_id);
    });
    audit(db, req, 'stay.void_item', 'stay', s.id, { item_id: req.params.itemId });
    res.json({ stay: getStay(s.id) });
  });

  // Tính hóa đơn tại thời điểm `now` (dùng chung cho xem trước và check-out): tiền giờ (tối thiểu 1 giờ) + đồ ăn/uống.
  const billFor = (s, now) => {
    const billedEnd = Math.max(now, Date.parse(s.checkin_at) + MIN_BILL_MINUTES * 60000);
    const roomAmount = computeAmount(s.price_per_hour, Date.parse(s.checkin_at), billedEnd, getRules(db));
    return { room: roomAmount, items: s.items_total, gross: roomAmount + s.items_total };
  };
  const promoSchema = z.string().min(1).max(30);

  // Xem trước hóa đơn nếu check-out ngay bây giờ, có thể kèm mã khuyến mãi và dùng điểm (không ghi gì).
  r.get('/:id/bill', (req, res) => {
    const q = parse(z.object({ promo_code: promoSchema.optional(), use_points: z.enum(['true', 'false']).default('false') }), req.query);
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    const bill = billFor(s, Date.now());
    let promoDiscount = 0;
    let promo_error = null;
    if (q.promo_code) {
      try {
        promoDiscount = evaluatePromo(db, q.promo_code, bill.gross).discount;
      } catch (e) {
        promo_error = e.message;
      }
    }
    const owner = db.prepare('SELECT user_id FROM bookings WHERE id = ?').get(s.booking_id).user_id;
    const balance = owner ? loyaltyBalance(db, owner) : null; // null: khách vãng lai, không có điểm
    const pts = q.use_points === 'true' && balance ? planPoints(balance, bill.gross - promoDiscount) : { used: 0, discount: 0 };
    const discount = promoDiscount + pts.discount;
    res.json({ ...bill, discount, payable: bill.gross - discount, promo_error, points_balance: balance, points_used: pts.used });
  });

  // Check-out: tính tiền theo thời gian thực tế, áp mã (nếu có), trừ cọc
  r.post('/:id/check-out', (req, res) => {
    const body = parse(z.object({ promo_code: promoSchema.optional(), use_points: z.boolean().default(false) }), req.body ?? {});
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    const out = new Date();
    const bill = billFor(s, out.getTime());
    const held = depositHeld(db, s.booking_id);
    const owner = db.prepare('SELECT user_id FROM bookings WHERE id = ?').get(s.booking_id).user_id;
    const result = tx(db, () => {
      // Đánh giá mã trong transaction: mã sai thì không check-out và không tăng used_count.
      const applied = body.promo_code ? evaluatePromo(db, body.promo_code, bill.gross) : null;
      const promoDiscount = applied?.discount ?? 0;
      // Dùng điểm sau khuyến mãi (chỉ khách có tài khoản). Số dư đọc trong transaction nên không dùng quá số có.
      const pts = body.use_points && owner ? planPoints(loyaltyBalance(db, owner), bill.gross - promoDiscount) : { used: 0, discount: 0 };
      const discount = promoDiscount + pts.discount;
      const total = bill.gross - discount; // số phải trả sau giảm
      const due = Math.max(total - held, 0);
      const refund = Math.max(held - total, 0);
      db.prepare(
        `UPDATE stays SET status = 'completed', checkout_at = ?, total_amount = ?, deposit_paid = ?,
           amount_due = ?, refund_due = ?, paid = ?, discount = ?, promo_code = ?, points_used = ? WHERE id = ?`,
      ).run(out.toISOString(), total, held, due, refund, due === 0 && refund === 0 ? 1 : 0, discount, applied?.promo.code ?? null, pts.used, s.id);
      if (applied) db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ?').run(applied.promo.id);
      const earned = owner ? pointsEarned(total) : 0;
      const ledger = db.prepare('INSERT INTO loyalty_ledger (id, user_id, delta, reason, stay_id, created_at) VALUES (?,?,?,?,?,?)');
      if (pts.used > 0) ledger.run(uuid(), owner, -pts.used, 'redeem', s.id, nowIso());
      if (earned > 0) ledger.run(uuid(), owner, earned, 'earn', s.id, nowIso());
      db.prepare("UPDATE bookings SET status = 'completed' WHERE id = ?").run(s.booking_id);
      db.prepare("UPDATE rooms SET status = 'cleaning' WHERE id = ?").run(s.room_id);
      return { total, discount, due, refund, code: applied?.promo.code ?? null, pointsUsed: pts.used, earned };
    });
    if (owner && (result.earned > 0 || result.pointsUsed > 0)) {
      notify(db, owner, {
        type: 'loyalty.update', title: 'Điểm thân thiết',
        body: `${result.pointsUsed ? `Bạn đã dùng ${result.pointsUsed} điểm. ` : ''}${result.earned ? `Bạn nhận thêm ${result.earned} điểm. ` : ''}Số dư: ${loyaltyBalance(db, owner)} điểm.`,
        entity: 'stay', entityId: s.id, dedupe: `loyalty:${s.id}`,
      });
    }
    audit(db, req, 'stay.check_out', 'stay', s.id, {
      total: result.total, room_amount: bill.room, items_total: s.items_total, discount: result.discount, promo_code: result.code, points_used: result.pointsUsed, points_earned: result.earned,
      deposit_held: held, due: result.due, refund: result.refund,
    });
    res.json({ stay: getStay(s.id) });
  });

  // Thu tiền cuối (và hoàn cọc dư nếu có)
  r.post('/:id/pay', (req, res) => {
    const body = parse(z.object({ method: z.enum(['cash', 'transfer', 'sandbox']).default('cash') }), req.body ?? {});
    const s = getStay(req.params.id);
    if (s.status !== 'completed') throw conflict('Cần check-out trước khi thanh toán');
    if (s.paid) throw conflict('Phiên này đã thanh toán');
    const booking = getBookingOr404(db, s.booking_id);
    tx(db, () => {
      if (s.amount_due > 0) {
        recordPayment(db, {
          booking_id: s.booking_id, stay_id: s.id, user_id: booking.user_id, kind: 'final',
          amount: s.amount_due, method: body.method, created_by: req.user.id,
        });
      }
      if (s.refund_due > 0) {
        recordPayment(db, {
          booking_id: s.booking_id, stay_id: s.id, user_id: booking.user_id, kind: 'refund',
          amount: s.refund_due, method: body.method, created_by: req.user.id,
        });
      }
      db.prepare('UPDATE stays SET paid = 1 WHERE id = ?').run(s.id);
    });
    audit(db, req, 'stay.pay', 'stay', s.id, { amount_due: s.amount_due, refund_due: s.refund_due, method: body.method });
    res.json({ stay: getStay(s.id) });
  });

  return r;
}
