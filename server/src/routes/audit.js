import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../errors.js';
import { afterCursor, pageOf } from '../cursor.js';

// Mount kèm requireRole('manager') ở app.js. Chỉ đọc: không có API sửa/xóa log.
export default function auditRoutes(db) {
  const r = Router();
  r.get('/', (req, res) => {
    const q = parse(
      z.object({
        action: z.string().max(60).optional(),
        group: z.string().regex(/^[a-z_]{1,30}$/).optional(), // phần trước dấu chấm, vd. 'stay'
        exclude: z.string().regex(/^[a-z_]{1,30}$/).optional(), // bỏ một nhóm, vd. 'report' vì mỗi lần mở Tổng quan ghi nhiều dòng
        user_id: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        before: z.string().max(300).optional(),
      }),
      req.query,
    );
    const where = [];
    const args = [];
    if (q.action) { where.push('a.action = ?'); args.push(q.action); }
    if (q.group) { where.push("substr(a.action, 1, ?) = ?"); args.push(q.group.length + 1, `${q.group}.`); }
    if (q.exclude) { where.push('substr(a.action, 1, ?) != ?'); args.push(q.exclude.length + 1, `${q.exclude}.`); }
    if (q.user_id) { where.push('a.user_id = ?'); args.push(q.user_id); }
    const cur = afterCursor(q.before, 'a.created_at', 'a.id');
    if (cur.sql) { where.push(cur.sql); args.push(...cur.args); }
    const { rows, next_cursor } = pageOf(
      db
        .prepare(
          `SELECT a.*, u.full_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
           ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
        )
        .all(...args, q.limit + 1),
      q.limit,
      'created_at',
    );
    res.json({ logs: rows.map((x) => ({ ...x, detail: x.detail ? JSON.parse(x.detail) : null })), next_cursor });
  });
  return r;
}
