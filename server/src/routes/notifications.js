import { Router } from 'express';
import { z } from 'zod';
import { nowIso, parse } from '../errors.js';
import { afterCursor, pageOf } from '../cursor.js';

// Hộp thư của chính người gọi. Mount kèm `auth` ở app.js; mọi truy vấn đều khóa theo req.user.id.
export default function notificationRoutes(db) {
  const r = Router();
  const unreadOf = (uid) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(uid).n;

  r.get('/', (req, res) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), before: z.string().max(300).optional() }), req.query);
    const cur = afterCursor(q.before, 'created_at', 'id');
    const rows = db
      .prepare(`SELECT id, type, title, body, entity, entity_id, read_at, created_at FROM notifications WHERE user_id = ? ${cur.sql ? 'AND ' + cur.sql : ''} ORDER BY created_at DESC, id DESC LIMIT ?`)
      .all(req.user.id, ...cur.args, q.limit + 1);
    const page = pageOf(rows, q.limit, 'created_at');
    res.json({ notifications: page.rows, next_cursor: page.next_cursor, unread: unreadOf(req.user.id) });
  });

  r.get('/unread-count', (req, res) => res.json({ unread: unreadOf(req.user.id) }));

  r.post('/read', (req, res) => {
    const b = parse(
      z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string().uuid()).min(1).max(100) })]),
      req.body,
    );
    let updated = 0;
    if ('all' in b) {
      updated = db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowIso(), req.user.id).changes;
    } else {
      const stmt = db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL');
      for (const id of b.ids) updated += stmt.run(nowIso(), id, req.user.id).changes;
    }
    res.json({ updated, unread: unreadOf(req.user.id) });
  });

  return r;
}
