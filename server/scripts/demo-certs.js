// Tạo bộ chứng chỉ cho buổi demo HTTPS + SSL pinning, và cấu hình bản build "demo" của app theo bộ đó.
//   npm run demo:certs [-- 192.168.1.10]    thêm IP máy tính trong mạng LAN nếu demo bằng điện thoại thật
// Tạo ra: CA riêng, chứng chỉ thật của server, và một chứng chỉ GIẢ do cùng CA ký, đúng địa chỉ, chỉ khác khóa.
// Chứng chỉ giả qua được bước kiểm tra CA thông thường, nên khi app từ chối nó thì đó là nhờ ghim khóa.
import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../certs/', import.meta.url));
const android = fileURLToPath(new URL('../../mobile/android/', import.meta.url));
const host = process.argv[2] ?? '10.0.2.2'; // 10.0.2.2: máy tính nhìn từ emulator Android
if (!isIP(host)) {
  console.error(`"${host}" không phải địa chỉ IP`);
  process.exit(1);
}
if (existsSync(`${dir}ca.key`) && !process.argv.includes('--force')) {
  console.error('Đã có server/certs. Thêm --force để tạo lại (phải build lại app demo).');
  process.exit(1);
}
const candidates = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'];
const openssl = candidates.find((c) => spawnSync(c, ['version']).status === 0);
if (!openssl) {
  console.error('Cần có openssl (đi kèm Git for Windows).');
  process.exit(1);
}
const run = (...args) => {
  const r = spawnSync(openssl, args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`openssl ${args[0]}: ${r.stderr}`);
};
mkdirSync(dir, { recursive: true });
run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '365', '-subj', '/CN=MusicBox Demo CA',
  '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign');
writeFileSync(`${dir}san.ext`, `subjectAltName=IP:${host},IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n`);
for (const name of ['server', 'fake']) {
  run('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', '/CN=MusicBox API');
  run('x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '365', '-extfile', 'san.ext', '-out', `${name}.crt`);
}
run('genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', 'backup.key'); // khóa dự phòng để đổi chứng chỉ sau này

const pin = (file) => `sha256/${createHash('sha256').update(createPublicKey(readFileSync(dir + file)).export({ type: 'spki', format: 'der' })).digest('base64')}`;
writeFileSync(`${android}demo.properties`, `# Do server/scripts/demo-certs.js tạo\npinHost=${host}\npins=${pin('server.key')},${pin('backup.key')}\n`);
mkdirSync(`${android}app/src/demo/res/raw`, { recursive: true });
copyFileSync(`${dir}ca.crt`, `${android}app/src/demo/res/raw/demo_ca.crt`);
console.log(`Xong, cho địa chỉ ${host}.
  Khóa server được ghim: ${pin('server.key')}
  Khóa của server giả:   ${pin('fake.key')} (không ghim)
Tiếp theo: build app bản demo (mobile/PINNING.md), rồi npm run demo:https hoặc npm run demo:https:fake.`);
if (host !== '10.0.2.2') console.log(`Nhớ đổi PROD_URL trong mobile/src/config.ts thành https://${host}:3443`);
