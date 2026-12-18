import { Router } from 'express';
import { z } from 'zod';
import { forbidden, notFound, parse } from '../errors.js';
import { loyaltyBalance } from '../services.js';
import { POINT_EARN_PER_VND, POINT_VALUE_VND, MAX_POINTS_SHARE } from '../pricing.js';

// Chỉ đọc: sổ cái điểm chỉ được ghi bởi check-out (stays.js), không có API sửa/xóa.
export default function loyaltyRoutes(db) {
  const r = Router();
  const view = (userId, limit) => ({
    balance: loyaltyBalance(db, userId),
    rules: { earn_per_vnd: POINT_EARN_PER_VND, point_value_vnd: POINT_VALUE_VND, max_share: MAX_POINTS_SHARE },
    history: db.prepare('SELECT id, delta, reason, stay_id, created_at FROM loyalty_ledger WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(userId, limit),
  });
  const q = (req) => parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);

  r.get('/me', (req, res) => res.json(view(req.user.id, q(req).limit)));

  // Quản lý xem điểm của một khách.
  r.get('/:userId', (req, res) => {
    if (req.user.role !== 'manager') throw forbidden();
    const id = parse(z.string().uuid(), req.params.userId);
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound('Không tìm thấy người dùng');
    res.json(view(id, q(req).limit));
  });

  return r;
}
