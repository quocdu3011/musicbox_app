import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','staff','manager')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  capacity INTEGER NOT NULL,
  price_per_hour INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  room_type_id TEXT NOT NULL REFERENCES room_types(id),
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','occupied','cleaning','maintenance'))
);

CREATE TABLE IF NOT EXISTS price_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  start_hour REAL NOT NULL,
  end_hour REAL NOT NULL,
  multiplier REAL NOT NULL,
  weekend_only INTEGER NOT NULL DEFAULT 0
);

-- date: 'YYYY-MM-DD' (một ngày) hoặc 'MM-DD' (lặp hằng năm), theo giờ địa phương UTC+7.
CREATE TABLE IF NOT EXISTS holidays (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  multiplier REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  guest_name TEXT,
  guest_phone TEXT,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  guests INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','checked_in','completed','cancelled')),
  total_estimate INTEGER NOT NULL,
  deposit INTEGER NOT NULL,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_room_time ON bookings(room_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);

CREATE TABLE IF NOT EXISTS stays (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  room_id TEXT NOT NULL REFERENCES rooms(id),
  staff_id TEXT REFERENCES users(id),
  checkin_at TEXT NOT NULL,
  checkout_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('active','completed')),
  total_amount INTEGER,
  deposit_paid INTEGER,
  amount_due INTEGER,
  refund_due INTEGER,
  paid INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT REFERENCES bookings(id),
  stay_id TEXT REFERENCES stays(id),
  user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('deposit','final','refund')),
  amount INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','sandbox')),
  status TEXT NOT NULL DEFAULT 'paid',
  ref TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  opened_at TEXT,
  closed_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('scheduled','open','closed')),
  note TEXT
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  email TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'drink',
  price INTEGER NOT NULL CHECK (price >= 0),
  stock INTEGER CHECK (stock IS NULL OR stock >= 0), -- NULL = không theo dõi tồn kho
  active INTEGER NOT NULL DEFAULT 1
);

-- Ảnh món để riêng: danh sách thực đơn không phải đọc dữ liệu ảnh.
CREATE TABLE IF NOT EXISTS menu_images (
  item_id TEXT PRIMARY KEY REFERENCES menu_items(id),
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL
);

-- Tên và đơn giá được chép vào dòng gọi món để hóa đơn không đổi khi thực đơn đổi giá.
CREATE TABLE IF NOT EXISTS stay_items (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id),
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
  name TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 99),
  voided INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stay_items_stay ON stay_items(stay_id);

-- dedupe_key chống tạo trùng khi job quét chạy lại (INSERT OR IGNORE).
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  dedupe_key TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);

-- spent_on: ngày chi theo giờ địa phương (YYYY-MM-DD). Hủy chi phí là hủy mềm (voided) để còn đối soát.
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  spent_on TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('rent','salary','utilities','supplies','maintenance','other')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  note TEXT,
  created_by TEXT REFERENCES users(id),
  voided INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(spent_on);

-- kind 'percent': value 1-100; 'fixed': số tiền VND. max_uses NULL = không giới hạn lượt.
CREATE TABLE IF NOT EXISTS promo_codes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('percent','fixed')),
  value INTEGER NOT NULL CHECK (value > 0),
  min_total INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  valid_from TEXT,
  valid_to TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

-- Sổ cái điểm thân thiết: chỉ ghi thêm, không sửa/xóa. Số dư = SUM(delta).
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  delta INTEGER NOT NULL CHECK (delta != 0),
  reason TEXT NOT NULL CHECK (reason IN ('earn','redeem')),
  stay_id TEXT REFERENCES stays(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loyalty_user ON loyalty_ledger(user_id, created_at);

CREATE TABLE IF NOT EXISTS login_ip_attempts (
  ip TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  window_start TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
`;

/** Thêm cột nếu chưa có. CREATE TABLE IF NOT EXISTS không đụng tới bảng đã tồn tại trong DB cũ. */
export function ensureColumn(db, table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

export function openDb(file = process.env.DB_FILE || 'musicbox.db') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  // Giá vốn món (chép vào dòng gọi món lúc gọi, giống unit_price). Thêm bằng ensureColumn cho cả DB cũ.
  ensureColumn(db, 'menu_items', 'cost', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'stay_items', 'unit_cost', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'stays', 'discount', 'INTEGER NOT NULL DEFAULT 0'); // giảm giá khi check-out; total_amount là số phải trả sau giảm
  ensureColumn(db, 'stays', 'promo_code', 'TEXT');
  ensureColumn(db, 'stays', 'points_used', 'INTEGER NOT NULL DEFAULT 0'); // điểm đã đổi; phần giảm của điểm nằm trong discount
  // Đối soát tiền mặt cuối ca. NULL = ca chưa đóng, chưa đếm, hoặc đóng trước khi có hai cột này.
  ensureColumn(db, 'shifts', 'cash_expected', 'INTEGER');
  ensureColumn(db, 'shifts', 'cash_counted', 'INTEGER');
  return db;
}

/** Chạy fn trong một transaction (khóa ghi ngay từ đầu để tránh race khi đặt phòng). */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
