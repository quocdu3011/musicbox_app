// Tạo 60 ngày lịch sử giả để xem biểu đồ quản trị. Chỉ dùng khi phát triển.
// Chỉ thêm dòng mới (mã giao dịch bắt đầu bằng DEMO-) và điền giá vốn cho món mẫu đang để 0. Tự sao lưu trước khi ghi.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb, tx } from '../src/db.js';
import { uuid } from '../src/errors.js';
import { computeAmount, depositFor } from '../src/pricing.js';
import { getRules, pointsEarned } from '../src/services.js';
import { MENU } from '../src/seed.js';

const DAY = 86400000;
const HOUR = 3600000;

export function addHistory(db, { days = 60, now = Date.now() } = {}) {
  if (db.prepare("SELECT 1 FROM payments WHERE ref LIKE 'DEMO-%' LIMIT 1").get()) return null;
  // Ngẫu nhiên có hạt giống cố định: chạy ở đâu cũng ra cùng một kiểu dữ liệu.
  let seed = 20261222;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const iso = (ms) => new Date(ms).toISOString();
  const ymd = (ms) => iso(ms + 7 * HOUR).slice(0, 10);
  const run = (sql, ...args) => db.prepare(sql).run(...args);

  return tx(db, () => {
    for (const [name, , , cost] of MENU) run('UPDATE menu_items SET cost = ? WHERE name = ? AND cost = 0', cost, name);
    const menu = db.prepare('SELECT * FROM menu_items WHERE active = 1').all();
    const rooms = db.prepare('SELECT r.id, r.code, rt.capacity, rt.price_per_hour FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id').all();
    const customers = db.prepare("SELECT id FROM users WHERE role = 'customer' AND active = 1").all();
    const team = db.prepare("SELECT id FROM users WHERE role = 'staff' AND active = 1").all();
    if (!team.length || !rooms.length || !menu.length) throw new Error('Cần có sẵn nhân viên, phòng và thực đơn');
    const rules = getRules(db);
    // Không chồng giờ với đơn thật đã có; phiên còn đang hát thì coi như chiếm phòng đến hiện tại.
    const busy = db
      .prepare("SELECT b.room_id, b.start_at, CASE WHEN b.status = 'checked_in' THEN ? ELSE b.end_at END AS end_at FROM bookings b WHERE b.status != 'cancelled'")
      .all(iso(now)).map((b) => ({ room: b.room_id, from: Date.parse(b.start_at), to: Math.max(Date.parse(b.end_at), Date.parse(b.start_at)) }));
    const pay = (bookingId, stayId, userId, kind, amount, method, staff, at) =>
      run("INSERT INTO payments (id, booking_id, stay_id, user_id, kind, amount, method, status, ref, created_by, created_at) VALUES (?,?,?,?,?,?,?,'paid',?,?,?)",
        uuid(), bookingId, stayId, userId, kind, amount, method, `DEMO-${uuid().slice(0, 8).toUpperCase()}`, staff, iso(at));
    const count = { stays: 0, cancelled: 0, expenses: 0, shifts: 0 };
    const midnight = Date.parse(`${ymd(now)}T00:00:00+07:00`);

    for (let d = days; d >= 0; d--) {
      const start = midnight - d * DAY;
      const weekday = new Date(start + 7 * HOUR).getUTCDay();
      const weekend = weekday === 0 || weekday === 6 || weekday === 5;
      const cash = new Map(); // tiền mặt từng nhân viên thu trong ngày, để đối soát ca
      const target = Math.round((weekend ? int(15, 20) : int(8, 12)) * (0.85 + 0.3 * (1 - d / days)));
      for (let n = 0; n < target; n++) {
        const hour = pick([10, 13, 14, 15, 17, 18, 18, 19, 19, 19, 20, 20, 20, 21, 21]);
        const from = start + hour * HOUR + int(0, 3) * 15 * 60000;
        const to = from + pick([60, 90, 120, 120, 150]) * 60000;
        const room = pick(rooms);
        if (to > now || busy.some((b) => b.room === room.id && b.from < to + 15 * 60000 && b.to + 15 * 60000 > from)) continue;
        const user = customers.length && rnd() < 0.45 ? pick(customers).id : null;
        const staff = pick(team).id;
        const roomAmount = computeAmount(room.price_per_hour, from, to, rules);
        const deposit = user ? depositFor(roomAmount) : 0;
        const bid = uuid();
        const cancelled = !!user && rnd() < 0.12;
        run('INSERT INTO bookings (id, user_id, guest_name, room_id, start_at, end_at, guests, status, total_estimate, deposit, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          bid, user, user ? null : pick(['Anh Nam', 'Chị Hương', 'Nhóm sinh viên', 'Anh Dũng', 'Chị Mai', 'Nhóm đồng nghiệp']), room.id, iso(from), iso(to),
          int(2, room.capacity), cancelled ? 'cancelled' : 'completed', roomAmount, deposit, user ?? staff, iso(user ? from - int(3, 48) * HOUR : from));
        if (cancelled) { count.cancelled++; continue; }
        busy.push({ room: room.id, from, to });
        const sid = uuid();
        const lines = menu.filter(() => rnd() < 0.55).map((m) => ({ m, qty: m.price > 50000 ? int(1, 2) : int(2, 8) }));
        const total = roomAmount + lines.reduce((a, l) => a + l.m.price * l.qty, 0);
        const due = total - deposit;
        run("INSERT INTO stays (id, booking_id, room_id, staff_id, checkin_at, checkout_at, status, total_amount, deposit_paid, amount_due, refund_due, paid) VALUES (?,?,?,?,?,?,'completed',?,?,?,0,1)",
          sid, bid, room.id, staff, iso(from), iso(to), total, deposit, due);
        for (const { m, qty } of lines) {
          run('INSERT INTO stay_items (id, stay_id, menu_item_id, name, unit_price, unit_cost, qty, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
            uuid(), sid, m.id, m.name, m.price, m.cost, qty, staff, iso(from + 10 * 60000));
        }
        if (deposit) pay(bid, null, user, 'deposit', deposit, 'sandbox', user, from - 2 * HOUR);
        const method = rnd() < 0.55 ? 'cash' : 'transfer';
        pay(bid, sid, user, 'final', due, method, staff, to);
        if (method === 'cash') cash.set(staff, (cash.get(staff) ?? 0) + due);
        const points = user ? pointsEarned(total) : 0;
        if (points) run("INSERT INTO loyalty_ledger (id, user_id, delta, reason, stay_id, created_at) VALUES (?,?,?,'earn',?,?)", uuid(), user, points, sid, iso(to));
        count.stays++;
      }

      const spend = (category, amount, note) => {
        run('INSERT INTO expenses (id, spent_on, category, amount, note, created_at) VALUES (?,?,?,?,?,?)', uuid(), ymd(start), category, amount, note, iso(start + 9 * HOUR));
        count.expenses++;
      };
      const dom = Number(ymd(start).slice(8));
      if (dom === 1) spend('rent', 25000000, 'Tiền thuê mặt bằng');
      if (dom === 5) spend('salary', 32000000, 'Lương nhân viên');
      if (dom === 10) spend('utilities', int(60, 80) * 100000, 'Điện nước');
      if (weekday === 1) spend('supplies', int(12, 25) * 100000, 'Nhập đồ uống, đồ ăn');
      if (d % 17 === 3) spend('maintenance', int(5, 15) * 100000, 'Bảo trì loa, micro');

      if (d > 0) {
        for (const { id } of team) {
          const expected = cash.get(id) ?? 0;
          const counted = rnd() < 0.85 ? expected : Math.max(0, expected + pick([-50000, -20000, 10000]));
          run("INSERT INTO shifts (id, user_id, start_at, end_at, opened_at, closed_at, status, cash_expected, cash_counted) VALUES (?,?,?,?,?,?,'closed',?,?)",
            uuid(), id, iso(start + 9 * HOUR), iso(start + 23.75 * HOUR), iso(start + 9 * HOUR), iso(start + 23.75 * HOUR), expected, counted);
          count.shifts++;
        }
      }
    }
    return count;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Không tạo dữ liệu giả ở môi trường production.');
    process.exit(1);
  }
  const file = process.env.DB_FILE || 'musicbox.db';
  if (!existsSync(file)) {
    console.error(`Chưa có ${file}. Hãy chạy server một lần để tạo dữ liệu gốc.`);
    process.exit(1);
  }
  const db = openDb(file);
  const backup = `${file.replace(/\.db$/, '')}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  db.prepare('VACUUM INTO ?').run(backup); // bản sao nhất quán kể cả khi server đang chạy (WAL)
  console.log(`Đã sao lưu vào ${backup}`);
  const r = addHistory(db);
  console.log(r ? `Đã thêm ${r.stays} lượt hát, ${r.cancelled} đơn hủy, ${r.expenses} khoản chi, ${r.shifts} ca.` : 'Đã có dữ liệu lịch sử giả, bỏ qua.');
}
