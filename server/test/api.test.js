import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import https from 'node:https';
import net from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, ensureColumn } from '../src/db.js';
import { createApp } from '../src/app.js';
import { addSampleImages, seed, DEMO } from '../src/seed.js';
import { computeAmount } from '../src/pricing.js';
import { sha256 } from '../src/auth.js';
import { expireBookings, notify, sendReminders } from '../src/services.js';
import { addHistory } from '../scripts/demo-history.js';
import { runSecurityDemo } from '../scripts/security-demo.js';

let server, base, db;
const tok = {};

async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* không có body */ }
  return { status: res.status, body: json };
}

const login = async (c) => (await api('POST', '/auth/login', { body: c })).body.access_token;
const inMinutes = (m) => new Date(Date.now() + m * 60000).toISOString();

before(async () => {
  db = openDb(':memory:');
  seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  tok.manager = await login(DEMO.manager);
  tok.staff = await login(DEMO.staff);
  tok.customer = await login(DEMO.customer);
});
after(() => server.close());

test('đăng nhập sai bị từ chối, không có token bị 401', async () => {
  assert.equal((await api('POST', '/auth/login', { body: { email: DEMO.staff.email, password: 'sai-mat-khau' } })).status, 401);
  assert.equal((await api('GET', '/rooms')).status, 401);
  assert.equal((await api('GET', '/rooms', { token: 'abc.def.ghi' })).status, 401);
});

test('sai mật khẩu 5 lần thì bị khóa 15 phút, kể cả khi nhập đúng', async () => {
  const email = DEMO.customer.email;
  const bad = { email, password: 'sai-mat-khau' };
  for (let i = 1; i <= 4; i++) {
    const r = await api('POST', '/auth/login', { body: bad });
    assert.equal(r.status, 401);
    assert.match(r.body.error, new RegExp(`Còn ${5 - i} lần`));
  }
  const fifth = await api('POST', '/auth/login', { body: bad });
  assert.equal(fifth.status, 429);
  assert.match(fifth.body.error, /15 phút/);
  assert.equal((await api('POST', '/auth/login', { body: DEMO.customer })).status, 429); // đúng mật khẩu vẫn bị chặn
  // hết thời gian khóa thì đăng nhập lại được và bộ đếm được xóa
  db.prepare('UPDATE login_attempts SET locked_until = ? WHERE email = ?').run(new Date(Date.now() - 1000).toISOString(), email);
  assert.equal((await api('POST', '/auth/login', { body: DEMO.customer })).status, 200);
  assert.equal(db.prepare('SELECT 1 FROM login_attempts WHERE email = ?').get(email), undefined);
});

test('đăng ký khách mới, trùng email bị 409, mật khẩu yếu bị 400', async () => {
  const u = { full_name: 'Khách Mới', email: 'moi@musicbox.test', password: 'Matkhau123' };
  const r = await api('POST', '/auth/register', { body: u });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'customer');
  assert.ok(!('password_hash' in r.body.user));
  assert.equal((await api('POST', '/auth/register', { body: u })).status, 409);
  assert.equal((await api('POST', '/auth/register', { body: { ...u, email: 'x@y.test', password: '123' } })).status, 400);
});

test('refresh token đổi được access token mới, logout thu hồi', async () => {
  const l = await api('POST', '/auth/login', { body: DEMO.customer });
  const ref = await api('POST', '/auth/refresh', { body: { refresh_token: l.body.refresh_token } });
  assert.equal(ref.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: ref.body.access_token })).status, 200);
  await api('POST', '/auth/logout', { body: { refresh_token: l.body.refresh_token } });
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: l.body.refresh_token } })).status, 401);
});

test('phân quyền: khách không vào được khu nhân viên/quản lý', async () => {
  assert.equal((await api('GET', '/reports/summary', { token: tok.customer })).status, 403);
  assert.equal((await api('GET', '/users', { token: tok.staff })).status, 403);
  assert.equal((await api('GET', '/stays', { token: tok.customer })).status, 403);
  assert.equal((await api('GET', '/audit', { token: tok.staff })).status, 403);
  assert.equal((await api('GET', '/reports/summary', { token: tok.manager })).status, 200);
});

test('tính tiền: giờ cao điểm và cuối tuần cao hơn giờ thường', () => {
  const rules = [
    { start_hour: 18, end_hour: 24, multiplier: 1.25, weekend_only: 0 },
    { start_hour: 0, end_hour: 24, multiplier: 1.15, weekend_only: 1 },
  ];
  // Thứ Tư 2030-01-02: 10:00-11:00 giờ VN vs 19:00-20:00
  const vn = (s) => Date.parse(`${s}+07:00`);
  const normal = computeAmount(120000, vn('2030-01-02T10:00:00'), vn('2030-01-02T11:00:00'), rules);
  const peak = computeAmount(120000, vn('2030-01-02T19:00:00'), vn('2030-01-02T20:00:00'), rules);
  const sat = computeAmount(120000, vn('2030-01-05T10:00:00'), vn('2030-01-05T11:00:00'), rules);
  assert.equal(normal, 120000);
  assert.equal(peak, 150000);
  assert.equal(sat, 138000);
});

test('luồng đầy đủ: đặt phòng → cọc → check-in → check-out → thanh toán → báo cáo', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const room = rooms.find((r) => r.code === 'S01');

  const start = inMinutes(10);
  const end = inMinutes(10 + 120);
  const av = await api('GET', `/rooms/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`, { token: tok.customer });
  assert.equal(av.status, 200);
  assert.ok(av.body.rooms.find((r) => r.code === 'S01').available);

  const created = await api('POST', '/bookings', { token: tok.customer, body: { room_id: room.id, start_at: start, end_at: end, guests: 4 } });
  assert.equal(created.status, 201);
  const booking = created.body.booking;
  assert.equal(booking.status, 'pending');
  assert.ok(booking.deposit > 0 && booking.deposit < booking.total_estimate);

  // trùng giờ → 409
  const clash = await api('POST', '/bookings', { token: tok.manager, body: { room_id: room.id, start_at: start, end_at: end, guest_name: 'Khách gọi điện' } });
  assert.equal(clash.status, 409);

  // chưa cọc thì chưa check-in được
  assert.equal((await api('POST', `/stays/check-in/${booking.id}`, { token: tok.staff })).status, 409);

  // khách không được chọn phương thức tiền mặt
  assert.equal((await api('POST', `/bookings/${booking.id}/pay-deposit`, { token: tok.customer, body: { method: 'cash' } })).status, 403);
  const paid = await api('POST', `/bookings/${booking.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.booking.status, 'confirmed');

  const ci = await api('POST', `/stays/check-in/${booking.id}`, { token: tok.staff });
  assert.equal(ci.status, 201);
  const stayId = ci.body.stay.id;

  const board = (await api('GET', '/rooms/board', { token: tok.staff })).body.rooms.find((r) => r.code === 'S01');
  assert.equal(board.status, 'occupied');

  const ext = await api('POST', `/stays/${stayId}/extend`, { token: tok.staff, body: { minutes: 30 } });
  assert.equal(ext.status, 200);

  const co = await api('POST', `/stays/${stayId}/check-out`, { token: tok.staff });
  assert.equal(co.status, 200);
  const stay = co.body.stay;
  assert.equal(stay.status, 'completed');
  assert.ok(stay.total_amount >= 180000); // tối thiểu 1 giờ
  assert.equal(stay.deposit_paid, booking.deposit);
  assert.equal(stay.amount_due, Math.max(stay.total_amount - booking.deposit, 0));

  const pay = await api('POST', `/stays/${stayId}/pay`, { token: tok.staff, body: { method: 'cash' } });
  assert.equal(pay.status, 200);
  assert.equal(pay.body.stay.paid, 1);
  assert.equal((await api('POST', `/stays/${stayId}/pay`, { token: tok.staff, body: {} })).status, 409);

  // phòng chuyển sang "đang dọn", nhân viên đặt lại sẵn sàng
  const after1 = (await api('GET', '/rooms/board', { token: tok.staff })).body.rooms.find((r) => r.code === 'S01');
  assert.equal(after1.status, 'cleaning');
  assert.equal((await api('PATCH', `/rooms/${room.id}/status`, { token: tok.staff, body: { status: 'available' } })).status, 200);

  // doanh thu = cọc + phần còn lại
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const rev = await api('GET', `/reports/revenue?from=${today}&to=${today}`, { token: tok.manager });
  assert.equal(rev.status, 200);
  assert.equal(rev.body.total_net, stay.total_amount);

  // audit log ghi lại các thao tác
  const logs = (await api('GET', '/audit?limit=200', { token: tok.manager })).body.logs.map((l) => l.action);
  for (const a of ['booking.create', 'payment.deposit', 'stay.check_in', 'stay.check_out', 'stay.pay']) {
    assert.ok(logs.includes(a), `thiếu log ${a}`);
  }
});

test('IDOR: khách khác không xem/hủy được đơn của người khác', async () => {
  const other = await api('POST', '/auth/register', { body: { full_name: 'Người Khác', email: 'khac@musicbox.test', password: 'Matkhau123' } });
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const room = rooms.find((r) => r.code === 'M01');
  const b = (await api('POST', '/bookings', {
    token: tok.customer,
    body: { room_id: room.id, start_at: inMinutes(60 * 24), end_at: inMinutes(60 * 26), guests: 2 },
  })).body.booking;

  assert.equal((await api('GET', `/bookings/${b.id}`, { token: other.body.access_token })).status, 404);
  assert.equal((await api('POST', `/bookings/${b.id}/cancel`, { token: other.body.access_token })).status, 404);
  const list = (await api('GET', '/bookings', { token: other.body.access_token })).body.bookings;
  assert.equal(list.length, 0);
  assert.equal((await api('GET', `/bookings/${b.id}`, { token: tok.customer })).status, 200);
});

test('hủy đơn: hủy sớm được hoàn cọc, hủy sát giờ mất cọc', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const mk = async (code, offsetMin) => {
    const room = rooms.find((r) => r.code === code);
    const b = (await api('POST', '/bookings', {
      token: tok.customer,
      body: { room_id: room.id, start_at: inMinutes(offsetMin), end_at: inMinutes(offsetMin + 60), guests: 2 },
    })).body.booking;
    await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
    return b;
  };
  const early = await mk('M02', 60 * 30);
  const late = await mk('M03', 30);
  const c1 = await api('POST', `/bookings/${early.id}/cancel`, { token: tok.customer, body: {} });
  assert.equal(c1.body.refunded, early.deposit);
  const c2 = await api('POST', `/bookings/${late.id}/cancel`, { token: tok.customer, body: {} });
  assert.equal(c2.body.refunded, 0);
  // đã hủy thì không hủy lại được
  assert.equal((await api('POST', `/bookings/${early.id}/cancel`, { token: tok.customer, body: {} })).status, 409);
});

test('hoàn tiền thủ công không hoàn lại khoản cọc đã hoàn khi hủy đơn', async () => {
  const room = (await api('GET', '/rooms', { token: tok.customer })).body.rooms.find((r) => r.code === 'M01');
  const b = (await api('POST', '/bookings', {
    token: tok.customer,
    body: { room_id: room.id, start_at: inMinutes(60 * 40), end_at: inMinutes(60 * 41), guests: 2 },
  })).body.booking;
  await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  assert.equal((await api('POST', `/bookings/${b.id}/cancel`, { token: tok.customer, body: {} })).body.refunded, b.deposit);
  const dep = db.prepare("SELECT id FROM payments WHERE booking_id = ? AND kind = 'deposit'").get(b.id);
  const r = await api('POST', `/payments/${dep.id}/refund`, { token: tok.manager, body: { password: DEMO.manager.password, reason: 'Hoàn lần hai' } });
  assert.equal(r.status, 409);
  const refunds = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE booking_id = ? AND kind = 'refund'").get(b.id).n;
  assert.equal(refunds, 1);
});

test('khách vãng lai: mở phòng ngay, đổi phòng, check-out', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.staff })).body.rooms;
  const a = rooms.find((r) => r.code === 'V01');
  const b = rooms.find((r) => r.code === 'V02');
  const w = await api('POST', '/stays/walk-in', { token: tok.staff, body: { room_id: a.id, planned_minutes: 90, guest_name: 'Khách vãng lai', guests: 6 } });
  assert.equal(w.status, 201);
  // phòng đang có khách không mở lại được
  assert.equal((await api('POST', '/stays/walk-in', { token: tok.staff, body: { room_id: a.id, guest_name: 'X' } })).status, 409);
  const moved = await api('POST', `/stays/${w.body.stay.id}/change-room`, { token: tok.staff, body: { room_id: b.id } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.stay.room_code, 'V02');
  const co = await api('POST', `/stays/${w.body.stay.id}/check-out`, { token: tok.staff });
  assert.equal(co.status, 200);
  assert.equal(co.body.stay.deposit_paid, 0);
  assert.equal(co.body.stay.amount_due, co.body.stay.total_amount);
});

test('ca làm: mở ca, thu tiền, đóng ca có tổng kết', async () => {
  assert.equal((await api('POST', '/shifts/close', { token: tok.staff, body: {} })).status, 409);
  assert.equal((await api('POST', '/shifts/open', { token: tok.staff })).status, 201);
  assert.equal((await api('POST', '/shifts/open', { token: tok.staff })).status, 409);
  const closed = await api('POST', '/shifts/close', { token: tok.staff, body: { cash_counted: 0 } });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.shift.status, 'closed');
  assert.ok('collected_total' in closed.body.summary);
});

test('quản lý: tạo nhân viên, khóa tài khoản thì không đăng nhập được; hoàn tiền thủ công', async () => {
  const created = await api('POST', '/users', {
    token: tok.manager,
    body: { full_name: 'NV Mới', email: 'nv2@musicbox.test', password: 'Nhanvien123', role: 'staff', confirm_password: DEMO.manager.password },
  });
  assert.equal(created.status, 201);
  assert.ok(await login({ email: 'nv2@musicbox.test', password: 'Nhanvien123' }));
  assert.equal((await api('PATCH', `/users/${created.body.id}`, { token: tok.manager, body: { active: false, confirm_password: DEMO.manager.password } })).status, 200);
  assert.equal((await api('POST', '/auth/login', { body: { email: 'nv2@musicbox.test', password: 'Nhanvien123' } })).status, 401);

  const payments = (await api('GET', '/payments', { token: tok.manager })).body.payments;
  const deposit = payments.find(
    (p) => p.kind === 'deposit' && !payments.some((q) => q.kind === 'refund' && q.booking_id === p.booking_id),
  );
  assert.equal((await api('POST', `/payments/${deposit.id}/refund`, { token: tok.staff, body: { reason: 'thử' } })).status, 403);
  assert.equal((await api('POST', `/payments/${deposit.id}/refund`, { token: tok.manager, body: { password: DEMO.manager.password, reason: 'Khách khiếu nại' } })).status, 201);
  assert.equal((await api('POST', `/payments/${deposit.id}/refund`, { token: tok.manager, body: { password: DEMO.manager.password, reason: 'Khách khiếu nại' } })).status, 409);
});

test('dữ liệu sai: id không phải uuid, JSON hỏng, thời gian quá khứ', async () => {
  assert.equal((await api('POST', '/bookings', { token: tok.customer, body: { room_id: 'abc', start_at: inMinutes(60), end_at: inMinutes(120) } })).status, 400);
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  assert.equal((await api('POST', '/bookings', { token: tok.customer, body: { room_id: rooms[0].id, start_at: inMinutes(-600), end_at: inMinutes(-500) } })).status, 400);
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{hỏng' });
  assert.equal(res.status, 400);
});

test('giới hạn theo IP: quá nhiều lần sai thì bị 429 và không khóa hộ email nạn nhân', async () => {
  db.prepare('DELETE FROM login_ip_attempts').run();
  const victim = DEMO.staff.email;
  const failsOf = () => db.prepare('SELECT fails FROM login_attempts WHERE email = ?').get(victim)?.fails;
  const before = failsOf();
  let last;
  for (let i = 0; i < 20; i++) {
    last = await api('POST', '/auth/login', { body: { email: `ghost${i}@musicbox.test`, password: 'sai-mat-khau' } });
    assert.equal(last.status, 401);
  }
  last = await api('POST', '/auth/login', { body: { email: victim, password: 'sai-mat-khau' } });
  assert.equal(last.status, 429);
  assert.equal(failsOf(), before);
  // đăng ký dò email cũng bị chặn khi IP đã vượt ngưỡng
  assert.equal((await api('POST', '/auth/register', { body: { full_name: 'A B', email: victim, password: 'Matkhau123' } })).status, 429);
  db.prepare('DELETE FROM login_ip_attempts').run();
});

test('production thiếu JWT_SECRET thì server không khởi động', () => {
  const r = spawnSync(process.execPath, ['src/index.js'], {
    env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: '', DB_FILE: ':memory:' },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /JWT_SECRET/);
});

test('có header an toàn cơ bản và không bật CORS mặc định', async () => {
  const res = await fetch(base + '/auth/me');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('nhân viên đặt hộ với user_id không tồn tại hoặc không phải khách thì 400', async () => {
  const room = (await api('GET', '/rooms', { token: tok.staff })).body.rooms.find((r) => r.code === 'M02');
  const base_ = { room_id: room.id, start_at: inMinutes(60 * 60), end_at: inMinutes(60 * 61), guests: 2 };
  const ghost = await api('POST', '/bookings', { token: tok.staff, body: { ...base_, user_id: crypto.randomUUID() } });
  assert.equal(ghost.status, 400);
  const staffId = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.staff.email).id;
  assert.equal((await api('POST', '/bookings', { token: tok.staff, body: { ...base_, user_id: staffId } })).status, 400);
});

test('refresh token xoay vòng: dùng lại token cũ thì 401 và thu hồi mọi phiên của user', async () => {
  const l = (await api('POST', '/auth/login', { body: DEMO.customer })).body;
  const r1 = await api('POST', '/auth/refresh', { body: { refresh_token: l.refresh_token } });
  assert.equal(r1.status, 200);
  assert.notEqual(r1.body.refresh_token, l.refresh_token);
  const r2 = await api('POST', '/auth/refresh', { body: { refresh_token: r1.body.refresh_token } });
  assert.equal(r2.status, 200); // token mới dùng được
  // token đầu tiên đã xoay, dùng lại bị từ chối và kéo theo mọi token còn lại của user
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: l.refresh_token } })).status, 401);
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: r2.body.refresh_token } })).status, 401);
});

test('hoàn tiền thủ công: hủy sát giờ (mất cọc) thì quản lý hoàn được đúng một lần', async () => {
  const room = (await api('GET', '/rooms', { token: tok.customer })).body.rooms.find((r) => r.code === 'M03');
  const b = (await api('POST', '/bookings', {
    token: tok.customer,
    body: { room_id: room.id, start_at: inMinutes(45), end_at: inMinutes(105), guests: 2 },
  })).body.booking;
  await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  assert.equal((await api('POST', `/bookings/${b.id}/cancel`, { token: tok.customer, body: {} })).body.refunded, 0);
  const dep = db.prepare("SELECT id, amount FROM payments WHERE booking_id = ? AND kind = 'deposit'").get(b.id);
  assert.equal((await api('POST', `/payments/${dep.id}/refund`, { token: tok.manager, body: { password: DEMO.manager.password, reason: 'Ngoại lệ' } })).status, 201);
  const total = db.prepare("SELECT SUM(amount) AS s FROM payments WHERE booking_id = ? AND kind = 'refund'").get(b.id).s;
  assert.equal(total, dep.amount);
  assert.equal((await api('POST', `/payments/${dep.id}/refund`, { token: tok.manager, body: { password: DEMO.manager.password, reason: 'Lần hai' } })).status, 409);
  // không hoàn một khoản hoàn tiền
  const rf = db.prepare("SELECT id FROM payments WHERE booking_id = ? AND kind = 'refund'").get(b.id);
  assert.equal((await api('POST', `/payments/${rf.id}/refund`, { token: tok.manager, body: { password: DEMO.manager.password, reason: 'Hoàn khoản hoàn' } })).status, 409);
});

test('giới hạn IP: hết cửa sổ thì được thử lại, và IP bị chặn thì đúng mật khẩu cũng bị từ chối', async () => {
  db.prepare('DELETE FROM login_ip_attempts').run();
  await api('POST', '/auth/login', { body: { email: 'ghost@musicbox.test', password: 'x' } }); // để biết server thấy IP nào
  const ip = db.prepare('SELECT ip FROM login_ip_attempts').get().ip;
  db.prepare('UPDATE login_ip_attempts SET fails = 20, window_start = ? WHERE ip = ?').run(new Date().toISOString(), ip);
  assert.equal((await api('POST', '/auth/login', { body: DEMO.manager })).status, 429);
  db.prepare('UPDATE login_ip_attempts SET window_start = ? WHERE ip = ?').run(new Date(Date.now() - 16 * 60000).toISOString(), ip);
  assert.equal((await api('POST', '/auth/login', { body: DEMO.manager })).status, 200);
  // lần thất bại đầu tiên sau khi hết cửa sổ mở cửa sổ mới, đếm lại từ 1
  await api('POST', '/auth/login', { body: { email: 'ghost@musicbox.test', password: 'x' } });
  assert.equal(db.prepare('SELECT fails FROM login_ip_attempts WHERE ip = ?').get(ip).fails, 1);
  db.prepare('DELETE FROM login_ip_attempts').run();
});

test('refresh token: hết hạn thì 401, đổi mật khẩu thu hồi mọi token, logout rồi dùng lại thì thu hồi cả phiên khác', async () => {
  const reg = await api('POST', '/auth/register', { body: { full_name: 'Người Thử', email: 'rot@musicbox.test', password: 'Matkhau123' } });
  assert.equal(reg.status, 201);
  const sessionA = reg.body;
  const sessionB = (await api('POST', '/auth/login', { body: { email: 'rot@musicbox.test', password: 'Matkhau123' } })).body;

  // hết hạn
  db.prepare('UPDATE refresh_tokens SET expires_at = ? WHERE token_hash = ?').run(
    new Date(Date.now() - 1000).toISOString(),
    sha256(sessionA.refresh_token),
  );
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: sessionA.refresh_token } })).status, 401);
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: 'khong-ton-tai-0123456789' } })).status, 401);

  // logout rồi dùng lại token đã logout: coi như bị đánh cắp, phiên B cũng bị thu hồi
  const sessionC = (await api('POST', '/auth/login', { body: { email: 'rot@musicbox.test', password: 'Matkhau123' } })).body;
  await api('POST', '/auth/logout', { body: { refresh_token: sessionC.refresh_token } });
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: sessionC.refresh_token } })).status, 401);
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: sessionB.refresh_token } })).status, 401);

  // đổi mật khẩu thu hồi mọi refresh token
  const fresh = (await api('POST', '/auth/login', { body: { email: 'rot@musicbox.test', password: 'Matkhau123' } })).body;
  const cp = await api('POST', '/auth/change-password', {
    token: fresh.access_token,
    body: { old_password: 'Matkhau123', new_password: 'Matkhau456' },
  });
  assert.equal(cp.status, 200);
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: fresh.refresh_token } })).status, 401);
  assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action = 'auth.refresh_reuse'").get());
});

test('bảng refresh_tokens: mỗi lần xoay vòng chỉ để lại đúng một token còn hiệu lực', async () => {
  const l = (await api('POST', '/auth/login', { body: DEMO.manager })).body;
  const userId = l.user.id;
  const active = () => db.prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ? AND revoked = 0 AND expires_at > ?').get(userId, new Date().toISOString()).n;
  db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?').run(userId);
  const l2 = (await api('POST', '/auth/login', { body: DEMO.manager })).body;
  assert.equal(active(), 1);
  let token = l2.refresh_token;
  for (let i = 0; i < 3; i++) {
    const r = await api('POST', '/auth/refresh', { body: { refresh_token: token } });
    assert.equal(r.status, 200);
    token = r.body.refresh_token;
    assert.equal(active(), 1);
  }
});

test('dọn đơn quá hạn: pending hết giữ chỗ bị hủy, confirmed no-show bị hủy và mất cọc', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const mk = async (code, offsetMin, pay) => {
    const room = rooms.find((r) => r.code === code);
    const b = (await api('POST', '/bookings', {
      token: tok.customer,
      body: { room_id: room.id, start_at: inMinutes(offsetMin), end_at: inMinutes(offsetMin + 60), guests: 2 },
    })).body.booking;
    if (pay) await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
    return b;
  };
  const stale = await mk('M01', 60 * 100, false); // chờ cọc
  const fresh = await mk('M02', 60 * 100, false); // vừa tạo, còn trong thời gian giữ chỗ
  const noShow = await mk('M03', 60 * 101, true); // đã cọc
  const upcoming = await mk('V01', 60 * 100, true); // đã cọc, chưa tới giờ
  const status = (id) => db.prepare('SELECT status FROM bookings WHERE id = ?').get(id).status;
  db.prepare('UPDATE bookings SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 16 * 60000).toISOString(), stale.id);
  db.prepare('UPDATE bookings SET start_at = ?, end_at = ? WHERE id = ?').run(
    new Date(Date.now() - 31 * 60000).toISOString(), new Date(Date.now() + 29 * 60000).toISOString(), noShow.id,
  );
  const r = expireBookings(db);
  assert.deepEqual(r, { expired: 1, noShow: 1 });
  assert.equal(status(stale.id), 'cancelled');
  assert.equal(status(noShow.id), 'cancelled');
  assert.equal(status(fresh.id), 'pending');
  assert.equal(status(upcoming.id), 'confirmed');
  // no-show mất cọc: không có khoản hoàn nào, và quá hạn thì không trả cọc muộn được nữa
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM payments WHERE booking_id = ? AND kind = 'refund'").get(noShow.id).n, 0);
  assert.equal((await api('POST', `/bookings/${stale.id}/pay-deposit`, { token: tok.customer, body: {} })).status, 409);
  assert.equal((await api('POST', `/stays/check-in/${noShow.id}`, { token: tok.staff })).status, 409);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action IN ('booking.expire','booking.no_show')").get().n, 2);
  assert.deepEqual(expireBookings(db), { expired: 0, noShow: 0 }); // chạy lại không đổi gì
});

test('xác nhận lại mật khẩu cho thao tác nhạy cảm: thiếu/sai thì 403 và không thực hiện', async () => {
  const sensitive = async (path, method, body) => ({
    none: (await api(method, path, { token: tok.manager, body })).status,
    wrong: (await api(method, path, { token: tok.manager, body: { ...body, confirm_password: 'sai-mat-khau', password: 'sai-mat-khau' } })).status,
  });
  // tạo tài khoản
  const create = await sensitive('/users', 'POST', { full_name: 'NV Ba', email: 'nv3@musicbox.test', password: 'Nhanvien123', role: 'staff' });
  assert.deepEqual(create, { none: 403, wrong: 403 });
  assert.equal(db.prepare('SELECT 1 FROM users WHERE email = ?').get('nv3@musicbox.test'), undefined);
  // đổi vai trò / khóa tài khoản
  const staffId = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.staff.email).id;
  assert.deepEqual(await sensitive(`/users/${staffId}`, 'PATCH', { role: 'manager' }), { none: 403, wrong: 403 });
  assert.deepEqual(await sensitive(`/users/${staffId}`, 'PATCH', { active: false }), { none: 403, wrong: 403 });
  assert.equal(db.prepare('SELECT role, active FROM users WHERE id = ?').get(staffId).role, 'staff');
  // sửa họ tên không phải thao tác nhạy cảm nên không cần mật khẩu
  assert.equal((await api('PATCH', `/users/${staffId}`, { token: tok.manager, body: { full_name: 'Nhân Viên Một' } })).status, 200);
  // hoàn tiền thủ công
  const dep = db.prepare("SELECT id FROM payments WHERE kind = 'deposit' ORDER BY created_at DESC").get();
  assert.deepEqual(await sensitive(`/payments/${dep.id}/refund`, 'POST', { reason: 'Thử nghiệm' }), { none: 403, wrong: 403 });
  // hủy ép hoàn cọc của quản lý
  const room = (await api('GET', '/rooms', { token: tok.customer })).body.rooms.find((r) => r.code === 'V02');
  const b = (await api('POST', '/bookings', {
    token: tok.customer, body: { room_id: room.id, start_at: inMinutes(60 * 120), end_at: inMinutes(60 * 121), guests: 2 },
  })).body.booking;
  await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  assert.deepEqual(await sensitive(`/bookings/${b.id}/cancel`, 'POST', { force_refund: true }), { none: 403, wrong: 403 });
  assert.equal(db.prepare('SELECT status FROM bookings WHERE id = ?').get(b.id).status, 'confirmed');
  // hủy thường không cần mật khẩu
  assert.equal((await api('POST', `/bookings/${b.id}/cancel`, { token: tok.manager, body: {} })).status, 200);
  // mật khẩu đúng thì hoàn thành công, và mật khẩu không bị ghi vào audit log
  const ok = await api('PATCH', `/users/${staffId}`, { token: tok.manager, body: { active: true, confirm_password: DEMO.manager.password } });
  assert.equal(ok.status, 200);
  const detail = db.prepare("SELECT detail FROM audit_logs WHERE action = 'user.update' ORDER BY created_at DESC").get().detail;
  assert.ok(!detail.includes(DEMO.manager.password) && !detail.includes('confirm_password'));
  // sai mật khẩu bị tính vào giới hạn IP
  assert.ok(db.prepare('SELECT SUM(fails) AS n FROM login_ip_attempts').get().n >= 8);
  db.prepare('DELETE FROM login_ip_attempts').run();
});

test('production không có HTTPS (TLS hoặc proxy) thì không khởi động', () => {
  const env = { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32), DB_FILE: ':memory:' };
  delete env.TLS_KEY; delete env.TLS_CERT; delete env.TRUST_PROXY;
  const r = spawnSync(process.execPath, ['src/index.js'], { env, encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /HTTPS/);
});

test('server chạy TLS thật: https phục vụ được, trả HSTS, từ chối kết nối không tin cậy', async (t) => {
  if (spawnSync('openssl', ['version']).status !== 0) return t.skip('không có openssl');
  const dir = mkdtempSync(join(tmpdir(), 'mb-tls-'));
  const key = join(dir, 'k.pem');
  const crt = join(dir, 'c.pem');
  const gen = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '1',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1']);
  assert.equal(gen.status, 0);
  const port = await new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
  const child = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'y'.repeat(32), DB_FILE: ':memory:', PORT: String(port), TLS_KEY: key, TLS_CERT: crt },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { child.kill(); rmSync(dir, { recursive: true, force: true }); });
  await new Promise((res, rej) => {
    child.stdout.on('data', (d) => /https:\/\//.test(String(d)) && res());
    child.stderr.on('data', (d) => rej(new Error(String(d))));
    child.once('exit', (c) => rej(new Error(`thoát sớm: ${c}`)));
  });
  const get = (opts) => new Promise((res, rej) => {
    https.get({ host: '127.0.0.1', port, path: '/health', ...opts }, (r) => {
      let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: b }));
    }).on('error', rej);
  });
  const ok = await get({ ca: readFileSync(crt), servername: 'localhost' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers['strict-transport-security'], /max-age=/);
  // không có CA tin cậy (như điện thoại gặp chứng chỉ giả) thì bắt tay TLS thất bại
  await assert.rejects(get({ servername: 'localhost' }), /self[- ]signed|unable to verify/i);
  // HTTP thuần vào cổng TLS không đọc được gì
  await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));
});

test('gọi món: tồn kho, hủy món hoàn kho, hóa đơn gộp tiền giờ + món, khóa sau check-out', async () => {
  const menu = (await api('GET', '/menu', { token: tok.staff })).body.items;
  const beer = menu.find((i) => i.name.startsWith('Bia'));
  const fruit = menu.find((i) => i.stock === null);
  const rooms = (await api('GET', '/rooms', { token: tok.staff })).body.rooms;
  const stay = (await api('POST', '/stays/walk-in', {
    token: tok.staff, body: { room_id: rooms.find((r) => r.code === 'S01').id, planned_minutes: 60, guest_name: 'Khách gọi món', guests: 4 },
  })).body.stay;
  const sid = stay.id;
  const stockOf = (id) => db.prepare('SELECT stock FROM menu_items WHERE id = ?').get(id).stock;
  db.prepare('UPDATE menu_items SET stock = 5 WHERE id = ?').run(beer.id); // kho nhỏ để thử hết hàng (qty tối đa 99)
  const beer0 = stockOf(beer.id);

  // gọi món: dòng giữ đơn giá tại thời điểm gọi, trừ kho
  const a1 = await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: beer.id, qty: 3 } });
  assert.equal(a1.status, 201);
  assert.equal(a1.body.stay.items_total, beer.price * 3);
  assert.equal(stockOf(beer.id), beer0 - 3);
  await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: fruit.id } }); // qty mặc định 1, không theo dõi kho
  assert.equal(stockOf(fruit.id), null);
  // đổi giá thực đơn không làm đổi dòng đã gọi
  assert.equal((await api('PATCH', `/menu/${beer.id}`, { token: tok.manager, body: { price: beer.price + 5000 } })).status, 200);
  assert.equal((await api('GET', `/stays/${sid}`, { token: tok.staff })).body.stay.items_total, beer.price * 3 + fruit.price);
  await api('PATCH', `/menu/${beer.id}`, { token: tok.manager, body: { price: beer.price } });

  // hết hàng, dữ liệu sai
  assert.equal((await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: beer.id, qty: beer0 } })).status, 409);
  assert.equal(stockOf(beer.id), beer0 - 3); // thất bại không trừ kho
  assert.equal((await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: beer.id, qty: 0 } })).status, 400);
  assert.equal((await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: crypto.randomUUID() } })).status, 404);

  // hủy một dòng: hoàn kho, không tính tiền, không hủy hai lần
  const line = (await api('GET', `/stays/${sid}`, { token: tok.staff })).body.stay.items.find((i) => i.name.startsWith('Bia'));
  const v = await api('DELETE', `/stays/${sid}/items/${line.id}`, { token: tok.staff });
  assert.equal(v.status, 200);
  assert.equal(v.body.stay.items_total, fruit.price);
  assert.equal(stockOf(beer.id), beer0);
  assert.equal((await api('DELETE', `/stays/${sid}/items/${line.id}`, { token: tok.staff })).status, 409);

  // món ngừng bán thì không gọi được
  await api('PATCH', `/menu/${fruit.id}`, { token: tok.manager, body: { active: false } });
  assert.equal((await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: fruit.id } })).status, 404);
  await api('PATCH', `/menu/${fruit.id}`, { token: tok.manager, body: { active: true } });

  // check-out: tổng = tiền giờ + món còn hiệu lực
  await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: beer.id, qty: 2 } });
  const co = (await api('POST', `/stays/${sid}/check-out`, { token: tok.staff })).body.stay;
  const itemsTotal = fruit.price + beer.price * 2;
  assert.equal(co.items_total, itemsTotal);
  assert.ok(co.total_amount > itemsTotal); // còn tiền giờ (tối thiểu 1 giờ)
  assert.equal(co.amount_due, co.total_amount); // khách vãng lai không có cọc
  const room = co.total_amount - itemsTotal;
  assert.equal(room, computeAmount(co.price_per_hour, Date.parse(co.checkin_at), Date.parse(co.checkin_at) + 60 * 60000, db.prepare('SELECT * FROM price_rules').all()));
  // sau check-out không gọi thêm hay hủy món
  assert.equal((await api('POST', `/stays/${sid}/items`, { token: tok.staff, body: { menu_item_id: beer.id } })).status, 409);
  assert.equal((await api('DELETE', `/stays/${sid}/items/${co.items[0].id}`, { token: tok.staff })).status, 409);
  // thu tiền theo tổng gộp
  await api('POST', `/stays/${sid}/pay`, { token: tok.staff, body: { method: 'cash' } });
  assert.equal(db.prepare("SELECT amount FROM payments WHERE stay_id = ? AND kind = 'final'").get(sid).amount, co.total_amount);
});

test('thực đơn: chỉ quản lý chỉnh sửa; khách không xem; dữ liệu sai bị từ chối', async () => {
  const item = { name: 'Cà phê', price: 30000, category: 'drink', stock: 10 };
  assert.equal((await api('POST', '/menu', { token: tok.staff, body: item })).status, 403);
  assert.equal((await api('GET', '/menu', { token: tok.customer })).status, 403);
  assert.equal((await api('POST', '/menu', { token: tok.manager, body: { ...item, price: -1 } })).status, 400);
  assert.equal((await api('POST', '/menu', { token: tok.manager, body: { ...item, stock: 1.5 } })).status, 400);
  const created = await api('POST', '/menu', { token: tok.manager, body: item });
  assert.equal(created.status, 201);
  assert.equal((await api('PATCH', `/menu/${created.body.id}`, { token: tok.staff, body: { price: 1 } })).status, 403);
  assert.equal((await api('PATCH', `/menu/${crypto.randomUUID()}`, { token: tok.manager, body: { price: 1 } })).status, 404);
  assert.equal((await api('PATCH', `/menu/${created.body.id}`, { token: tok.manager, body: { stock: null } })).status, 200);
  assert.equal(db.prepare('SELECT stock FROM menu_items WHERE id = ?').get(created.body.id).stock, null);
});

test('ensureColumn: thêm cột vào bảng cũ, giữ dữ liệu, chạy lại không lỗi', () => {
  const d = openDb(':memory:');
  d.exec('CREATE TABLE legacy (id TEXT PRIMARY KEY, a TEXT); INSERT INTO legacy VALUES (\'1\', \'x\')');
  ensureColumn(d, 'legacy', 'b', 'INTEGER NOT NULL DEFAULT 7');
  ensureColumn(d, 'legacy', 'b', 'INTEGER NOT NULL DEFAULT 7');
  assert.deepEqual({ ...d.prepare('SELECT * FROM legacy').get() }, { id: '1', a: 'x', b: 7 });
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('legacy')").get().n, 3);
});

test('giá ngày lễ: đúng ngày (UTC+7), lặp hằng năm, lấy hệ số lớn nhất', () => {
  const price = 120000;
  const hol = (date, multiplier) => ({ date, multiplier, start_hour: 0, end_hour: 24, weekend_only: 0 });
  const t = (iso) => Date.parse(iso);
  // 23:45 ngày 1/9 (giờ VN) chưa phải lễ, 00:00 ngày 2/9 là lễ: 1 bước ×1 + 1 bước ×1.3
  const edge = computeAmount(price, t('2026-09-01T16:45:00Z'), t('2026-09-01T17:15:00Z'), [hol('09-02', 1.3)]);
  assert.equal(edge, 69000);
  // lặp hằng năm và đúng một ngày cụ thể
  const one = (start, rules) => computeAmount(price, t(start), t(start) + 3600000, rules);
  const base = one('2027-09-02T03:00:00Z', []);
  assert.equal(one('2027-09-02T03:00:00Z', [hol('09-02', 1.3)]), 156000);
  assert.equal(one('2027-09-02T03:00:00Z', [hol('2026-09-02', 1.3)]), base); // ngày cụ thể năm khác thì không áp
  assert.equal(one('2027-09-03T03:00:00Z', [hol('09-02', 1.3)]), base);
  // trùng giờ cao điểm 1.25 (18-24) và cuối tuần 1.15: lấy lớn nhất, không nhân dồn
  const peak = { start_hour: 18, end_hour: 24, multiplier: 1.25, weekend_only: 0 };
  const wk = { start_hour: 0, end_hour: 24, multiplier: 1.15, weekend_only: 1 };
  assert.equal(one('2026-09-02T13:00:00Z', [peak, wk, hol('09-02', 1.3)]), 156000); // 20:00 VN, thứ Tư
  assert.equal(one('2026-09-02T13:00:00Z', [peak, wk, hol('09-02', 1.1)]), 150000); // lễ nhỏ hơn cao điểm
});

test('ngày lễ: quyền, kiểm tra ngày hợp lệ, trùng, và ảnh hưởng giá ước tính', async () => {
  const body = { date: '07-04', name: 'Lễ thử', multiplier: 3 };
  assert.equal((await api('POST', '/rooms/holidays', { token: tok.staff, body })).status, 403);
  assert.equal((await api('GET', '/rooms/holidays', { token: tok.customer })).status, 200);
  assert.equal((await api('POST', '/rooms/holidays', { token: tok.manager, body: { ...body, date: '02-30' } })).status, 400);
  assert.equal((await api('POST', '/rooms/holidays', { token: tok.manager, body: { ...body, date: '2026-13-01' } })).status, 400);
  assert.equal((await api('POST', '/rooms/holidays', { token: tok.manager, body: { ...body, multiplier: 6 } })).status, 400);
  assert.equal((await api('POST', '/rooms/holidays', { token: tok.manager, body: { ...body, date: '02-29' } })).status, 201); // lặp hằng năm: chấp nhận 29/2
  // giá ước tính tăng khi ngày đó là lễ
  const day = new Date(Date.now() + 7 * 3600000 + 200 * 86400000).toISOString().slice(0, 10);
  const slot = { start: `${day}T10:00:00+07:00`, end: `${day}T12:00:00+07:00` };
  const est = async () => (await api('GET', `/rooms/availability?start=${encodeURIComponent(slot.start)}&end=${encodeURIComponent(slot.end)}`, { token: tok.customer })).body.rooms[0].price_estimate;
  const before = await est();
  const created = await api('POST', '/rooms/holidays', { token: tok.manager, body: { date: day, name: 'Lễ giá cao', multiplier: 3 } });
  assert.equal(created.status, 201);
  assert.equal((await api('POST', '/rooms/holidays', { token: tok.manager, body: { date: day, name: 'Trùng', multiplier: 2 } })).status, 409);
  assert.ok((await est()) > before);
  assert.equal((await api('DELETE', `/rooms/holidays/${created.body.id}`, { token: tok.manager })).status, 200);
  assert.equal(await est(), before);
  assert.equal((await api('DELETE', `/rooms/holidays/${created.body.id}`, { token: tok.manager })).status, 404);
});

test('đệm dọn phòng 15 phút: đặt sát giờ bị chặn, đủ đệm thì được; gia hạn và lịch tuân theo đệm', async () => {
  const room = (await api('GET', '/rooms', { token: tok.customer })).body.rooms.find((r) => r.code === 'S02');
  const T = 60 * 150; // xa hiện tại để không đụng test khác
  const t0 = Date.now(); // cố định gốc thời gian để các mốc không lệch vài mili-giây giữa các lần gọi
  const at = (m) => new Date(t0 + m * 60000).toISOString();
  const book = (startMin, endMin) => api('POST', '/bookings', {
    token: tok.customer, body: { room_id: room.id, start_at: at(startMin), end_at: at(endMin), guests: 2 },
  });
  const first = await book(T, T + 60);
  assert.equal(first.status, 201);
  await api('POST', `/bookings/${first.body.booking.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  // đơn sau bắt đầu sát giờ kết thúc (0, 10 phút) bị chặn; 15 phút thì được
  assert.equal((await book(T + 60, T + 120)).status, 409);
  assert.equal((await book(T + 70, T + 130)).status, 409);
  // đơn trước kết thúc sát giờ bắt đầu cũng bị chặn (đệm hai phía)
  assert.equal((await book(T - 70, T - 10)).status, 409);
  assert.equal((await book(T - 75, T - 15)).status, 201);
  assert.equal((await book(T + 75, T + 135)).status, 201);
  // lịch trả khoảng bận đã cộng đệm hai phía
  const win = `start=${encodeURIComponent(at(T - 200))}&end=${encodeURIComponent(at(T + 300))}`;
  const sched = (await api('GET', `/rooms/schedule?${win}`, { token: tok.customer })).body.rooms.find((r) => r.id === room.id);
  const orig = db.prepare('SELECT start_at, end_at FROM bookings WHERE id = ?').get(first.body.booking.id);
  const padded = sched.busy.find((b) => Date.parse(b.start_at) === Date.parse(orig.start_at) - 15 * 60000);
  assert.ok(padded);
  assert.equal(Date.parse(padded.end_at), Date.parse(orig.end_at) + 15 * 60000);
});

test('đệm dọn phòng: không gia hạn được lấn vào đệm của đơn kế tiếp', async () => {
  const room = (await api('GET', '/rooms', { token: tok.staff })).body.rooms.find((r) => r.code === 'S03');
  const stay = (await api('POST', '/stays/walk-in', { token: tok.staff, body: { room_id: room.id, planned_minutes: 60, guest_name: 'Gia hạn', guests: 2 } })).body.stay;
  // đơn kế tiếp bắt đầu sau giờ kết thúc dự kiến 50 phút
  const endMs = Date.parse(stay.end_at);
  const next = await api('POST', '/bookings', {
    token: tok.customer, body: { room_id: room.id, start_at: new Date(endMs + 50 * 60000).toISOString(), end_at: new Date(endMs + 110 * 60000).toISOString(), guests: 2 },
  });
  assert.equal(next.status, 201);
  await api('POST', `/bookings/${next.body.booking.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  assert.equal((await api('POST', `/stays/${stay.id}/extend`, { token: tok.staff, body: { minutes: 30 } })).status, 200); // kết thúc cách đơn kế 20 phút, đủ đệm 15
  assert.equal((await api('POST', `/stays/${stay.id}/extend`, { token: tok.staff, body: { minutes: 15 } })).status, 409); // lấn vào đệm
});

const notesOf = (userId, type) =>
  db.prepare('SELECT * FROM notifications WHERE user_id = ?' + (type ? ' AND type = ?' : '')).all(...(type ? [userId, type] : [userId]));

test('thông báo: cọc, hủy bởi nhân viên, hoàn cọc, hoàn tay đều tới đúng khách, không trùng', async () => {
  const custId = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.customer.email).id;
  const room = (await api('GET', '/rooms', { token: tok.customer })).body.rooms.find((r) => r.code === 'S01');
  const mk = async () => {
    const b = (await api('POST', '/bookings', {
      token: tok.customer, body: { room_id: room.id, start_at: inMinutes(60 * 300), end_at: inMinutes(60 * 301), guests: 2 },
    })).body.booking;
    return b;
  };
  const before = notesOf(custId).length;
  const b = await mk();
  assert.equal(notesOf(custId).length, before); // tạo đơn chưa có thông báo
  // nhân viên thu cọc hộ: khách vẫn được báo
  await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.staff, body: { method: 'cash' } });
  assert.equal(notesOf(custId, 'booking.confirmed').filter((n) => n.entity_id === b.id).length, 1);
  // nhân viên hủy (còn xa nên được hoàn cọc): báo hủy + báo hoàn
  assert.equal((await api('POST', `/bookings/${b.id}/cancel`, { token: tok.staff, body: {} })).status, 200);
  assert.equal(notesOf(custId, 'booking.cancelled').filter((n) => n.entity_id === b.id).length, 1);
  const refund = notesOf(custId, 'payment.refund').find((n) => n.entity_id === b.id);
  assert.ok(refund && refund.body.includes(`${b.deposit}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.')));
  // khách tự hủy thì không có thông báo "bị hủy" cho chính mình, nhưng vẫn có thông báo hoàn cọc
  const b2 = await mk();
  await api('POST', `/bookings/${b2.id}/pay-deposit`, { token: tok.customer, body: {} });
  await api('POST', `/bookings/${b2.id}/cancel`, { token: tok.customer, body: {} });
  assert.equal(notesOf(custId, 'booking.cancelled').filter((n) => n.entity_id === b2.id).length, 0);
  assert.equal(notesOf(custId, 'payment.refund').filter((n) => n.entity_id === b2.id).length, 1);
  // đơn vãng lai (không có tài khoản) không gây lỗi
  const walk = await api('POST', '/bookings', { token: tok.staff, body: { room_id: room.id, start_at: inMinutes(60 * 310), end_at: inMinutes(60 * 311), guests: 2, guest_name: 'Khách lạ' } });
  assert.equal(walk.status, 201);
  assert.equal((await api('POST', `/bookings/${walk.body.booking.id}/pay-deposit`, { token: tok.staff, body: { method: 'cash' } })).status, 200);
});

test('thông báo: đơn hết giữ chỗ/no-show và nhắc lịch (một lần, đúng cửa sổ 60 phút)', async () => {
  const custId = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.customer.email).id;
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const mk = async (code, startMin, pay) => {
    const b = (await api('POST', '/bookings', {
      token: tok.customer, body: { room_id: rooms.find((r) => r.code === code).id, start_at: inMinutes(startMin), end_at: inMinutes(startMin + 60), guests: 2 },
    })).body.booking;
    if (pay) await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: {} });
    return b;
  };
  const soon = await mk('V02', 60 * 400 + 30, true);
  const later = await mk('V01', 60 * 401 + 90, true);
  const stale = await mk('M01', 60 * 402, false);
  const noShow = await mk('M02', 60 * 403, true);
  // dịch giờ để đơn "soon" nằm trong 60 phút tới, "later" nằm ngoài
  const shift = (id, startOffsetMin) => db.prepare('UPDATE bookings SET start_at = ?, end_at = ? WHERE id = ?')
    .run(new Date(Date.now() + startOffsetMin * 60000).toISOString(), new Date(Date.now() + (startOffsetMin + 60) * 60000).toISOString(), id);
  shift(soon.id, 30);
  shift(later.id, 90);
  assert.equal(sendReminders(db), 1);
  assert.equal(sendReminders(db), 0); // chạy lại không nhân đôi
  assert.equal(notesOf(custId, 'booking.reminder').filter((n) => n.entity_id === soon.id).length, 1);
  assert.equal(notesOf(custId, 'booking.reminder').filter((n) => n.entity_id === later.id).length, 0);
  // quá hạn giữ chỗ và no-show
  db.prepare('UPDATE bookings SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 16 * 60000).toISOString(), stale.id);
  shift(noShow.id, -31);
  expireBookings(db);
  assert.equal(notesOf(custId, 'booking.expire').filter((n) => n.entity_id === stale.id).length, 1);
  const ns = notesOf(custId, 'booking.no_show').filter((n) => n.entity_id === noShow.id);
  assert.equal(ns.length, 1);
  assert.match(ns[0].body, /không được hoàn/);
  expireBookings(db);
  assert.equal(notesOf(custId, 'booking.no_show').filter((n) => n.entity_id === noShow.id).length, 1);
});

test('API thông báo: chỉ thấy và đánh dấu đọc thông báo của chính mình', async () => {
  const custId = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.customer.email).id;
  const staffId = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.staff.email).id;
  notify(db, staffId, { type: 'test', title: 'Của nhân viên', body: 'x', dedupe: 'staff-only-1' });
  assert.equal((await api('GET', '/notifications')).status, 401);
  const mine = (await api('GET', '/notifications?limit=100', { token: tok.customer })).body;
  assert.ok(mine.notifications.length > 0 && mine.notifications.every((n) => n.type !== 'test'));
  assert.equal(mine.unread, mine.notifications.filter((n) => !n.read_at).length);
  assert.equal((await api('GET', '/notifications/unread-count', { token: tok.customer })).body.unread, mine.unread);
  // không đánh dấu hộ người khác (IDOR): id của nhân viên gửi từ phiên khách không có tác dụng
  const staffNote = db.prepare('SELECT id FROM notifications WHERE user_id = ?').get(staffId);
  const idor = await api('POST', '/notifications/read', { token: tok.customer, body: { ids: [staffNote.id] } });
  assert.equal(idor.body.updated, 0);
  assert.equal(db.prepare('SELECT read_at FROM notifications WHERE id = ?').get(staffNote.id).read_at, null);
  // đánh dấu một cái, rồi tất cả
  const one = mine.notifications.find((n) => !n.read_at);
  const r1 = await api('POST', '/notifications/read', { token: tok.customer, body: { ids: [one.id] } });
  assert.equal(r1.body.updated, 1);
  assert.equal(r1.body.unread, mine.unread - 1);
  assert.equal((await api('POST', '/notifications/read', { token: tok.customer, body: { ids: [one.id] } })).body.updated, 0); // đã đọc rồi
  const all = await api('POST', '/notifications/read', { token: tok.customer, body: { all: true } });
  assert.equal(all.body.unread, 0);
  assert.equal(notesOf(custId).filter((n) => !n.read_at).length, 0);
  assert.equal(db.prepare('SELECT read_at FROM notifications WHERE id = ?').get(staffNote.id).read_at, null); // của người khác vẫn chưa đọc
  // dữ liệu sai
  assert.equal((await api('POST', '/notifications/read', { token: tok.customer, body: { ids: ['abc'] } })).status, 400);
  assert.equal((await api('POST', '/notifications/read', { token: tok.customer, body: {} })).status, 400);
  assert.equal((await api('GET', '/notifications?limit=0', { token: tok.customer })).status, 400);
});

// App riêng với CSDL trống để số liệu báo cáo xác định (không lẫn dữ liệu của các test khác).
async function isolatedApp() {
  const d = openDb(':memory:');
  seed(d);
  const srv = createApp(d).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, { token, body } = {}) => {
    const res = await fetch(url + path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null; try { json = await res.json(); } catch { /* không có body */ }
    return { status: res.status, body: json };
  };
  const tk = async (c) => (await call('POST', '/auth/login', { body: c })).body.access_token;
  return { db: d, url, call, close: () => srv.close(), manager: await tk(DEMO.manager), staff: await tk(DEMO.staff) };
}

test('báo cáo lãi lỗ: doanh thu − chi phí − giá vốn, theo ngày VN, bỏ chi phí đã hủy', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const menu = (await call('GET', '/menu', { token: A.staff })).body.items;
  const beer = menu.find((i) => i.name.startsWith('Bia'));
  const fruit = menu.find((i) => i.name.startsWith('Trái cây'));
  assert.equal((await call('PATCH', `/menu/${beer.id}`, { token: A.manager, body: { cost: 15000 } })).status, 200);
  assert.equal((await call('PATCH', `/menu/${fruit.id}`, { token: A.manager, body: { cost: 40000 } })).status, 200);
  assert.equal((await call('PATCH', `/menu/${fruit.id}`, { token: A.staff, body: { cost: 1 } })).status, 403);

  // một phiên: 2 bia + 1 trái cây (giá vốn 30.000 + 40.000), thu đủ tiền mặt
  const room = (await call('GET', '/rooms', { token: A.staff })).body.rooms.find((r) => r.code === 'S01');
  const stay = (await call('POST', '/stays/walk-in', { token: A.staff, body: { room_id: room.id, planned_minutes: 60, guest_name: 'Khách', guests: 2 } })).body.stay;
  await call('POST', `/stays/${stay.id}/items`, { token: A.staff, body: { menu_item_id: beer.id, qty: 2 } });
  await call('POST', `/stays/${stay.id}/items`, { token: A.staff, body: { menu_item_id: fruit.id, qty: 1 } });
  const voidLine = (await call('POST', `/stays/${stay.id}/items`, { token: A.staff, body: { menu_item_id: beer.id, qty: 5 } })).body.stay.items.at(-1);
  await call('DELETE', `/stays/${stay.id}/items/${voidLine.id}`, { token: A.staff }); // dòng hủy không tính vốn
  const total = (await call('POST', `/stays/${stay.id}/check-out`, { token: A.staff })).body.stay.total_amount;
  await call('POST', `/stays/${stay.id}/pay`, { token: A.staff, body: { method: 'cash' } });
  // đưa dữ liệu về 10/03/2026 (17:00 giờ VN)
  d.prepare("UPDATE stays SET checkout_at = '2026-03-10T10:00:00.000Z' WHERE id = ?").run(stay.id);
  d.prepare("UPDATE payments SET created_at = '2026-03-10T10:00:00.000Z' WHERE stay_id = ?").run(stay.id);
  // một khoản thu lúc 00:30 ngày 11/03 giờ VN (= 17:30 UTC ngày 10/03): phải rơi vào ngày 11
  d.prepare("INSERT INTO payments (id, kind, amount, method, status, ref, created_at) VALUES ('p-edge', 'deposit', 100000, 'cash', 'paid', 'EDGE', '2026-03-10T17:30:00.000Z')").run();

  const ex = (body) => call('POST', '/expenses', { token: A.manager, body });
  assert.equal((await ex({ spent_on: '2026-03-10', category: 'rent', amount: 500000 })).status, 201);
  assert.equal((await ex({ spent_on: '2026-03-11', category: 'supplies', amount: 70000, note: 'Giấy, nước lau' })).status, 201);
  assert.equal((await ex({ spent_on: '2026-03-12', category: 'other', amount: 5000 })).status, 201); // ngoài khoảng báo cáo
  const voided = await ex({ spent_on: '2026-03-10', category: 'other', amount: 999999 });
  assert.equal((await call('DELETE', `/expenses/${voided.body.id}`, { token: A.manager })).status, 200);
  assert.equal((await call('DELETE', `/expenses/${voided.body.id}`, { token: A.manager })).status, 409);
  // quyền và dữ liệu sai
  assert.equal((await call('POST', '/expenses', { token: A.staff, body: { spent_on: '2026-03-10', category: 'rent', amount: 1 } })).status, 403);
  assert.equal((await ex({ spent_on: '2026-02-30', category: 'rent', amount: 1 })).status, 400);
  assert.equal((await ex({ spent_on: '2026-03-10', category: 'rent', amount: 0 })).status, 400);
  assert.equal((await ex({ spent_on: '2026-03-10', category: 'khac', amount: 10 })).status, 400);

  const list = await call('GET', '/expenses?from=2026-03-10&to=2026-03-11', { token: A.manager });
  assert.equal(list.body.total, 570000);
  assert.equal(list.body.expenses.length, 2);

  const rep = (await call('GET', '/reports/profit?from=2026-03-10&to=2026-03-11', { token: A.manager })).body;
  assert.deepEqual(rep.rows, [
    { period: '2026-03-10', revenue: total, expenses: 500000, cogs: 70000, profit: total - 500000 - 70000 },
    { period: '2026-03-11', revenue: 100000, expenses: 70000, cogs: 0, profit: 30000 },
  ]);
  assert.deepEqual(rep.totals, { revenue: total + 100000, expenses: 570000, cogs: 70000, profit: total + 100000 - 570000 - 70000 });
  const month = (await call('GET', '/reports/profit?from=2026-03-01&to=2026-03-31&group=month', { token: A.manager })).body;
  assert.equal(month.rows.length, 1);
  assert.equal(month.rows[0].expenses, 575000); // gồm cả khoản 12/03
  assert.equal((await call('GET', '/reports/profit?from=2026-03-10&to=2026-03-11', { token: A.staff })).status, 403);

  // món bán chạy: bỏ dòng đã hủy, lãi gộp = doanh thu − vốn
  const items = (await call('GET', '/reports/items?from=2026-03-10&to=2026-03-11', { token: A.manager })).body.rows;
  const b = items.find((x) => x.name.startsWith('Bia'));
  assert.deepEqual({ qty: b.qty, revenue: b.revenue, cost: b.cost, gross_profit: b.gross_profit }, { qty: 2, revenue: beer.price * 2, cost: 30000, gross_profit: beer.price * 2 - 30000 });

  // theo phòng tách tiền giờ và tiền món
  const byRoom = (await call('GET', '/reports/by-room?from=2026-03-10&to=2026-03-11', { token: A.manager })).body.rows.find((x) => x.room_code === 'S01');
  assert.equal(byRoom.items_total, beer.price * 2 + fruit.price);
  assert.equal(byRoom.room_total + byRoom.items_total, byRoom.billed);
  assert.equal(byRoom.billed, total);
});

test('DB cũ chưa có cột giá vốn: openDb tự thêm, dữ liệu cũ giữ nguyên', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mb-old-'));
  const file = join(dir, 'old.db');
  const first = openDb(file);
  first.exec('ALTER TABLE menu_items DROP COLUMN cost; ALTER TABLE stay_items DROP COLUMN unit_cost;'); // mô phỏng DB tạo trước khi có cột
  first.prepare("INSERT INTO menu_items (id, name, category, price, stock, active) VALUES ('m1', 'Món cũ', 'food', 10000, NULL, 1)").run();
  first.close();
  const again = openDb(file);
  assert.deepEqual({ ...again.prepare("SELECT name, price, cost FROM menu_items WHERE id = 'm1'").get() }, { name: 'Món cũ', price: 10000, cost: 0 });
  assert.ok(again.prepare("SELECT 1 FROM pragma_table_info('stay_items') WHERE name = 'unit_cost'").get());
  again.close();
  rmSync(dir, { recursive: true, force: true });
});

test('khuyến mãi: xem trước, %/cố định, trần theo hóa đơn, điều kiện, lượt dùng, check-out lỗi không đổi gì', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const mkPromo = (body) => call('POST', '/promos', { token: A.manager, body });
  const used = (code) => d.prepare('SELECT used_count FROM promo_codes WHERE code = ?').get(code).used_count;
  const past = new Date(Date.now() - 86400000).toISOString();
  const earlier = new Date(Date.now() - 2 * 86400000).toISOString();
  const future = new Date(Date.now() + 86400000).toISOString();

  // tạo mã: quyền, kiểm tra dữ liệu, trùng
  assert.equal((await call('POST', '/promos', { token: A.staff, body: { code: 'X', kind: 'percent', value: 10 } })).status, 403);
  assert.equal((await mkPromo({ code: 'ab', kind: 'percent', value: 10 })).status, 400);
  assert.equal((await mkPromo({ code: 'BIG', kind: 'percent', value: 101 })).status, 400);
  assert.equal((await mkPromo({ code: 'BADDATE', kind: 'fixed', value: 1000, valid_from: future, valid_to: past })).status, 400);
  assert.equal((await mkPromo({ code: 'giam10', kind: 'percent', value: 10 })).status, 201); // tự viết hoa
  assert.equal((await mkPromo({ code: 'GIAM10', kind: 'percent', value: 20 })).status, 409);
  await mkPromo({ code: 'FIX50', kind: 'fixed', value: 50000, min_total: 150000 });
  await mkPromo({ code: 'HUGE', kind: 'fixed', value: 9000000 });
  await mkPromo({ code: 'BIGMIN', kind: 'fixed', value: 10000, min_total: 5000000 }); // hóa đơn không bao giờ đạt
  await mkPromo({ code: 'ONCE', kind: 'percent', value: 5, max_uses: 1 });
  await mkPromo({ code: 'OLD', kind: 'percent', value: 50, valid_from: earlier, valid_to: past });
  await mkPromo({ code: 'FUTURE', kind: 'percent', value: 50, valid_from: future });
  const off = await mkPromo({ code: 'OFF', kind: 'percent', value: 50 });
  await call('PATCH', `/promos/${off.body.id}`, { token: A.manager, body: { active: false } });
  assert.equal((await call('GET', '/promos', { token: A.staff })).status, 403);

  const rooms = (await call('GET', '/rooms', { token: A.staff })).body.rooms;
  const walkIn = async (code) => (await call('POST', '/stays/walk-in', { token: A.staff, body: { room_id: rooms.find((r) => r.code === code).id, planned_minutes: 60, guest_name: 'K', guests: 2 } })).body.stay;
  const bill = async (id, code) => (await call('GET', `/stays/${id}/bill${code ? `?promo_code=${code}` : ''}`, { token: A.staff })).body;

  // xem trước: 10% làm tròn 1.000, không ghi gì
  const s1 = await walkIn('S01');
  const b0 = await bill(s1.id);
  assert.equal(b0.discount, 0);
  assert.equal(b0.payable, b0.gross);
  const b10 = await bill(s1.id, 'giam10');
  assert.equal(b10.discount, Math.round(b0.gross * 0.1 / 1000) * 1000);
  assert.equal(used('GIAM10'), 0);
  // mã sai các kiểu: báo lý do trong bản xem trước, không giảm
  for (const bad of ['NOPE', 'OLD', 'FUTURE', 'OFF']) {
    const pv = await bill(s1.id, bad);
    assert.ok(pv.promo_error, bad);
    assert.equal(pv.discount, 0);
  }
  assert.equal((await bill(s1.id, 'FIX50')).promo_error, null); // Standard 180.000đ/giờ ≥ tối thiểu 150.000 ở mọi khung giờ

  // check-out với mã sai: 409, phiên vẫn đang hát, không tăng lượt
  assert.equal((await call('POST', `/stays/${s1.id}/check-out`, { token: A.staff, body: { promo_code: 'OLD' } })).status, 409);
  assert.equal(d.prepare('SELECT status FROM stays WHERE id = ?').get(s1.id).status, 'active');
  assert.equal(used('OLD'), 0);

  // check-out với giảm 10%: total là số phải trả sau giảm, discount được lưu, lượt tăng, thu đúng số tiền
  const co = (await call('POST', `/stays/${s1.id}/check-out`, { token: A.staff, body: { promo_code: ' giam10 ' } })).body.stay;
  assert.equal(co.promo_code, 'GIAM10');
  assert.equal(co.discount, b10.discount);
  assert.equal(co.total_amount + co.discount, b0.gross);
  assert.equal(co.amount_due, co.total_amount);
  assert.equal(used('GIAM10'), 1);
  await call('POST', `/stays/${s1.id}/pay`, { token: A.staff, body: { method: 'cash' } });
  assert.equal(d.prepare("SELECT amount FROM payments WHERE stay_id = ? AND kind = 'final'").get(s1.id).amount, co.total_amount);

  // giảm cố định lớn hơn hóa đơn: bị chặn ở trần, hóa đơn về 0 và tự đánh dấu đã thanh toán
  const s2 = await walkIn('S02');
  const gross2 = (await bill(s2.id)).gross;
  const free = (await call('POST', `/stays/${s2.id}/check-out`, { token: A.staff, body: { promo_code: 'HUGE' } })).body.stay;
  assert.equal(free.total_amount, 0);
  assert.equal(free.discount, gross2);
  assert.equal(free.paid, 1);
  // báo cáo theo phòng: tiền giờ = billed + giảm − món
  const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const row = (await call('GET', `/reports/by-room?from=${day}&to=${day}`, { token: A.manager })).body.rows.find((x) => x.room_code === 'S02');
  assert.equal(row.discount, gross2);
  assert.equal(row.room_total, gross2);

  // mã giới hạn lượt: lần hai bị từ chối
  const s3 = await walkIn('S03');
  assert.equal((await call('POST', `/stays/${s3.id}/check-out`, { token: A.staff, body: { promo_code: 'ONCE' } })).status, 200);
  const s4 = await walkIn('M01');
  assert.equal((await call('POST', `/stays/${s4.id}/check-out`, { token: A.staff, body: { promo_code: 'ONCE' } })).status, 409);
  assert.equal(used('ONCE'), 1);

  // chưa đạt hóa đơn tối thiểu: từ chối; bỏ mã thì check-out bình thường
  const s5 = await walkIn('M02');
  assert.equal((await call('POST', `/stays/${s5.id}/check-out`, { token: A.staff, body: { promo_code: 'BIGMIN' } })).status, 409);
  const plain = (await call('POST', `/stays/${s5.id}/check-out`, { token: A.staff })).body.stay;
  assert.equal(plain.discount, 0);
  assert.equal(plain.promo_code, null);

  // vô hiệu hóa mã đang dùng: không dùng được nữa
  const s6 = await walkIn('M03');
  const g = await call('GET', '/promos', { token: A.manager });
  await call('PATCH', `/promos/${g.body.promos.find((p) => p.code === 'GIAM10').id}`, { token: A.manager, body: { active: false } });
  assert.equal((await call('POST', `/stays/${s6.id}/check-out`, { token: A.staff, body: { promo_code: 'GIAM10' } })).status, 409);
  // dữ liệu sai
  assert.equal((await call('POST', `/stays/${s6.id}/check-out`, { token: A.staff, body: { promo_code: '' } })).status, 400);
});

test('điểm thân thiết: tích điểm, dùng điểm (trần 50%, sau khuyến mãi), vãng lai, lỗi không ghi sổ, quyền xem', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const cust = (await call('POST', '/auth/login', { body: DEMO.customer })).body;
  const custTok = cust.access_token;
  const custId = cust.user.id;
  const rooms = (await call('GET', '/rooms', { token: A.staff })).body.rooms;
  const balance = () => d.prepare('SELECT COALESCE(SUM(delta),0) AS b FROM loyalty_ledger WHERE user_id = ?').get(custId).b;
  const ledgerRows = () => d.prepare('SELECT COUNT(*) AS n FROM loyalty_ledger').get().n;
  const customerStay = async (code) => {
    const b = (await call('POST', '/bookings', {
      token: custTok,
      body: { room_id: rooms.find((r) => r.code === code).id, start_at: new Date(Date.now() + 10 * 60000).toISOString(), end_at: new Date(Date.now() + 70 * 60000).toISOString(), guests: 2 },
    })).body.booking;
    await call('POST', `/bookings/${b.id}/pay-deposit`, { token: custTok, body: {} });
    const r = await call('POST', `/stays/check-in/${b.id}`, { token: A.staff });
    assert.equal(r.status, 201);
    return r.body.stay;
  };
  const preview = async (id, qs = '') => (await call('GET', `/stays/${id}/bill?${qs}`, { token: A.staff })).body;
  await call('POST', '/promos', { token: A.manager, body: { code: 'P10', kind: 'percent', value: 10 } });

  // 1) lần đầu: chưa có điểm để dùng; tích floor(total / 10.000)
  const s1 = await customerStay('S01');
  const p1 = await preview(s1.id, 'use_points=true');
  assert.equal(p1.points_balance, 0);
  assert.equal(p1.points_used, 0);
  const c1 = (await call('POST', `/stays/${s1.id}/check-out`, { token: A.staff, body: { use_points: true } })).body.stay;
  assert.equal(c1.points_used, 0);
  assert.equal(balance(), Math.floor(c1.total_amount / 10000));
  assert.ok(balance() > 0);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'loyalty.update'").get(custId).n, 1);

  // 2) số dư lớn: dùng điểm bị chặn ở 50% hóa đơn; ghi hai dòng sổ cái (đổi và tích)
  d.prepare("INSERT INTO loyalty_ledger (id, user_id, delta, reason, created_at) VALUES ('seed-big', ?, 100000, 'earn', ?)").run(custId, new Date().toISOString());
  const before2 = balance();
  const s2 = await customerStay('S02');
  const p2 = await preview(s2.id, 'use_points=true');
  const cap2 = Math.floor(p2.gross / 2 / 100);
  assert.equal(p2.points_used, cap2);
  assert.equal(p2.discount, cap2 * 100);
  assert.equal(p2.payable, p2.gross - cap2 * 100);
  assert.equal((await preview(s2.id)).discount, 0); // không bật use_points thì không trừ
  const c2 = (await call('POST', `/stays/${s2.id}/check-out`, { token: A.staff, body: { use_points: true } })).body.stay;
  assert.equal(c2.points_used, cap2);
  assert.equal(c2.discount, cap2 * 100);
  assert.equal(c2.total_amount, p2.gross - cap2 * 100);
  assert.ok(c2.total_amount >= p2.gross / 2 - 100); // không bao giờ giảm quá nửa
  assert.equal(balance(), before2 - cap2 + Math.floor(c2.total_amount / 10000));

  // 3) khuyến mãi trước, điểm sau: điểm tính trên phần còn lại
  const s3 = await customerStay('S03');
  const g3 = (await preview(s3.id)).gross;
  const promo3 = Math.round((g3 * 0.1) / 1000) * 1000;
  const cap3 = Math.floor((g3 - promo3) / 2 / 100);
  const c3 = (await call('POST', `/stays/${s3.id}/check-out`, { token: A.staff, body: { promo_code: 'P10', use_points: true } })).body.stay;
  assert.equal(c3.points_used, cap3);
  assert.equal(c3.discount, promo3 + cap3 * 100);
  assert.equal(c3.total_amount, g3 - promo3 - cap3 * 100);
  assert.equal(c3.promo_code, 'P10');

  // 4) số dư nhỏ hơn trần: chỉ dùng đúng số điểm đang có, số dư không âm
  d.prepare("INSERT INTO loyalty_ledger (id, user_id, delta, reason, created_at) VALUES ('seed-drain', ?, ?, 'redeem', ?)").run(custId, -(balance() - 5), new Date().toISOString());
  assert.equal(balance(), 5);
  const s4 = await customerStay('M01');
  const c4 = (await call('POST', `/stays/${s4.id}/check-out`, { token: A.staff, body: { use_points: true } })).body.stay;
  assert.equal(c4.points_used, 5);
  assert.equal(c4.discount, 500);
  assert.equal(balance(), Math.floor(c4.total_amount / 10000));
  assert.ok(balance() >= 0);

  // 5) khách vãng lai (không tài khoản): use_points bị bỏ qua, không ghi sổ
  const rowsBefore = ledgerRows();
  const walk = (await call('POST', '/stays/walk-in', { token: A.staff, body: { room_id: rooms.find((r) => r.code === 'M02').id, planned_minutes: 60, guest_name: 'Vãng lai', guests: 2 } })).body.stay;
  assert.equal((await preview(walk.id, 'use_points=true')).points_balance, null);
  const cw = (await call('POST', `/stays/${walk.id}/check-out`, { token: A.staff, body: { use_points: true } })).body.stay;
  assert.equal(cw.points_used, 0);
  assert.equal(cw.discount, 0);
  assert.equal(ledgerRows(), rowsBefore);

  // 6) check-out lỗi (mã sai) kèm use_points: không đổi gì, không ghi sổ
  const s5 = await customerStay('M03');
  const balBefore = balance();
  const rows6 = ledgerRows();
  assert.equal((await call('POST', `/stays/${s5.id}/check-out`, { token: A.staff, body: { promo_code: 'KHONGCO', use_points: true } })).status, 409);
  assert.equal(d.prepare('SELECT status FROM stays WHERE id = ?').get(s5.id).status, 'active');
  assert.equal(ledgerRows(), rows6);
  assert.equal(balance(), balBefore);

  // 7) xem điểm: khách xem của mình; quản lý xem của khách; người khác bị chặn; không có API ghi
  const me = (await call('GET', '/loyalty/me', { token: custTok })).body;
  assert.equal(me.balance, balance());
  assert.equal(me.history.reduce((a, x) => a + x.delta, 0), balance());
  assert.ok(me.history.every((x) => ['earn', 'redeem'].includes(x.reason)));
  assert.equal((await call('GET', `/loyalty/${custId}`, { token: A.manager })).body.balance, balance());
  assert.equal((await call('GET', `/loyalty/${custId}`, { token: A.staff })).status, 403);
  const managerId = d.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.manager.email).id;
  assert.equal((await call('GET', `/loyalty/${managerId}`, { token: custTok })).status, 403); // khách không xem điểm người khác
  assert.equal((await call('GET', `/loyalty/${crypto.randomUUID()}`, { token: A.manager })).status, 404);
  assert.equal((await call('GET', '/loyalty/abc', { token: A.manager })).status, 400);
  for (const m of ['POST', 'PATCH', 'DELETE', 'PUT']) assert.equal((await call(m, '/loyalty/me', { token: A.manager, body: { delta: 999 } })).status, 404);
});

test('phân trang con trỏ: không sót/trùng khi trùng mốc thời gian, đúng thứ tự, tách theo người dùng, con trỏ sai bị 400', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const cust = (await call('POST', '/auth/login', { body: DEMO.customer })).body;
  const custId = cust.user.id;
  const mgrId = d.prepare('SELECT id FROM users WHERE email = ?').get(DEMO.manager.email).id;
  const roomId = d.prepare('SELECT id FROM rooms LIMIT 1').get().id;
  const T0 = '2026-01-01T00:00:00.000Z';
  const T1 = '2026-01-02T00:00:00.000Z';

  // dữ liệu: nhiều dòng trùng mốc thời gian (cạm bẫy của phân trang OFFSET hoặc chỉ theo thời gian)
  d.exec('BEGIN');
  for (let i = 0; i < 25; i++) d.prepare("INSERT INTO payments (id, user_id, kind, amount, method, status, ref, created_at) VALUES (?,?,?,?,?,?,?,?)").run(`pay-c-${i}`, custId, 'deposit', 1000 + i, 'cash', 'paid', `R${i}`, i < 20 ? T0 : T1);
  for (let i = 0; i < 7; i++) d.prepare("INSERT INTO payments (id, user_id, kind, amount, method, status, ref, created_at) VALUES (?,?,?,?,?,?,?,?)").run(`pay-m-${i}`, mgrId, 'deposit', 5000, 'cash', 'paid', `M${i}`, T0);
  for (let i = 0; i < 20; i++) d.prepare("INSERT INTO bookings (id, user_id, room_id, start_at, end_at, guests, status, total_estimate, deposit, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(`bk-${i}`, custId, roomId, i < 14 ? T0 : T1, T1, 2, 'completed', 100000, 30000, T0);
  for (let i = 0; i < 23; i++) d.prepare("INSERT INTO notifications (id, user_id, type, title, body, created_at) VALUES (?,?,?,?,?,?)").run(`nt-${i}`, custId, 'x', 't', 'b', T0);
  for (let i = 0; i < 30; i++) d.prepare("INSERT INTO audit_logs (id, user_id, action, created_at) VALUES (?,?,?,?)").run(`au-${i}`, mgrId, 'test.page', T0);
  d.exec('COMMIT');

  const url = (path, limit, cursor) => `${path}${path.includes('?') ? '&' : '?'}limit=${limit}${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`;
  const walk = async (path, key, token, limit) => {
    const seen = [];
    let cursor = null;
    let pages = 0;
    do {
      const r = await call('GET', url(path, limit, cursor), { token });
      assert.equal(r.status, 200);
      assert.ok(r.body[key].length <= limit);
      seen.push(...r.body[key]);
      cursor = r.body.next_cursor;
      pages++;
      assert.ok(pages < 50, 'vòng lặp vô hạn');
    } while (cursor);
    return { seen, pages };
  };
  const check = async (path, key, token, limit, expected) => {
    const { seen, pages } = await walk(path, key, token, limit);
    const ids = seen.map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, `${key}: trùng bản ghi`);
    assert.equal(ids.length, expected, `${key}: sót hoặc thừa`);
    assert.equal(pages, Math.ceil(expected / limit), `${key}: số trang`);
    const all = (await call('GET', url(path, 100), { token })).body[key].map((x) => x.id); // 100 là trần nhỏ nhất giữa các danh sách
    if (all.length === expected) assert.deepEqual(ids, all, `${key}: thứ tự khác khi không phân trang`);
    return seen;
  };

  // khách chỉ thấy khoản thu của mình qua mọi trang
  const pays = await check('/payments', 'payments', cust.access_token, 10, 25);
  assert.ok(pays.every((p) => p.id.startsWith('pay-c-')));
  const keyOf = (x) => `${x.created_at}|${x.id}`;
  assert.deepEqual(pays.map(keyOf), [...pays.map(keyOf)].sort().reverse()); // giảm dần theo (thời gian, id)
  const mgrPays = await walk('/payments', 'payments', A.manager, 10);
  assert.ok(mgrPays.seen.length >= 32);
  // số bản ghi chia hết cho limit: trang cuối không để lại con trỏ thừa
  await check('/payments', 'payments', cust.access_token, 5, 25);
  await check('/bookings', 'bookings', cust.access_token, 7, 20);
  await check('/notifications', 'notifications', cust.access_token, 10, 23);
  const aud = await walk('/audit?action=test.page', 'logs', A.manager, 12);
  assert.equal(aud.seen.length, 30);
  assert.equal(new Set(aud.seen.map((x) => x.id)).size, 30);
  assert.equal(aud.pages, 3);

  // không truyền before: trang đầu như trước, kèm next_cursor
  const first = (await call('GET', '/payments?limit=10', { token: cust.access_token })).body;
  assert.equal(first.payments.length, 10);
  assert.ok(first.next_cursor);
  assert.equal((await call('GET', '/payments?limit=200', { token: cust.access_token })).body.next_cursor, null);

  // con trỏ sai: 400 ở cả bốn danh sách
  const wrongShape = Buffer.from(JSON.stringify({ a: 1 })).toString('base64url');
  for (const [path, tk] of [['/payments', cust.access_token], ['/bookings', cust.access_token], ['/notifications', cust.access_token], ['/audit', A.manager]]) {
    for (const bad of ['abc', wrongShape, '%00']) assert.equal((await call('GET', `${path}?before=${bad}`, { token: tk })).status, 400, `${path} before=${bad}`);
  }
  // con trỏ lấy từ phiên của quản lý, dùng với phiên của khách: vẫn chỉ thấy dữ liệu của khách
  const mgrFirst = (await call('GET', '/payments?limit=10', { token: A.manager })).body;
  const leak = (await call('GET', `/payments?limit=100&before=${encodeURIComponent(mgrFirst.next_cursor)}`, { token: cust.access_token })).body.payments;
  assert.ok(leak.every((p) => p.id.startsWith('pay-c-')));
});

// Ghi thẳng một phiên đã xong (kèm giao dịch) để kiểm báo cáo với số liệu và mốc giờ xác định.
function insertStay(d, { id, room = 'S01', user = null, start, end, total, method = 'cash', items = [], deposit = 0, paid = 1 }) {
  const roomId = d.prepare('SELECT id FROM rooms WHERE code = ?').get(room).id;
  d.prepare("INSERT INTO bookings (id, user_id, guest_name, room_id, start_at, end_at, guests, status, total_estimate, deposit, created_at) VALUES (?,?,?,?,?,?,2,'completed',?,?,?)")
    .run(`b-${id}`, user, user ? null : 'Khách lẻ', roomId, start, end, total, deposit, start);
  d.prepare("INSERT INTO stays (id, booking_id, room_id, checkin_at, checkout_at, status, total_amount, amount_due, refund_due, paid) VALUES (?,?,?,?,?,'completed',?,?,0,?)")
    .run(id, `b-${id}`, roomId, start, end, total, total, paid);
  for (const [i, [name, price, cost, qty]] of items.entries()) {
    const m = d.prepare('SELECT id FROM menu_items WHERE name = ?').get(name).id;
    d.prepare('INSERT INTO stay_items (id, stay_id, menu_item_id, name, unit_price, unit_cost, qty, created_at) VALUES (?,?,?,?,?,?,?,?)').run(`i-${id}-${i}`, id, m, name, price, cost, qty, start);
  }
  if (paid) {
    d.prepare("INSERT INTO payments (id, booking_id, stay_id, user_id, kind, amount, method, status, ref, created_at) VALUES (?,?,?,?,'final',?,?,'paid',?,?)")
      .run(`p-${id}`, `b-${id}`, id, user, total, method, `REF-${id}`, end);
  }
}

test('tổng quan: chỉ số, kỳ trước, chuỗi ngày đủ ngày trống, cơ cấu và giờ đông khách', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const get = (p) => call('GET', p, { token: A.manager });
  // kỳ này 10-12/03/2026 (10/03 là thứ Ba); kỳ trước 07-09/03
  insertStay(d, { id: 'a', start: '2026-03-10T12:00:00.000Z', end: '2026-03-10T14:00:00.000Z', total: 400000, items: [['Nước suối', 10000, 4000, 5]], deposit: 100000 });
  insertStay(d, { id: 'b', start: '2026-03-12T12:00:00.000Z', end: '2026-03-12T13:00:00.000Z', total: 200000, method: 'transfer' });
  insertStay(d, { id: 'old', start: '2026-03-08T12:00:00.000Z', end: '2026-03-08T13:00:00.000Z', total: 300000 });
  const roomId = d.prepare("SELECT id FROM rooms WHERE code = 'M01'").get().id;
  d.prepare("INSERT INTO bookings (id, guest_name, room_id, start_at, end_at, status, total_estimate, deposit, created_at) VALUES ('x', 'Hủy', ?, '2026-03-11T10:00:00.000Z', '2026-03-11T11:00:00.000Z', 'cancelled', 100000, 30000, '2026-03-10T10:00:00.000Z')").run(roomId);
  d.prepare("INSERT INTO expenses (id, spent_on, category, amount, created_at) VALUES ('e1', '2026-03-11', 'rent', 50000, '2026-03-11T00:00:00.000Z'), ('e2', '2026-03-09', 'rent', 10000, '2026-03-09T00:00:00.000Z')").run();

  const o = (await get('/reports/overview?from=2026-03-10&to=2026-03-12')).body;
  const { occupancy_rate, ...cur } = o.current;
  assert.deepEqual(cur, { revenue: 600000, expenses: 50000, cogs: 20000, profit: 530000, stays: 2, avg_bill: 300000, bookings: 2, cancelled: 1, cancel_rate: 0.5 });
  assert.ok(Math.abs(occupancy_rate - 3 / (8 * 3 * 16)) < 1e-6); // 3 giờ hát / (8 phòng × 3 ngày × 16 giờ)
  assert.equal(o.previous.revenue, 300000);
  assert.equal(o.previous.profit, 290000);
  assert.deepEqual(o.series.map((x) => [x.period, x.revenue, x.profit]), [['2026-03-10', 400000, 380000], ['2026-03-11', 0, -50000], ['2026-03-12', 200000, 200000]]);
  assert.deepEqual(o.methods, [{ key: 'cash', amount: 400000 }, { key: 'transfer', amount: 200000 }]);
  assert.deepEqual(o.expenses, [{ key: 'rent', amount: 50000 }]);
  assert.deepEqual(o.busy, [{ dow: 2, hour: 19, n: 1 }, { dow: 4, hour: 19, n: 1 }]); // 12:00 UTC = 19:00 VN
  // tổng của chuỗi phải khớp chỉ số và khớp báo cáo lãi lỗ cũ
  assert.equal(o.series.reduce((a, x) => a + x.profit, 0), o.current.profit);
  assert.equal((await get('/reports/profit?from=2026-03-10&to=2026-03-12')).body.totals.profit, o.current.profit);

  const one = (await get('/reports/overview?from=2026-03-10&to=2026-03-10')).body;
  assert.equal(one.group, 'hour');
  assert.equal(one.series.length, 24);
  assert.equal(one.series[21].revenue, 400000);

  for (const bad of ['from=2026-03-12&to=2026-03-10', 'from=2026-02-30&to=2026-03-10', 'from=2020-01-01&to=2026-01-01', '']) {
    assert.equal((await get(`/reports/overview?${bad}`)).status, 400, bad);
  }
});

test('tổng quan kỳ chưa kết thúc: kỳ trước chỉ tính đến cùng thời điểm', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const now = Date.now();
  const pay = (id, ms) => A.db.prepare("INSERT INTO payments (id, kind, amount, method, created_at) VALUES (?, 'deposit', 1000, 'cash', ?)").run(id, new Date(ms).toISOString());
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  const vnMidnight = Date.parse(`${today}T00:00:00+07:00`);
  pay('truoc', vnMidnight - 86400000); // 00:00 hôm qua: luôn nằm trong phần so sánh
  const later = now - 86400000 + 5 * 60000;
  if (later < vnMidnight) pay('sau', later); // hôm qua, muộn hơn giờ hiện tại 5 phút: phải bị loại
  const o = (await A.call('GET', `/reports/overview?from=${today}&to=${today}`, { token: A.manager })).body;
  assert.equal(o.previous.revenue, 1000);
});

test('việc cần xử lý: sắp hết hàng, quá giờ, chưa thu tiền, chờ cọc', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  d.prepare("UPDATE menu_items SET stock = 3 WHERE name = 'Snack'").run();
  d.prepare("UPDATE menu_items SET stock = 0, active = 0 WHERE name = 'Nước suối'").run(); // ngừng bán thì không nhắc
  insertStay(d, { id: 'no', start: '2026-03-10T12:00:00.000Z', end: '2026-03-10T14:00:00.000Z', total: 400000, paid: 0 });
  const room = d.prepare("SELECT id FROM rooms WHERE code = 'V01'").get().id;
  const { stay } = (await call('POST', '/stays/walk-in', { token: A.staff, body: { room_id: room, guest_name: 'Quá giờ', planned_minutes: 60 } })).body;
  const before = (await call('GET', '/reports/attention', { token: A.manager })).body;
  assert.equal(before.overdue_stays.length, 0);
  d.prepare('UPDATE bookings SET end_at = ? WHERE id = ?').run(inMinutes(-5), stay.booking_id);
  d.prepare("INSERT INTO bookings (id, guest_name, room_id, start_at, end_at, status, total_estimate, deposit, created_at) VALUES ('pd', 'Chờ', ?, ?, ?, 'pending', 100000, 30000, ?)").run(room, inMinutes(300), inMinutes(400), inMinutes(0));
  const a = (await call('GET', '/reports/attention', { token: A.manager })).body;
  assert.deepEqual(a.low_stock.map((x) => [x.name, x.stock]), [['Snack', 3]]);
  assert.deepEqual(a.overdue_stays.map((x) => [x.id, x.customer_name]), [[stay.id, 'Quá giờ']]);
  assert.deepEqual(a.unpaid_stays.map((x) => [x.id, x.amount_due]), [['no', 400000]]);
  assert.deepEqual(a.pending_bookings.map((x) => x.id), ['pd']);
});

test('khách hàng: chi tiêu, tìm không dấu, chi tiết; giao dịch lọc và tổng theo bộ lọc', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const get = (p) => call('GET', p, { token: A.manager });
  const cust = d.prepare("SELECT id FROM users WHERE role = 'customer'").get().id;
  await call('POST', '/auth/register', { body: { full_name: 'Đặng Quốc Bảo', email: 'bao@musicbox.test', phone: '0912345678', password: 'Matkhau123' } });
  insertStay(d, { id: 'k1', user: cust, start: '2026-03-10T12:00:00.000Z', end: '2026-03-10T14:00:00.000Z', total: 400000 });
  insertStay(d, { id: 'k2', user: cust, start: '2026-03-11T16:30:00.000Z', end: '2026-03-11T17:30:00.000Z', total: 200000, method: 'transfer' }); // thu lúc 00:30 ngày 12 giờ VN

  const list = (await get('/customers')).body;
  assert.equal(list.total, 2);
  assert.deepEqual([list.customers[0].id, list.customers[0].spent, list.customers[0].visits, list.customers[0].last_visit], [cust, 600000, 2, '2026-03-11T16:30:00.000Z']);
  assert.ok(!('password_hash' in list.customers[0]));
  for (const q of ['dang quoc', 'ĐẶNG', '0912345', 'bao@']) {
    assert.deepEqual((await get(`/customers?q=${encodeURIComponent(q)}`)).body.customers.map((x) => x.full_name), ['Đặng Quốc Bảo'], q);
  }
  const one = (await get(`/customers/${cust}`)).body;
  assert.equal(one.customer.spent, 600000);
  assert.deepEqual(one.bookings.map((x) => x.total_amount), [200000, 400000]);
  const staffId = d.prepare("SELECT id FROM users WHERE role = 'staff'").get().id;
  assert.equal((await get(`/customers/${staffId}`)).status, 404); // không lộ tài khoản nhân viên qua đường này

  const room = d.prepare("SELECT id FROM rooms WHERE code = 'S01'").get().id;
  const other = d.prepare("SELECT id FROM rooms WHERE code = 'V01'").get().id;
  const inRoom = async (id) => (await get(`/bookings?status=completed&room_id=${id}`)).body.bookings.map((x) => x.id);
  assert.deepEqual(await inRoom(room), ['b-k2', 'b-k1']);
  assert.deepEqual(await inRoom(other), []);

  const p = (q, token = A.manager) => call('GET', `/payments?${q}`, { token });
  const all = (await p('limit=1')).body;
  assert.deepEqual(all.summary, { count: 2, collected: 600000, refunded: 0 }); // tổng cả bộ lọc, không chỉ một trang
  assert.deepEqual([all.payments[0].room_code, all.payments[0].customer_name, all.payments[0].refunded], ['S01', 'Lê Khách Hàng', 0]);
  assert.deepEqual((await p('method=transfer')).body.payments.map((x) => x.id), ['p-k2']);
  assert.deepEqual((await p('from=2026-03-12&to=2026-03-12')).body.payments.map((x) => x.id), ['p-k2']);
  assert.equal((await p('kind=refund')).body.summary.count, 0);
  assert.equal((await p('method=bitcoin')).status, 400);
  assert.equal((await p('', A.staff)).body.summary, undefined);
  assert.equal((await call('POST', '/payments/p-k1/refund', { token: A.manager, body: { reason: 'Hoàn thử', password: DEMO.manager.password } })).status, 201);
  assert.equal((await p('kind=final&method=cash')).body.payments[0].refunded, 400000);

  // khách và nhân viên không vào được các API quản lý mới
  const customer = (await call('POST', '/auth/login', { body: DEMO.customer })).body.access_token;
  for (const path of ['/customers', `/customers/${cust}`, '/reports/overview?from=2026-03-10&to=2026-03-10', '/reports/attention']) {
    assert.equal((await call('GET', path, { token: A.staff })).status, 403, path);
    assert.equal((await call('GET', path, { token: customer })).status, 403, path);
    assert.equal((await call('GET', path)).status, 401, path);
  }
});

test('đối soát ca chỉ tính tiền mặt; nhập kho cộng dồn; nhật ký lọc theo nhóm', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  await call('POST', '/shifts/open', { token: A.staff });
  const staffId = d.prepare("SELECT id FROM users WHERE role = 'staff'").get().id;
  const now = new Date().toISOString();
  for (const [id, kind, amount, method] of [['1', 'final', 500000, 'cash'], ['2', 'refund', 50000, 'cash'], ['3', 'final', 900000, 'transfer']]) {
    d.prepare('INSERT INTO payments (id, kind, amount, method, created_by, created_at) VALUES (?,?,?,?,?,?)').run(id, kind, amount, method, staffId, now);
  }
  const closed = (await call('POST', '/shifts/close', { token: A.staff, body: { cash_counted: 440000 } })).body;
  assert.deepEqual(closed.summary, { collected_total: 1350000, transactions: 3, cash_expected: 450000, cash_counted: 440000 });
  const row = (await call('GET', '/shifts', { token: A.manager })).body.shifts[0];
  assert.deepEqual([row.cash_expected, row.cash_counted], [450000, 440000]);

  const menu = (await call('GET', '/menu', { token: A.manager })).body.items;
  const snack = menu.find((x) => x.name === 'Snack');
  const restock = (id, qty, token = A.manager) => call('POST', `/menu/${id}/restock`, { token, body: { qty } });
  assert.equal((await restock(snack.id, 20)).body.stock, snack.stock + 20);
  assert.equal((await restock(snack.id, 20, A.staff)).status, 403);
  assert.equal((await restock(snack.id, 0)).status, 400);
  assert.equal((await restock(snack.id, 100000)).status, 409);
  assert.equal((await restock(menu.find((x) => x.stock === null).id, 5)).status, 409);

  const logs = (await call('GET', '/audit?group=menu', { token: A.manager })).body.logs;
  assert.deepEqual(logs.map((x) => x.action), ['menu.restock']);
  await call('GET', '/reports/summary', { token: A.manager });
  const actions = async (q) => (await call('GET', `/audit?${q}`, { token: A.manager })).body.logs.map((x) => x.action);
  assert.ok((await actions('')).includes('report.view'));
  const rest = await actions('exclude=report');
  assert.ok(!rest.includes('report.view') && rest.includes('menu.restock'));
});

test('dữ liệu lịch sử giả: tiền khớp nhau, không chồng giờ phòng, chạy lại không nhân đôi', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const now = Date.parse('2026-06-30T05:00:00.000Z');
  const count = addHistory(A.db, { days: 30, now });
  assert.ok(count.stays > 150, `chỉ có ${count.stays} lượt`);
  assert.equal(addHistory(A.db, { days: 30, now }), null);
  const n = (sql) => Object.values(A.db.prepare(sql).get())[0];
  assert.equal(n('SELECT COUNT(*) FROM stays WHERE checkout_at > \'2026-06-30T05:00:00.000Z\''), 0);
  assert.equal(n("SELECT (SELECT SUM(total_amount) FROM stays) - (SELECT SUM(amount) FROM payments)"), 0);
  assert.equal(n(`SELECT COUNT(*) FROM stays a JOIN stays b ON a.room_id = b.room_id AND a.id < b.id AND a.checkin_at < b.checkout_at AND a.checkout_at > b.checkin_at`), 0);
  const days = A.db.prepare("SELECT SUM(cash_expected) AS s FROM shifts").get().s;
  assert.equal(days, n("SELECT SUM(amount) FROM payments WHERE method = 'cash' AND created_at < '2026-06-29T17:00:00.000Z'"));
});

test('ảnh món: tải lên, xem công khai, đổi đường dẫn khi thay, chặn tệp lạ, quá lớn và sai quyền', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call } = A;
  const list = async () => (await call('GET', '/menu', { token: A.staff })).body.items;
  const before = (await list()).find((x) => x.name === 'Snack');
  assert.match(before.image, /^\/menu-images\/.+\?v=\d+$/); // món mẫu có ảnh sẵn
  const jpg = Buffer.concat([Buffer.from('ffd8ff', 'hex'), Buffer.alloc(300_000, 7)]); // lớn hơn giới hạn 100kb chung
  const set = (id, data, token = A.manager) => call('PUT', `/menu/${id}/image`, { token, body: { data } });
  assert.equal((await set(before.id, jpg.toString('base64'))).status, 200);
  const after = (await list()).find((x) => x.name === 'Snack');
  assert.notEqual(after.image, before.image);
  const res = await fetch(A.url + after.image); // không cần đăng nhập
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), jpg);

  assert.equal((await set(before.id, Buffer.from('<svg onload=alert(1)>').toString('base64'))).status, 400);
  assert.equal((await set(before.id, 'x'.repeat(1_100_000))).status, 413);
  assert.equal((await set('khong-co', jpg.toString('base64'))).status, 404);
  assert.equal((await set(before.id, 'AAAA', A.staff)).status, 403);
  assert.equal((await call('PUT', `/menu/${before.id}/image`, { body: { data: 'AAAA' } })).status, 401);
  assert.equal((await call('DELETE', `/menu/${before.id}/image`, { token: A.staff })).status, 403);
  assert.equal((await call('DELETE', `/menu/${before.id}/image`, { token: A.manager })).status, 200);
  assert.equal((await list()).find((x) => x.name === 'Snack').image, null);
  assert.equal((await fetch(A.url + after.image)).status, 404);
  assert.equal(addSampleImages(A.db), 1); // chỉ gắn lại cho món đang thiếu ảnh
});

test('khách hát quá giờ vẫn chiếm phòng: lịch và đặt phòng không coi là trống', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const room = d.prepare("SELECT id FROM rooms WHERE code = 'V01'").get().id;
  const { stay } = (await call('POST', '/stays/walk-in', { token: A.staff, body: { room_id: room, guest_name: 'A', planned_minutes: 60 } })).body;
  d.prepare('UPDATE bookings SET start_at = ?, end_at = ? WHERE id = ?').run(inMinutes(-180), inMinutes(-60), stay.booking_id);
  const book = (from) => call('POST', '/bookings', { token: A.staff, body: { room_id: room, start_at: inMinutes(from), end_at: inMinutes(from + 60), guest_name: 'B' } });
  assert.equal((await book(5)).status, 409); // khách cũ chưa ra, còn 15 phút dọn
  const sched = (await call('GET', `/rooms/schedule?start=${encodeURIComponent(inMinutes(-10))}&end=${encodeURIComponent(inMinutes(300))}`, { token: A.staff })).body.rooms.find((x) => x.id === room);
  assert.equal(sched.busy.length, 1);
  assert.ok(Math.abs(Date.parse(sched.busy[0].end_at) - Date.now() - 15 * 60000) < 5000);
  assert.equal((await book(30)).status, 201); // đặt cho lúc sau thì được
});

test('chi tiết đơn: khách thấy hóa đơn phiên của mình, hạn giữ chỗ, mức hoàn; hủy trả đúng phương thức cọc', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const customer = (await call('POST', '/auth/login', { body: DEMO.customer })).body.access_token;
  const room = d.prepare("SELECT id FROM rooms WHERE code = 'S01'").get().id;
  const make = async (from) => (await call('POST', '/bookings', { token: customer, body: { room_id: room, start_at: inMinutes(from), end_at: inMinutes(from + 60), note: 'Trang trí sinh nhật' } })).body.booking;
  const see = async (id) => (await call('GET', `/bookings/${id}`, { token: customer })).body;
  const b = await make(20);
  let v = await see(b.id);
  assert.equal(v.booking.note, 'Trang trí sinh nhật');
  assert.equal(Date.parse(v.pay_before) - Date.parse(b.created_at), 15 * 60000);
  assert.equal(v.cancel.held, 0);
  assert.equal(v.stay, null);
  await call('POST', `/bookings/${b.id}/pay-deposit`, { token: A.staff, body: { method: 'cash' } });
  v = await see(b.id);
  assert.equal(v.pay_before, null);
  assert.equal(v.cancel.held, b.deposit);
  const board = async () => (await call('GET', '/rooms/board', { token: A.staff })).body;
  assert.equal((await board()).rooms.find((x) => x.code === 'S01').next_booking.id, b.id);
  assert.equal((await board()).shift_open, false);

  const { stay } = (await call('POST', `/stays/check-in/${b.id}`, { token: A.staff })).body;
  const menu = (await call('GET', '/menu', { token: A.staff })).body.items;
  const beer = menu.find((m) => m.name.startsWith('Bia'));
  const snack = menu.find((m) => m.name === 'Snack');
  const add = (items) => call('POST', `/stays/${stay.id}/items`, { token: A.staff, body: { items } });
  // một món không đủ hàng thì cả lượt không ghi và không trừ kho món kia
  assert.equal((await add([{ menu_item_id: beer.id, qty: 2 }, { menu_item_id: snack.id, qty: 99 }, { menu_item_id: snack.id, qty: 99 }])).status, 409);
  assert.equal(d.prepare('SELECT stock FROM menu_items WHERE id = ?').get(beer.id).stock, beer.stock);
  assert.equal((await add([])).status, 400);
  assert.equal((await add([{ menu_item_id: beer.id, qty: 2 }, { menu_item_id: snack.id }])).status, 201);
  v = await see(b.id);
  assert.deepEqual(v.stay.items.map((i) => [i.name, i.qty]), [[beer.name, 2], ['Snack', 1]]);
  assert.ok(!('staff_id' in v.stay));
  await call('POST', `/stays/${stay.id}/check-out`, { token: A.staff });
  assert.deepEqual((await board()).unpaid.map((x) => x.id), [stay.id]);
  await call('POST', `/stays/${stay.id}/pay`, { token: A.staff });
  assert.deepEqual((await board()).unpaid, []);
  assert.equal((await see(b.id)).stay.paid, 1);

  const far = await make(600);
  await call('POST', `/bookings/${far.id}/pay-deposit`, { token: A.staff, body: { method: 'cash' } });
  assert.equal((await call('POST', `/bookings/${far.id}/cancel`, { token: A.staff })).body.refunded, far.deposit);
  assert.equal((await see(far.id)).payments.find((p) => p.kind === 'refund').method, 'cash');
  // khách khác không xem được
  const other = (await call('POST', '/auth/register', { body: { full_name: 'Người Khác', email: 'khac@musicbox.test', password: 'Matkhau123' } })).body.access_token;
  assert.equal((await call('GET', `/bookings/${b.id}`, { token: other })).status, 404);
});

test('đơn mới của khách báo cho mọi nhân viên đang làm khi đã cọc, và báo lại nếu khách hủy', async (t) => {
  const A = await isolatedApp();
  t.after(() => A.close());
  const { call, db: d } = A;
  const customer = (await call('POST', '/auth/login', { body: DEMO.customer })).body.access_token;
  d.prepare("INSERT INTO users (id, full_name, email, password_hash, role, active, created_at) VALUES ('nghi', 'Đã nghỉ', 'nghi@musicbox.test', 'x', 'staff', 0, ?)").run(inMinutes(0));
  const room = d.prepare("SELECT id FROM rooms WHERE code = 'V01'").get().id;
  const make = async (token, extra = {}) => (await call('POST', '/bookings', { token, body: { room_id: room, start_at: inMinutes(extra.at ?? 300), end_at: inMinutes((extra.at ?? 300) + 60), guests: 5, ...extra.body } })).body.booking;
  const inbox = async (token) => (await call('GET', '/notifications', { token })).body.notifications.filter((n) => n.type.startsWith('team.'));

  const b = await make(customer, { body: { note: 'Sinh nhật' } });
  assert.equal((await inbox(A.staff)).length, 0); // mới giữ chỗ, chưa cọc
  await call('POST', `/bookings/${b.id}/pay-deposit`, { token: customer });
  for (const token of [A.staff, A.manager]) {
    const [n] = await inbox(token);
    assert.equal(n.entity_id, b.id);
    assert.match(n.body, /Lê Khách Hàng đặt phòng V01 .* 5 người.*Ghi chú: Sinh nhật/);
  }
  assert.equal((await inbox(customer)).length, 0);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 'nghi'").get().n, 0);
  await call('POST', `/bookings/${b.id}/cancel`, { token: customer });
  assert.deepEqual((await inbox(A.staff)).map((n) => n.type).sort(), ['team.booking_cancelled', 'team.new_booking']);

  // nhân viên tự đặt hộ, hoặc khách hủy đơn chưa cọc: không báo
  const own = await make(A.staff, { at: 500, body: { guest_name: 'Khách lẻ' } });
  await call('POST', `/bookings/${own.id}/pay-deposit`, { token: A.staff, body: { method: 'cash' } });
  const pending = await make(customer, { at: 700 });
  await call('POST', `/bookings/${pending.id}/cancel`, { token: customer });
  assert.equal((await inbox(A.staff)).length, 2);
});

test('production từ chối JWT_SECRET quá ngắn', () => {
  const r = spawnSync(process.execPath, ['src/index.js'], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 15000,
    env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'ngan', DB_FILE: ':memory:', TRUST_PROXY: '1' },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /32 ký tự/);
});

test('kịch bản kiểm thử bảo mật: mọi ca hợp lệ và ca vi phạm đúng như mong đợi', async () => {
  const cases = await runSecurityDemo();
  assert.ok(cases.length >= 25);
  assert.deepEqual(cases.filter((c) => !c.ok), []);
  assert.ok(cases.some((c) => c.kind === 'Hợp lệ') && cases.some((c) => c.kind === 'Vi phạm'));
});
