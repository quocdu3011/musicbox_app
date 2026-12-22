// Gắn ảnh mẫu cho các món mẫu chưa có ảnh trong CSDL đang dùng. Không đụng tới ảnh đã có.
import { existsSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { addSampleImages } from '../src/seed.js';

const file = process.env.DB_FILE || 'musicbox.db';
if (!existsSync(file)) {
  console.error(`Chưa có ${file}. Hãy chạy server một lần để tạo dữ liệu gốc.`);
  process.exit(1);
}
console.log(`Đã gắn ảnh cho ${addSampleImages(openDb(file))} món.`);
