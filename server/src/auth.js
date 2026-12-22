import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { forbidden, unauthorized, uuid, nowIso } from './errors.js';
import { ipGuard, ipFail } from './ratelimit.js';

export const config = {
  // Không đặt JWT_SECRET (chỉ được phép khi phát triển) thì sinh khóa ngẫu nhiên cho mỗi lần chạy: không có khóa nào nằm
  // trong mã nguồn để giả token. Khởi động lại server thì access token cũ hỏng, app tự lấy token mới bằng refresh token.
  jwtSecret: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
  accessTtl: '15m',
  refreshDays: 7,
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function signAccess(user) {
  return jwt.sign({ role: user.role }, config.jwtSecret, {
    subject: user.id,
    expiresIn: config.accessTtl,
    algorithm: 'HS256',
  });
}

export function issueRefresh(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + config.refreshDays * 86400000).toISOString();
  db.prepare(
    'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?,?)',
  ).run(uuid(), userId, sha256(token), expires, nowIso());
  return token;
}

export function publicUser(u) {
  return { id: u.id, full_name: u.full_name, email: u.email, phone: u.phone, role: u.role };
}

/** Middleware: yêu cầu Bearer token hợp lệ, nạp req.user từ DB. */
export function authenticate(db) {
  return (req, _res, next) => {
    const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/);
    if (!m) throw unauthorized('Thiếu token');
    let payload;
    try {
      payload = jwt.verify(m[1], config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw unauthorized('Token không hợp lệ hoặc đã hết hạn');
    }
    const user = db
      .prepare('SELECT id, full_name, email, phone, role, active FROM users WHERE id = ?')
      .get(payload.sub);
    if (!user || !user.active) throw unauthorized('Tài khoản không tồn tại hoặc đã bị khóa');
    req.user = user;
    next();
  };
}

/** Middleware: chỉ cho phép các vai trò liệt kê. Kiểm tra ở server, không tin client. */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };

export const isStaff = (u) => u.role === 'staff' || u.role === 'manager';

/**
 * Xác nhận lại mật khẩu của người đang thao tác (MASVS AUTH-3) cho việc nhạy cảm:
 * hoàn tiền, tạo/khóa tài khoản, đổi vai trò. Trả 403 (không phải 401, để app không tự refresh token).
 * Sai mật khẩu tính vào giới hạn theo IP, nên token bị đánh cắp không dò mật khẩu qua đây được.
 */
export function requirePassword(db, req, password) {
  ipGuard(db, req.ip);
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!password || !row || !verifyPassword(password, row.password_hash)) {
    ipFail(db, req.ip);
    throw forbidden('Cần nhập đúng mật khẩu của bạn để xác nhận thao tác này');
  }
}
