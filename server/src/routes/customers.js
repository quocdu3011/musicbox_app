import { Router } from 'express';
import { z } from 'zod';
import { notFound, parse } from '../errors.js';
import { audit } from '../audit.js';

const plain = (s) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

const SELECT = `
  SELECT u.id, u.full_name, u.email, u.phone, u.active, u.created_at,
         COALESCE(v.visits, 0) AS visits, COALESCE(v.spent, 0) AS spent, v.last_visit,
         COALESCE((SELECT SUM(delta) FROM loyalty_ledger l WHERE l.user_id = u.id), 0) AS points
  FROM users u
  LEFT JOIN (SELECT b.user_id, COUNT(*) AS visits, SUM(s.total_amount) AS spent, MAX(s.checkin_at) AS last_visit
             FROM stays s JOIN bookings b ON b.id = s.booking_id
             WHERE s.status = 'completed' AND b.user_id IS NOT NULL GROUP BY b.user_id) v ON v.user_id = u.id
  WHERE u.role = 'customer'`;
const ORDER = { spent: 'spent DESC', visits: 'visits DESC', recent: 'last_visit DESC', new: 'u.created_at DESC' };
const shape = (u) => ({ ...u, active: !!u.active });

// Hồ sơ khách hàng, chỉ đọc. Mount kèm requireRole('manager') ở app.js.
export default function customerRoutes(db) {
  const r = Router();

  r.get('/', (req, res) => {
    const q = parse(
      z.object({ q: z.string().max(100).default(''), sort: z.enum(['spent', 'visits', 'recent', 'new']).default('spent'), limit: z.coerce.number().int().min(1).max(200).default(50) }),
      req.query,
    );
    // shortcut: lọc không dấu bằng JS trên toàn bộ khách, chuyển sang FTS5 khi vượt khoảng 10.000 khách
    const all = db.prepare(`${SELECT} ORDER BY ${ORDER[q.sort]}, u.id`).all();
    const needle = plain(q.q.trim());
    const hits = needle ? all.filter((u) => [u.full_name, u.email, u.phone].some((x) => plain(x).includes(needle))) : all;
    res.json({ customers: hits.slice(0, q.limit).map(shape), total: hits.length });
  });

  r.get('/:id', (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    const u = db.prepare(`${SELECT} AND u.id = ?`).get(id);
    if (!u) throw notFound('Không tìm thấy khách hàng');
    const cancelled = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'cancelled'").get(id).n;
    const bookings = db
      .prepare(
        `SELECT b.id, b.start_at, b.end_at, b.status, b.total_estimate, r.code AS room_code, s.total_amount
         FROM bookings b JOIN rooms r ON r.id = b.room_id LEFT JOIN stays s ON s.booking_id = b.id
         WHERE b.user_id = ? ORDER BY b.start_at DESC LIMIT 50`,
      )
      .all(id);
    audit(db, req, 'customer.view', 'user', id);
    res.json({ customer: { ...shape(u), cancelled }, bookings });
  });

  return r;
}
