import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict, notFound, nowIso, uuid, parse } from '../errors.js';
import { audit } from '../audit.js';

/** Loại ảnh theo byte đầu của tệp, không tin tên tệp hay loại do client khai. null nếu không phải ảnh được hỗ trợ. */
function imageType(buf) {
  if (buf.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Ảnh món là công khai: thành phần Image của app không tự làm mới token được, và ảnh không có dữ liệu riêng tư. */
export const menuImage = (db) => (req, res) => {
  const img = db.prepare('SELECT mime, data FROM menu_images WHERE item_id = ?').get(req.params.id);
  if (!img) throw notFound('Món chưa có ảnh');
  // Đường dẫn có ?v= đổi theo mỗi lần thay ảnh nên lưu đệm lâu được
  res.set('Cache-Control', 'public, max-age=31536000, immutable').type(img.mime).send(Buffer.from(img.data));
};

// Thực đơn đồ ăn/uống. Mount kèm requireRole('staff','manager'); chỉnh sửa chỉ quản lý.
export default function menuRoutes(db, { manager }) {
  const r = Router();

  r.get('/', (_req, res) => {
    const rows = db.prepare('SELECT m.*, g.updated_at AS v FROM menu_items m LEFT JOIN menu_images g ON g.item_id = m.id ORDER BY m.category, m.name').all();
    res.json({ items: rows.map(({ v, ...i }) => ({ ...i, active: !!i.active, image: v ? `/menu-images/${i.id}?v=${Date.parse(v)}` : null })) });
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

  const itemOr404 = (id) => {
    const m = db.prepare('SELECT id, name FROM menu_items WHERE id = ?').get(id);
    if (!m) throw notFound('Không tìm thấy món');
    return m;
  };

  r.put('/:id/image', manager, (req, res) => {
    const m = itemOr404(req.params.id);
    const data = Buffer.from(parse(z.object({ data: z.string().min(1) }), req.body).data, 'base64');
    const mime = imageType(data);
    if (!mime) throw badRequest('Chỉ nhận ảnh JPEG, PNG hoặc WebP');
    db.prepare('INSERT OR REPLACE INTO menu_images (item_id, mime, data, updated_at) VALUES (?,?,?,?)').run(m.id, mime, data, nowIso());
    audit(db, req, 'menu.set_image', 'menu_item', m.id, { name: m.name });
    res.json({ ok: true });
  });

  r.delete('/:id/image', manager, (req, res) => {
    const m = itemOr404(req.params.id);
    if (!db.prepare('DELETE FROM menu_images WHERE item_id = ?').run(m.id).changes) throw notFound('Món chưa có ảnh');
    audit(db, req, 'menu.remove_image', 'menu_item', m.id, { name: m.name });
    res.json({ ok: true });
  });

  return r;
}
