import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { hashPassword } from './auth.js';
import { uuid, nowIso } from './errors.js';

// Tài khoản DEMO dùng cho môi trường phát triển/test. Không dùng ở môi trường thật.
export const DEMO = {
  manager: { email: 'manager@musicbox.test', password: 'Manager@123' },
  staff: { email: 'staff1@musicbox.test', password: 'Staff@1234' },
  customer: { email: 'khach@musicbox.test', password: 'Khach@1234' },
};

// [tên, nhóm, giá bán, giá vốn, tồn kho, ảnh trong assets/menu]
export const MENU = [
  ['Bia Tiger (lon)', 'drink', 25000, 15000, 200, 'bia-tiger.jpg'],
  ['Nước suối', 'drink', 10000, 4000, 200, 'nuoc-suoi.jpg'],
  ['Nước ngọt', 'drink', 15000, 8000, 200, 'nuoc-ngot.jpg'],
  ['Snack', 'food', 20000, 9000, 100, 'snack.jpg'],
  ['Trái cây dĩa', 'food', 90000, 40000, null, 'trai-cay.jpg'],
];

/** Gắn ảnh mẫu cho món mẫu (nhận theo tên) chưa có ảnh; trả về số món được gắn. */
export function addSampleImages(db) {
  let n = 0;
  for (const [name, , , , , file] of MENU) {
    n += db
      .prepare("INSERT OR IGNORE INTO menu_images (item_id, mime, data, updated_at) SELECT id, 'image/jpeg', ?, ? FROM menu_items WHERE name = ?")
      .run(readFileSync(new URL(`../assets/menu/${file}`, import.meta.url)), nowIso(), name).changes;
  }
  return n;
}

export function seed(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return false;

  const addUser = (full_name, email, phone, password, role) =>
    db
      .prepare('INSERT INTO users (id, full_name, email, phone, password_hash, role, active, created_at) VALUES (?,?,?,?,?,?,1,?)')
      .run(uuid(), full_name, email, phone, hashPassword(password), role, nowIso());

  addUser('Nguyễn Quản Lý', DEMO.manager.email, '0900000001', DEMO.manager.password, 'manager');
  addUser('Trần Nhân Viên', DEMO.staff.email, '0900000002', DEMO.staff.password, 'staff');
  addUser('Lê Khách Hàng', DEMO.customer.email, '0900000003', DEMO.customer.password, 'customer');

  const types = [
    ['Mini', 4, 120000, ['M01', 'M02', 'M03']],
    ['Standard', 8, 180000, ['S01', 'S02', 'S03']],
    ['VIP', 15, 300000, ['V01', 'V02']],
  ];
  for (const [name, cap, price, codes] of types) {
    const tid = uuid();
    db.prepare('INSERT INTO room_types (id, name, capacity, price_per_hour) VALUES (?,?,?,?)').run(tid, name, cap, price);
    for (const code of codes) {
      db.prepare("INSERT INTO rooms (id, code, room_type_id, status) VALUES (?,?,?,'available')").run(uuid(), code, tid);
    }
  }

  const rule = (name, s, e, m, w) =>
    db.prepare('INSERT INTO price_rules (id, name, start_hour, end_hour, multiplier, weekend_only) VALUES (?,?,?,?,?,?)').run(uuid(), name, s, e, m, w);
  rule('Giờ cao điểm tối', 18, 24, 1.25, 0);
  rule('Cuối tuần', 0, 24, 1.15, 1);
  for (const [date, name] of [['01-01', 'Tết Dương lịch'], ['04-30', 'Giải phóng miền Nam'], ['05-01', 'Quốc tế Lao động'], ['09-02', 'Quốc khánh']]) {
    db.prepare('INSERT INTO holidays (id, date, name, multiplier) VALUES (?,?,?,?)').run(uuid(), date, name, 1.3);
  } // Tết âm lịch thay đổi mỗi năm: quản lý tự nhập ngày cụ thể

  for (const [name, category, price, cost, stock] of MENU) {
    db.prepare('INSERT INTO menu_items (id, name, category, price, cost, stock, active) VALUES (?,?,?,?,?,?,1)').run(uuid(), name, category, price, cost, stock);
  }
  addSampleImages(db);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDb();
  console.log(seed(db) ? 'Đã tạo dữ liệu mẫu.' : 'DB đã có dữ liệu, bỏ qua.');
  console.log('Tài khoản demo:', JSON.stringify(DEMO, null, 2));
}
