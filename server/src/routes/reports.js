import { Router } from 'express';
import { z } from 'zod';
import { badRequest, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';
import { addDays, bounds, day } from '../dates.js';

const VN = '+7 hours';
export const OPEN_HOURS_PER_DAY = 16; // giờ mở cửa mỗi ngày, dùng tính công suất

const range = z.object({ from: day, to: day });
const LOW_STOCK = 10; // còn từ mức này trở xuống thì nhắc nhập hàng
const NET = `CASE p.kind WHEN 'refund' THEN -p.amount ELSE p.amount END`;

// Mount kèm requireRole('manager') ở app.js.
export default function reportRoutes(db) {
  const r = Router();

  const profitRows = (q) => {
    const { from, to } = bounds(q);
    const len = q.group === 'month' ? 7 : 10;
    const fmt = q.group === 'month' ? '%Y-%m' : '%Y-%m-%d';
    const periods = new Map();
    const row = (k) => {
      if (!periods.has(k)) periods.set(k, { period: k, revenue: 0, expenses: 0, cogs: 0, profit: 0 });
      return periods.get(k);
    };
    for (const x of db
      .prepare(`SELECT strftime('${fmt}', datetime(p.created_at, '${VN}')) AS k, SUM(${NET}) AS v FROM payments p WHERE p.created_at >= ? AND p.created_at < ? GROUP BY k`)
      .all(from, to)) row(x.k).revenue = x.v;
    for (const x of db
      .prepare('SELECT substr(spent_on, 1, ?) AS k, SUM(amount) AS v FROM expenses WHERE voided = 0 AND spent_on >= ? AND spent_on <= ? GROUP BY k')
      .all(len, q.from, q.to)) row(x.k).expenses = x.v;
    for (const x of db
      .prepare(
        `SELECT strftime('${fmt}', datetime(s.checkout_at, '${VN}')) AS k, SUM(i.unit_cost * i.qty) AS v
         FROM stay_items i JOIN stays s ON s.id = i.stay_id
         WHERE i.voided = 0 AND s.status = 'completed' AND s.checkout_at >= ? AND s.checkout_at < ? GROUP BY k`,
      )
      .all(from, to)) row(x.k).cogs = x.v;
    const rows = [...periods.values()].sort((a, b) => (a.period < b.period ? -1 : 1));
    for (const x of rows) x.profit = x.revenue - x.expenses - x.cogs;
    return rows;
  };

  r.get('/summary', (req, res) => {
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const { from, to } = bounds({ from: today, to: today });
    const revenue = db.prepare(`SELECT COALESCE(SUM(${NET}),0) AS v FROM payments p WHERE p.created_at >= ? AND p.created_at < ?`).get(from, to).v;
    const bookingsToday = db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE start_at >= ? AND start_at < ?').get(from, to).n;
    const rooms = db.prepare('SELECT status, COUNT(*) AS n FROM rooms GROUP BY status').all();
    const activeStays = db.prepare("SELECT COUNT(*) AS n FROM stays WHERE status = 'active'").get().n;
    audit(db, req, 'report.view', 'report', 'summary');
    res.json({ date: today, revenue_today: revenue, bookings_today: bookingsToday, active_stays: activeStays, rooms });
  });

  r.get('/revenue', (req, res) => {
    const q = parse(range.extend({ group: z.enum(['day', 'month']).default('day') }), req.query);
    const { from, to } = bounds(q);
    const fmt = q.group === 'month' ? '%Y-%m' : '%Y-%m-%d';
    const rows = db
      .prepare(
        `SELECT strftime('${fmt}', datetime(p.created_at, '${VN}')) AS period,
                SUM(CASE WHEN p.kind IN ('deposit','final') THEN p.amount ELSE 0 END) AS gross,
                SUM(CASE WHEN p.kind = 'refund' THEN p.amount ELSE 0 END) AS refunds,
                SUM(${NET}) AS net
         FROM payments p WHERE p.created_at >= ? AND p.created_at < ? GROUP BY period ORDER BY period`,
      )
      .all(from, to);
    audit(db, req, 'report.view', 'report', 'revenue', q);
    res.json({ from: q.from, to: q.to, group: q.group, total_net: rows.reduce((a, x) => a + x.net, 0), rows });
  });

  r.get('/by-room', (req, res) => {
    const q = parse(range, req.query);
    const { from, to } = bounds(q);
    const rows = db
      .prepare(
        `SELECT r.code AS room_code, rt.name AS room_type, COUNT(DISTINCT s.id) AS stays,
                COALESCE(SUM((julianday(s.checkout_at) - julianday(s.checkin_at)) * 24), 0) AS used_hours,
                COALESCE(SUM(s.total_amount),0) AS billed, COALESCE(SUM(i.items),0) AS items_total,
                COALESCE(SUM(s.discount),0) AS discount,
                COALESCE(SUM(s.total_amount),0) + COALESCE(SUM(s.discount),0) - COALESCE(SUM(i.items),0) AS room_total
         FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id
         LEFT JOIN stays s ON s.room_id = r.id AND s.status = 'completed' AND s.checkout_at >= ? AND s.checkout_at < ?
         LEFT JOIN (SELECT stay_id, SUM(unit_price * qty) AS items FROM stay_items WHERE voided = 0 GROUP BY stay_id) i ON i.stay_id = s.id
         GROUP BY r.id ORDER BY billed DESC`,
      )
      .all(from, to);
    audit(db, req, 'report.view', 'report', 'by-room', q);
    res.json({ rows });
  });

  r.get('/by-staff', (req, res) => {
    const q = parse(range, req.query);
    const { from, to } = bounds(q);
    const rows = db
      .prepare(
        `SELECT u.id AS user_id, u.full_name, COUNT(p.id) AS transactions, COALESCE(SUM(${NET}),0) AS net
         FROM users u LEFT JOIN payments p ON p.created_by = u.id AND p.created_at >= ? AND p.created_at < ?
         WHERE u.role IN ('staff','manager') GROUP BY u.id ORDER BY net DESC`,
      )
      .all(from, to);
    audit(db, req, 'report.view', 'report', 'by-staff', q);
    res.json({ rows });
  });

  // Lãi/lỗ = doanh thu thực thu (đã trừ hoàn) − chi phí vận hành − giá vốn đồ ăn/uống của các phiên đã check-out.
  // Doanh thu tính theo ngày thu tiền (kể cả cọc bị mất do no-show); chi phí theo ngày chi; giá vốn theo ngày check-out.
  r.get('/profit', (req, res) => {
    const q = parse(range.extend({ group: z.enum(['day', 'month']).default('day') }), req.query);
    const rows = profitRows(q);
    const sum = (k) => rows.reduce((a, x) => a + x[k], 0);
    audit(db, req, 'report.view', 'report', 'profit', q);
    res.json({ from: q.from, to: q.to, group: q.group, totals: { revenue: sum('revenue'), expenses: sum('expenses'), cogs: sum('cogs'), profit: sum('profit') }, rows });
  });

  // Món bán chạy: số lượng, doanh thu, giá vốn, lãi gộp (chỉ các phiên đã check-out, bỏ dòng đã hủy)
  r.get('/items', (req, res) => {
    const q = parse(range, req.query);
    const { from, to } = bounds(q);
    const rows = db
      .prepare(
        `SELECT i.name, SUM(i.qty) AS qty, SUM(i.unit_price * i.qty) AS revenue, SUM(i.unit_cost * i.qty) AS cost,
                SUM((i.unit_price - i.unit_cost) * i.qty) AS gross_profit
         FROM stay_items i JOIN stays s ON s.id = i.stay_id
         WHERE i.voided = 0 AND s.status = 'completed' AND s.checkout_at >= ? AND s.checkout_at < ?
         GROUP BY i.name ORDER BY qty DESC, i.name`,
      )
      .all(from, to);
    audit(db, req, 'report.view', 'report', 'items', q);
    res.json({ rows });
  });

  // Công suất phòng = giờ hát thực tế / (số phòng × số ngày × giờ mở cửa)
  r.get('/occupancy', (req, res) => {
    const q = parse(range, req.query);
    const { from, to } = bounds(q);
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    const roomCount = db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE status != 'maintenance'").get().n;
    const used = db
      .prepare(
        `SELECT COALESCE(SUM((julianday(checkout_at) - julianday(checkin_at)) * 24), 0) AS h
         FROM stays WHERE status = 'completed' AND checkout_at >= ? AND checkout_at < ?`,
      )
      .get(from, to).h;
    const capacity = roomCount * days * OPEN_HOURS_PER_DAY;
    audit(db, req, 'report.view', 'report', 'occupancy', q);
    res.json({
      days, rooms: roomCount, used_hours: Math.round(used * 100) / 100,
      capacity_hours: capacity, occupancy_rate: capacity ? Math.round((used / capacity) * 10000) / 10000 : 0,
    });
  });

  // Chỉ số của khoảng thời gian [from, to) (UTC ISO); chi phí chỉ có theo ngày nên nhận riêng dayFrom..dayTo.
  const kpis = ({ from, to, dayFrom, dayTo, days }) => {
    const revenue = db.prepare(`SELECT COALESCE(SUM(${NET}), 0) AS v FROM payments p WHERE p.created_at >= ? AND p.created_at < ?`).get(from, to).v;
    const expenses = db.prepare('SELECT COALESCE(SUM(amount), 0) AS v FROM expenses WHERE voided = 0 AND spent_on >= ? AND spent_on <= ?').get(dayFrom, dayTo).v;
    const cogs = db
      .prepare(
        `SELECT COALESCE(SUM(i.unit_cost * i.qty), 0) AS v FROM stay_items i JOIN stays s ON s.id = i.stay_id
         WHERE i.voided = 0 AND s.status = 'completed' AND s.checkout_at >= ? AND s.checkout_at < ?`,
      )
      .get(from, to).v;
    const st = db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(total_amount), 0) AS billed,
                COALESCE(SUM((julianday(checkout_at) - julianday(checkin_at)) * 24), 0) AS hours
         FROM stays WHERE status = 'completed' AND checkout_at >= ? AND checkout_at < ?`,
      )
      .get(from, to);
    // Tỷ lệ hủy chỉ xét đơn đặt trước: khách vãng lai mở phòng ngay (deposit = 0) nên không thể hủy.
    const bk = db
      .prepare("SELECT COUNT(*) AS n, COALESCE(SUM(status = 'cancelled'), 0) AS x FROM bookings WHERE deposit > 0 AND start_at >= ? AND start_at < ?")
      .get(from, to);
    const rooms = db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE status != 'maintenance'").get().n;
    const capacity = rooms * days * OPEN_HOURS_PER_DAY;
    return {
      revenue, expenses, cogs, profit: revenue - expenses - cogs,
      stays: st.n, avg_bill: st.n ? Math.round(st.billed / st.n) : 0,
      occupancy_rate: capacity ? st.hours / capacity : 0,
      bookings: bk.n, cancelled: bk.x, cancel_rate: bk.n ? bk.x / bk.n : 0,
    };
  };

  // Tổng quan: chỉ số kỳ này và kỳ liền trước cùng độ dài, chuỗi ngày (hoặc giờ), cơ cấu, giờ đông khách.
  r.get('/overview', (req, res) => {
    const q = parse(range, req.query);
    const days = Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86400000) + 1;
    if (days < 1 || days > 366) throw badRequest('Khoảng ngày phải từ 1 đến 366 ngày');
    const { from, to } = bounds(q);
    // Kỳ chưa kết thúc thì kỳ trước cũng chỉ tính đến cùng thời điểm, nếu không hôm nay luôn "giảm" so với cả ngày hôm qua.
    const end = new Date(Math.max(Date.parse(from), Math.min(Date.parse(to), Date.now()))).toISOString();
    const back = (iso) => new Date(Date.parse(iso) - days * 86400000).toISOString();
    const current = kpis({ from, to: end, dayFrom: q.from, dayTo: q.to, days });
    const previous = kpis({ from: back(from), to: back(end), dayFrom: addDays(q.from, -days), dayTo: addDays(q.to, -days), days });

    let series;
    if (days === 1) {
      const byHour = new Map(
        db
          .prepare(`SELECT strftime('%H', datetime(p.created_at, '${VN}')) AS k, SUM(${NET}) AS v FROM payments p WHERE p.created_at >= ? AND p.created_at < ? GROUP BY k`)
          .all(from, to).map((x) => [x.k, x.v]),
      );
      series = Array.from({ length: 24 }, (_, h) => {
        const period = String(h).padStart(2, '0');
        return { period, revenue: byHour.get(period) ?? 0 };
      });
    } else {
      const byDay = new Map(profitRows({ ...q, group: 'day' }).map((x) => [x.period, x]));
      series = Array.from({ length: days }, (_, i) => {
        const period = addDays(q.from, i);
        return byDay.get(period) ?? { period, revenue: 0, expenses: 0, cogs: 0, profit: 0 };
      });
    }
    const methods = db
      .prepare(`SELECT p.method AS key, SUM(${NET}) AS amount FROM payments p WHERE p.created_at >= ? AND p.created_at < ? GROUP BY p.method ORDER BY p.method`)
      .all(from, to);
    const expenses = db
      .prepare('SELECT category AS key, SUM(amount) AS amount FROM expenses WHERE voided = 0 AND spent_on >= ? AND spent_on <= ? GROUP BY category ORDER BY amount DESC')
      .all(q.from, q.to);
    const busy = db
      .prepare(
        `SELECT CAST(strftime('%w', datetime(checkin_at, '${VN}')) AS INTEGER) AS dow,
                CAST(strftime('%H', datetime(checkin_at, '${VN}')) AS INTEGER) AS hour, COUNT(*) AS n
         FROM stays WHERE checkin_at >= ? AND checkin_at < ? GROUP BY dow, hour`,
      )
      .all(from, to);
    audit(db, req, 'report.view', 'report', 'overview', q);
    res.json({ from: q.from, to: q.to, days, group: days === 1 ? 'hour' : 'day', current, previous, series, methods, expenses, busy });
  });

  // Việc cần xử lý ngay. Không ghi nhật ký vì app gọi lại mỗi lần mở Tổng quan.
  r.get('/attention', (_req, res) => {
    const who = `LEFT JOIN users u ON u.id = b.user_id`;
    res.json({
      low_stock: db.prepare('SELECT id, name, stock FROM menu_items WHERE active = 1 AND stock IS NOT NULL AND stock <= ? ORDER BY stock, name').all(LOW_STOCK),
      overdue_stays: db
        .prepare(
          `SELECT s.id, r.code AS room_code, b.end_at, COALESCE(u.full_name, b.guest_name) AS customer_name
           FROM stays s JOIN bookings b ON b.id = s.booking_id JOIN rooms r ON r.id = s.room_id ${who}
           WHERE s.status = 'active' AND b.end_at < ? ORDER BY b.end_at`,
        )
        .all(nowIso()),
      unpaid_stays: db
        .prepare(
          `SELECT s.id, r.code AS room_code, s.amount_due, s.refund_due, COALESCE(u.full_name, b.guest_name) AS customer_name
           FROM stays s JOIN bookings b ON b.id = s.booking_id JOIN rooms r ON r.id = s.room_id ${who}
           WHERE s.status = 'completed' AND s.paid = 0 ORDER BY s.checkout_at`,
        )
        .all(),
      pending_bookings: db
        .prepare(
          `SELECT b.id, r.code AS room_code, b.start_at, b.deposit, COALESCE(u.full_name, b.guest_name) AS customer_name
           FROM bookings b JOIN rooms r ON r.id = b.room_id ${who} WHERE b.status = 'pending' ORDER BY b.created_at`,
        )
        .all(),
    });
  });

  return r;
}
