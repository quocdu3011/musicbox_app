import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../errors.js';
import { audit } from '../audit.js';

const VN = '+7 hours';
export const OPEN_HOURS_PER_DAY = 16; // giờ mở cửa mỗi ngày, dùng tính công suất

const range = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function bounds(q) {
  // [from 00:00, to+1 00:00) theo giờ VN, đổi sang UTC ISO
  const from = new Date(`${q.from}T00:00:00+07:00`).toISOString();
  const to = new Date(new Date(`${q.to}T00:00:00+07:00`).getTime() + 86400000).toISOString();
  return { from, to };
}

// Mount kèm requireRole('manager') ở app.js.
export default function reportRoutes(db) {
  const r = Router();
  const NET = `CASE p.kind WHEN 'refund' THEN -p.amount ELSE p.amount END`;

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

  return r;
}
