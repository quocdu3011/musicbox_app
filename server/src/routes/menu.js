import { Router } from 'express';
import { z } from 'zod';
import { conflict, notFound, uuid, parse } from '../errors.js';
import { audit } from '../audit.js';

// Thực đơn đồ ăn/uống. Mount kèm requireRole('staff','manager'); chỉnh sửa chỉ quản lý.
export default function menuRoutes(db, { manager }) {
  const r = Router();

  r.get('/', (_req, res) => {
    res.json({ items: db.prepare('SELECT * FROM menu_items ORDER BY category, name').all().map((i) => ({ ...i, active: !!i.active })) });
  });

  const fields = {
    name: z.string().min(1).max(80),
    category: z.enum(['drink', 'food', 'other']),
    price: z.number().int().min(0).max(10_000_000),
    cost: z.number().int().min(0).max(10_000_000),
    stock: z.number().int().min(0).max(100000).nullable(),
  };

  r.post('/', manager, (req, res) => {
    const b = parse(z.object({ ...fields, category: fields.category.default('drink'), stock: fields.stock.default(null), cost: fields.cost.default(0) }), req.body);
    const id = uuid();
    db.prepare('INSERT INTO menu_items (id, name, category, price, cost, stock, active) VALUES (?,?,?,?,?,?,1)').run(id, b.name, b.category, b.price, b.cost, b.stock);
    audit(db, req, 'menu.create', 'menu_item', id, { name: b.name, price: b.price });
    res.status(201).json({ id });
  });

  r.patch('/:id', manager, (req, res) => {
    const b = parse(z.object({ ...fields, active: z.boolean() }).partial(), req.body);
    const cur = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(req.params.id);
    if (!cur) throw notFound('Không tìm thấy món');
    const next = { ...cur, ...b, active: b.active === undefined ? cur.active : +b.active };
    db.prepare('UPDATE menu_items SET name = ?, category = ?, price = ?, cost = ?, stock = ?, active = ? WHERE id = ?').run(
      next.name, next.category, next.price, next.cost, next.stock, next.active, cur.id,
    );
    audit(db, req, 'menu.update', 'menu_item', cur.id, { before: { price: cur.price, cost: cur.cost, stock: cur.stock, active: !!cur.active }, change: b });
    res.json({ ok: true });
  });

  // Nhập thêm kho: cộng dồn, không ghi đè, để không mất phần vừa bán trong lúc quản lý đang nhập.
  r.post('/:id/restock', manager, (req, res) => {
    const b = parse(z.object({ qty: z.number().int().min(1).max(100000) }), req.body);
    const cur = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(req.params.id);
    if (!cur) throw notFound('Không tìm thấy món');
    if (cur.stock === null) throw conflict('Món này không theo dõi tồn kho');
    if (cur.stock + b.qty > 100000) throw conflict('Tồn kho tối đa 100000');
    db.prepare('UPDATE menu_items SET stock = stock + ? WHERE id = ?').run(b.qty, cur.id);
    audit(db, req, 'menu.restock', 'menu_item', cur.id, { name: cur.name, qty: b.qty, before: cur.stock });
    res.json({ stock: cur.stock + b.qty });
  });

  return r;
}
