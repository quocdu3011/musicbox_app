// Kịch bản kiểm thử bảo mật cho buổi demo: chạy từng ca hợp lệ và ca vi phạm qua HTTP thật, rồi soi lại cơ sở dữ liệu.
// Dùng cơ sở dữ liệu tạm trong bộ nhớ nên không đụng tới musicbox.db.
//   npm run demo:security                  in từng ca ra màn hình
//   npm run demo:security -- --step        dừng sau mỗi nhóm, bấm Enter để đi tiếp (khi thuyết trình)
//   npm run demo:security -- --md kq.md    ghi thêm bảng kết quả để đưa vào báo cáo
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { DEMO, seed } from '../src/seed.js';

/** Chạy mọi ca. `onCase(c)` và `onGroup(tên)` để in dần; trả về danh sách kết quả. */
export async function runSecurityDemo({ onCase = () => {}, onGroup = async () => {} } = {}) {
  const db = openDb(':memory:');
  seed(db);
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const one = (sql, ...a) => Object.values(db.prepare(sql).get(...a) ?? { x: null })[0];
  const session = async (c) => (await call('POST', '/auth/login', null, c)).body;
  const at = (h) => new Date(Date.now() + h * 3600000).toISOString();

  const cases = [];
  let group = '';
  const section = async (name) => { await onGroup(name); group = name; };
  /** `want`: mã HTTP mong đợi. `state`: [mô tả, giá trị mong đợi, giá trị thực tế] trong cơ sở dữ liệu sau thao tác. */
  const check = (kind, name, want, res, state) => {
    const ok = res.status === want && (!state || String(state[1]) === String(state[2]));
    const c = { group, kind, name, want, got: res.status, message: res.body?.error ?? '', state: state ? `${state[0]}: ${state[2]}` : '', ok };
    cases.push(c);
    onCase(c);
  };

  try {
    const customer = await session(DEMO.customer);
    const staff = await session(DEMO.staff);
    const manager = await session(DEMO.manager);
    const other = (await call('POST', '/auth/register', null, { full_name: 'Người Khác', email: 'khac@musicbox.test', password: 'Matkhau123' })).body;
    const room = one("SELECT id FROM rooms WHERE code = 'V01'");
    const book = (token, h, extra = {}) => call('POST', '/bookings', token, { room_id: room, start_at: at(h), end_at: at(h + 1), guests: 2, ...extra });
    const count = (table) => one(`SELECT COUNT(*) FROM ${table}`);

    await section('1. Xác thực và token');
    check('Hợp lệ', 'Khách xem hồ sơ của mình bằng token đúng', 200, await call('GET', '/auth/me', customer.access_token));
    check('Vi phạm', 'Gọi API không có token', 401, await call('GET', '/bookings'));
    const forged = jwt.sign({ role: 'manager' }, 'dev-only-secret-change-me', { subject: manager.user.id, expiresIn: '15m' });
    check('Vi phạm', 'Token quản lý giả, ký bằng khóa đoán được', 401, await call('GET', '/reports/summary', forged));
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: manager.user.id, role: 'manager' })).toString('base64url')}.`;
    check('Vi phạm', 'Token quản lý giả, khai alg = none', 401, await call('GET', '/reports/summary', none));

    await section('2. Phân quyền theo vai trò (kiểm tra tại API)');
    check('Hợp lệ', 'Quản lý xem báo cáo doanh thu', 200, await call('GET', '/reports/summary', manager.access_token));
    check('Vi phạm', 'Nhân viên xem báo cáo doanh thu', 403, await call('GET', '/reports/summary', staff.access_token));
    check('Vi phạm', 'Khách mở phòng cho khách vãng lai', 403, await call('POST', '/stays/walk-in', customer.access_token, { room_id: room, guest_name: 'X' }), ['Số phiên hát', 0, count('stays')]);
    const promote = await call('PATCH', '/auth/me', customer.access_token, { full_name: 'Lê Khách Hàng', role: 'manager' });
    check('Vi phạm', 'Khách tự gửi role = manager khi sửa hồ sơ (trường lạ bị bỏ qua)', 200, promote, ['Vai trò trong CSDL', 'customer', one('SELECT role FROM users WHERE id = ?', customer.user.id)]);

    await section('3. Quyền sở hữu dữ liệu (IDOR)');
    const mine = (await book(customer.access_token, 30)).body.booking;
    check('Hợp lệ', 'Khách xem đơn của mình', 200, await call('GET', `/bookings/${mine.id}`, customer.access_token));
    check('Vi phạm', 'Khách khác xem đơn này bằng đúng mã đơn (trả 404, không lộ đơn có tồn tại)', 404, await call('GET', `/bookings/${mine.id}`, other.access_token));
    check('Vi phạm', 'Khách khác hủy đơn này', 404, await call('POST', `/bookings/${mine.id}/cancel`, other.access_token), ['Trạng thái đơn', 'pending', one('SELECT status FROM bookings WHERE id = ?', mine.id)]);

    await section('4. Toàn vẹn nghiệp vụ');
    const cheap = await book(customer.access_token, 40, { total_estimate: 1, deposit: 1 });
    check('Vi phạm', 'Khách tự gửi giá 1đ khi đặt phòng (server tự tính giá)', 201, cheap, ['Giá lưu trong CSDL lớn hơn 1đ', true, one('SELECT total_estimate FROM bookings WHERE id = ?', cheap.body.booking.id) > 1]);
    const race = await Promise.all([book(customer.access_token, 50), book(other.access_token, 50)]);
    race.sort((a, b) => a.status - b.status);
    check('Hợp lệ', 'Hai khách cùng đặt một phòng một giờ: người thứ nhất được', 201, race[0]);
    check('Vi phạm', 'Người thứ hai bị từ chối', 409, race[1], ['Số đơn của khung giờ này', 1, one('SELECT COUNT(*) FROM bookings WHERE start_at = ?', race[0].body.booking.start_at)]);

    await section('5. Thao tác nhạy cảm: hoàn tiền');
    await call('POST', `/bookings/${mine.id}/pay-deposit`, customer.access_token, {});
    const pay = one("SELECT id FROM payments WHERE booking_id = ? AND kind = 'deposit'", mine.id);
    const refund = (token, password) => call('POST', `/payments/${pay}/refund`, token, { reason: 'Khách yêu cầu', password });
    const refunds = () => one("SELECT COUNT(*) FROM payments WHERE kind = 'refund'");
    check('Vi phạm', 'Nhân viên hoàn tiền', 403, await refund(staff.access_token, DEMO.staff.password), ['Số giao dịch hoàn', 0, refunds()]);
    check('Vi phạm', 'Quản lý hoàn tiền nhưng nhập sai mật khẩu xác nhận', 403, await refund(manager.access_token, 'sai-mat-khau'), ['Số giao dịch hoàn', 0, refunds()]);
    check('Hợp lệ', 'Quản lý hoàn tiền với mật khẩu đúng', 201, await refund(manager.access_token, DEMO.manager.password), ['Số giao dịch hoàn', 1, refunds()]);
    check('Vi phạm', 'Hoàn lại lần thứ hai cùng giao dịch', 409, await refund(manager.access_token, DEMO.manager.password), ['Số giao dịch hoàn', 1, refunds()]);

    await section('6. Dữ liệu đầu vào');
    check('Vi phạm', "SQL injection ở ô email: ' OR 1=1 --", 400, await call('POST', '/auth/login', null, { email: "' OR 1=1 --", password: 'x' }));
    const inject = await call('GET', `/customers?q=${encodeURIComponent("' OR '1'='1")}`, manager.access_token);
    check('Vi phạm', "SQL injection ở ô tìm khách: ' OR '1'='1 (coi là chữ thường)", 200, inject, ['Số khách tìm thấy', 0, inject.body.total]);
    const item = one("SELECT id FROM menu_items WHERE name = 'Snack'");
    const svg = Buffer.from('<svg onload="alert(1)"/>').toString('base64');
    check('Vi phạm', 'Tải tệp SVG chứa mã lên làm ảnh món', 400, await call('PUT', `/menu/${item}/image`, manager.access_token, { data: svg }), ['Loại ảnh đang lưu', 'image/jpeg', one('SELECT mime FROM menu_images WHERE item_id = ?', item)]);

    await section('7. Phiên đăng nhập');
    const first = await call('POST', '/auth/refresh', null, { refresh_token: other.refresh_token });
    check('Hợp lệ', 'Đổi refresh token lấy token mới', 200, first);
    const live = () => one('SELECT COUNT(*) FROM refresh_tokens WHERE user_id = ? AND revoked = 0', other.user.id);
    check('Vi phạm', 'Dùng lại refresh token cũ (như khi bị đánh cắp): thu hồi mọi phiên', 401, await call('POST', '/auth/refresh', null, { refresh_token: other.refresh_token }), ['Số phiên còn hiệu lực', 0, live()]);
    check('Vi phạm', 'Token mới của phiên đó cũng không dùng được nữa', 401, await call('POST', '/auth/refresh', null, { refresh_token: first.body.refresh_token }));
    await call('PATCH', `/users/${other.user.id}`, manager.access_token, { active: false, confirm_password: DEMO.manager.password });
    check('Vi phạm', 'Tài khoản vừa bị khóa dùng tiếp access token còn hạn', 401, await call('GET', '/auth/me', first.body.access_token));

    await section('8. Lưu trữ bí mật trong cơ sở dữ liệu');
    const login = await call('POST', '/auth/login', null, DEMO.staff);
    check('Hợp lệ', 'Đăng nhập đúng; mật khẩu trong CSDL chỉ là chuỗi băm scrypt', 200, login, ['Dạng lưu', 'scrypt$', one('SELECT substr(password_hash, 1, 7) FROM users WHERE id = ?', staff.user.id)]);
    check('Hợp lệ', 'Refresh token trong CSDL chỉ là bản băm', 200, login, ['Số dòng chứa token gốc', 0, one('SELECT COUNT(*) FROM refresh_tokens WHERE token_hash = ?', login.body.refresh_token)]);

    await section('9. Chống dò mật khẩu');
    let last;
    for (let i = 1; i <= 5; i++) last = await call('POST', '/auth/login', null, { ...DEMO.customer, password: `doan-${i}` });
    check('Vi phạm', 'Nhập sai mật khẩu lần thứ 5: khóa 15 phút', 429, last, ['Số lần sai ghi nhận', 5, one('SELECT fails FROM login_attempts WHERE email = ?', DEMO.customer.email)]);
    check('Vi phạm', 'Đang bị khóa, nhập đúng mật khẩu cũng bị chặn', 429, await call('POST', '/auth/login', null, DEMO.customer));
    for (let i = 0; i < 20; i++) last = await call('POST', '/auth/change-password', staff.access_token, { old_password: `doan-${i}`, new_password: 'Matkhaumoi1' });
    check('Vi phạm', 'Có token nhân viên, dò mật khẩu cũ qua API đổi mật khẩu', 429, last, ['Lần đổi mật khẩu thành công', 0, one("SELECT COUNT(*) FROM audit_logs WHERE action = 'auth.change_password'")]);
    check('Hợp lệ', 'Quản lý xem nhật ký: các lần tấn công đều được ghi lại', 200, await call('GET', '/audit?group=auth', manager.access_token), ['Có dòng khóa đăng nhập', 1, one("SELECT COUNT(*) FROM audit_logs WHERE action = 'auth.login_locked'")]);
    return cases;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const step = args.includes('--step');
  const md = args.includes('--md') ? args[args.indexOf('--md') + 1] : null;
  const rl = step ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  const paint = (code, s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
  let shown = false;
  const cases = await runSecurityDemo({
    onGroup: async (name) => {
      if (step && shown) await rl.question(paint(2, '\n  Enter để sang phần tiếp theo '));
      shown = true;
      console.log(`\n${paint(1, name)}`);
    },
    onCase: (c) => {
      console.log(`  ${c.ok ? paint(32, 'ĐẠT ') : paint(31, 'SAI ')} [${c.kind}] ${c.name}`);
      console.log(`        mong đợi HTTP ${c.want}, thực tế HTTP ${c.got}${c.message ? ` "${c.message}"` : ''}${c.state ? ` | ${c.state}` : ''}`);
    },
  });
  rl?.close();
  const bad = cases.filter((c) => !c.ok).length;
  const valid = cases.filter((c) => c.kind === 'Hợp lệ').length;
  console.log(`\n${cases.length} ca (${valid} hợp lệ, ${cases.length - valid} vi phạm): ${cases.length - bad} đạt, ${bad} sai.`);
  if (md) {
    const cell = (s) => String(s).replaceAll('|', '\\|');
    const rows = cases.map((c, i) => `| ${i + 1} | ${cell(c.group.replace(/^\d+\. /, ''))} | ${c.kind} | ${cell(c.name)} | HTTP ${c.want} | HTTP ${c.got}${c.message ? `: ${cell(c.message)}` : ''} | ${cell(c.state)} | ${c.ok ? 'Đạt' : 'Sai'} |`);
    writeFileSync(md, ['| STT | Cơ chế | Loại ca | Kịch bản | Mong đợi | Thực tế | Dữ liệu sau thao tác | Kết quả |', '|---|---|---|---|---|---|---|---|', ...rows, ''].join('\n'));
    console.log(`Đã ghi bảng vào ${md}`);
  }
  process.exitCode = bad ? 1 : 0;
}
