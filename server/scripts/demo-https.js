// Chạy server qua HTTPS ở cổng 3443 bằng bộ chứng chỉ demo. `--fake`: đóng vai server giả (chứng chỉ hợp lệ nhưng sai khóa).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const name = process.argv.includes('--fake') ? 'fake' : 'server';
const file = (ext) => fileURLToPath(new URL(`../certs/${name}.${ext}`, import.meta.url));
if (!existsSync(file('crt'))) {
  console.error('Chưa có chứng chỉ. Chạy: npm run demo:certs');
  process.exit(1);
}
process.env.TLS_KEY = file('key');
process.env.TLS_CERT = file('crt');
process.env.PORT ??= '3443';
if (name === 'fake') {
  process.env.DB_FILE = ':memory:'; // server giả không được đụng tới dữ liệu thật
  console.log('*** ĐANG ĐÓNG VAI SERVER GIẢ: app phải từ chối kết nối ***');
}
await import('../src/index.js');
