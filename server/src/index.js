import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { seed } from './seed.js';
import { expireBookings, sendReminders } from './services.js';

const db = openDb();
if (process.env.NODE_ENV !== 'production') seed(db);
// HS256 cần khóa đủ dài (≥ 32 ký tự), nếu không có thể bị dò ngoại tuyến từ một token bất kỳ.
if (process.env.NODE_ENV === 'production' && (process.env.JWT_SECRET ?? '').length < 32) {
  console.error('Production cần JWT_SECRET dài ít nhất 32 ký tự (ví dụ: openssl rand -hex 32)');
  process.exit(1);
}

if (!process.env.JWT_SECRET) {
  console.warn('Chưa đặt JWT_SECRET: dùng khóa ngẫu nhiên cho lần chạy này (chỉ khi phát triển).');
}

const sweep = () => {
  try {
    expireBookings(db);
    sendReminders(db);
  } catch (e) {
    console.error('sweep', e);
  }
};
sweep();
setInterval(sweep, 60000).unref();

const port = Number(process.env.PORT || 3000);
const { TLS_KEY, TLS_CERT } = process.env;
const tls = Boolean(TLS_KEY && TLS_CERT);
// Production phải đi qua HTTPS: tự chạy TLS (TLS_KEY + TLS_CERT) hoặc đứng sau proxy đã kết thúc TLS (TRUST_PROXY).
if (process.env.NODE_ENV === 'production' && !tls && !process.env.TRUST_PROXY) {
  console.error('Production cần HTTPS: đặt TLS_KEY và TLS_CERT, hoặc TRUST_PROXY khi chạy sau reverse proxy');
  process.exit(1);
}
const app = createApp(db);
const server = tls
  ? https.createServer({ key: readFileSync(TLS_KEY), cert: readFileSync(TLS_CERT), minVersion: 'TLSv1.2' }, app)
  : http.createServer(app);
server.listen(port, '0.0.0.0', () => console.log(`MusicBox API chạy tại ${tls ? 'https' : 'http'}://localhost:${port}`));
