import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict, notFound, uuid, parse } from '../errors.js';
import { audit } from '../audit.js';

const iso = z.string().datetime({ offset: true });

// Quản lý mã khuyến mãi. Mount kèm requireRole('manager') ở app.js. Nhân viên xem trước mã qua GET /stays/:id/bill.
export default function promoRoutes(db) {
  const r = Router();

  r.get('/', (_req, res) => {
    res.json({ promos: db.prepare('SELECT * FROM promo_codes ORDER BY active DESC, code').all().map((p) => ({ ...p, active: !!p.active })) });
  });

  r.post('/', (req, res) => {
    const b = parse(
      z.object({
        code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,20}$/, 'Mã gồm 3-20 ký tự chữ, số, - hoặc _'),
        kind: z.enum(['percent', 'fixed']),
        value: z.number().int().min(1).max(10_000_000),
        min_total: z.number().int().min(0).max(100_000_000).default(0),
        max_uses: z.number().int().min(1).max(1_000_000).nullable().default(null),
        valid_from: iso.nullable().default(null),
        valid_to: iso.nullable().default(null),
      }),
      req.body,
    );
    if (b.kind === 'percent' && b.value > 100) throw badRequest('Phần trăm giảm tối đa 100');
    if (b.valid_from && b.valid_to && Date.parse(b.valid_to) <= Date.parse(b.valid_from)) throw badRequest('valid_to phải sau valid_from');
    if (db.prepare('SELECT 1 FROM promo_codes WHERE code = ?').get(b.code)) throw conflict('Mã đã tồn tại');
    const id = uuid();
    db.prepare(
      'INSERT INTO promo_codes (id, code, kind, value, min_total, max_uses, valid_from, valid_to, active) VALUES (?,?,?,?,?,?,?,?,1)',
    ).run(id, b.code, b.kind, b.value, b.min_total, b.max_uses, b.valid_from ? new Date(b.valid_from).toISOString() : null, b.valid_to ? new Date(b.valid_to).toISOString() : null);
    audit(db, req, 'promo.create', 'promo', id, b);
    res.status(201).json({ id });
  });

  r.patch('/:id', (req, res) => {
    const b = parse(
      z.object({ active: z.boolean(), max_uses: z.number().int().min(1).max(1_000_000).nullable(), valid_to: iso.nullable() }).partial(),
      req.body,
    );
    const p = db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(req.params.id);
    if (!p) throw notFound('Không tìm thấy mã');
    const next = {
      active: b.active === undefined ? p.active : +b.active,
      max_uses: b.max_uses === undefined ? p.max_uses : b.max_uses,
      valid_to: b.valid_to === undefined ? p.valid_to : b.valid_to && new Date(b.valid_to).toISOString(),
    };
    db.prepare('UPDATE promo_codes SET active = ?, max_uses = ?, valid_to = ? WHERE id = ?').run(next.active, next.max_uses, next.valid_to, p.id);
    audit(db, req, 'promo.update', 'promo', p.id, { before: { active: !!p.active, max_uses: p.max_uses, valid_to: p.valid_to }, change: b });
    res.json({ ok: true });
  });

  return r;
}
