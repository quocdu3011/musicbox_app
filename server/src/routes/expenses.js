import { Router } from 'express';
import { z } from 'zod';
import { conflict, notFound, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}, 'Ngày không tồn tại');

// Chi phí vận hành (thuê mặt bằng, lương, điện nước...). Mount kèm requireRole('manager') ở app.js.
export default function expenseRoutes(db) {
  const r = Router();

  r.post('/', (req, res) => {
    const b = parse(
      z.object({
        spent_on: day,
        category: z.enum(['rent', 'salary', 'utilities', 'supplies', 'maintenance', 'other']),
        amount: z.number().int().min(1).max(10_000_000_000),
        note: z.string().max(200).optional(),
      }),
      req.body,
    );
    const id = uuid();
    db.prepare('INSERT INTO expenses (id, spent_on, category, amount, note, created_by, created_at) VALUES (?,?,?,?,?,?,?)').run(
      id, b.spent_on, b.category, b.amount, b.note ?? null, req.user.id, nowIso(),
    );
    audit(db, req, 'expense.create', 'expense', id, b);
    res.status(201).json({ id });
  });

  r.get('/', (req, res) => {
    const q = parse(z.object({ from: day, to: day }), req.query);
    const rows = db
      .prepare('SELECT id, spent_on, category, amount, note, created_at FROM expenses WHERE voided = 0 AND spent_on >= ? AND spent_on <= ? ORDER BY spent_on DESC, created_at DESC')
      .all(q.from, q.to);
    res.json({ expenses: rows, total: rows.reduce((a, x) => a + x.amount, 0) });
  });

  r.delete('/:id', (req, res) => {
    const e = db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id);
    if (!e) throw notFound('Không tìm thấy khoản chi');
    if (e.voided) throw conflict('Khoản chi đã được hủy');
    db.prepare('UPDATE expenses SET voided = 1 WHERE id = ?').run(e.id);
    audit(db, req, 'expense.void', 'expense', e.id, { amount: e.amount, spent_on: e.spent_on, category: e.category });
    res.json({ ok: true });
  });

  return r;
}
