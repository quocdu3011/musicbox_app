import { Router } from 'express';
import { z } from 'zod';
import { requireRole, requirePassword } from '../auth.js';
import { conflict, notFound, parse } from '../errors.js';
import { audit } from '../audit.js';
import { tx } from '../db.js';
import { afterCursor, pageOf } from '../cursor.js';
import { recordPayment, notify, vnd } from '../services.js';

export default function paymentRoutes(db) {
  const r = Router();

  // Khách chỉ thấy giao dịch của mình; nhân viên/quản lý thấy tất cả.
  r.get('/', (req, res) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(100), before: z.string().max(300).optional() }), req.query);
    const where = [];
    const args = [];
    if (req.user.role === 'customer') { where.push('p.user_id = ?'); args.push(req.user.id); }
    const cur = afterCursor(q.before, 'p.created_at', 'p.id');
    if (cur.sql) { where.push(cur.sql); args.push(...cur.args); }
    const sql = `SELECT p.id, p.booking_id, p.stay_id, p.kind, p.amount, p.method, p.status, p.ref, p.created_at
                 FROM payments p ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY p.created_at DESC, p.id DESC LIMIT ?`;
    const { rows, next_cursor } = pageOf(db.prepare(sql).all(...args, q.limit + 1), q.limit, 'created_at');
    res.json({ payments: rows, next_cursor });
  });

  // Hoàn tiền thủ công: chỉ quản lý
  r.post('/:id/refund', requireRole('manager'), (req, res) => {
    const body = parse(z.object({ reason: z.string().min(3).max(200), password: z.string().max(100).optional() }), req.body);
    requirePassword(db, req, body.password);
    const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
    if (!p) throw notFound('Không tìm thấy giao dịch');
    if (p.kind === 'refund') throw conflict('Không thể hoàn một giao dịch hoàn tiền');
    // Trừ cả các khoản hoàn tự động (hủy đơn, check-out) cùng đơn và cùng phạm vi cọc/phiên hát.
    const { id, amount } = tx(db, () => {
      const { refunded } = db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS refunded FROM payments
           WHERE kind = 'refund' AND booking_id IS ? AND stay_id IS ?`,
        )
        .get(p.booking_id, p.stay_id);
      const remaining = p.amount - refunded;
      if (remaining <= 0) throw conflict('Giao dịch này đã được hoàn');
      const refundId = recordPayment(db, {
        booking_id: p.booking_id, stay_id: p.stay_id, user_id: p.user_id, kind: 'refund',
        amount: remaining, method: p.method, ref: `RF-${p.ref}`, created_by: req.user.id,
      });
      return { id: refundId, amount: remaining };
    });
    audit(db, req, 'payment.refund', 'payment', p.id, { amount, reason: body.reason });
    notify(db, p.user_id, {
      type: 'payment.refund', title: 'Đã hoàn tiền', body: `Bạn được hoàn ${vnd(amount)}. Lý do: ${body.reason}`,
      entity: 'payment', entityId: p.id, dedupe: `refund:${id}`,
    });
    res.status(201).json({ refund_id: id });
  });

  return r;
}
