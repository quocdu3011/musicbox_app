import express from 'express';
import cors from 'cors';
import { HttpError } from './errors.js';
import { authenticate, requireRole } from './auth.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import roomRoutes from './routes/rooms.js';
import bookingRoutes from './routes/bookings.js';
import stayRoutes from './routes/stays.js';
import paymentRoutes from './routes/payments.js';
import shiftRoutes from './routes/shifts.js';
import reportRoutes from './routes/reports.js';
import auditRoutes from './routes/audit.js';
import menuRoutes, { menuImage } from './routes/menu.js';
import notificationRoutes from './routes/notifications.js';
import expenseRoutes from './routes/expenses.js';
import promoRoutes from './routes/promos.js';
import loyaltyRoutes from './routes/loyalty.js';
import customerRoutes from './routes/customers.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  // Chỉ tin X-Forwarded-For khi có cấu hình, nếu không client giả được req.ip để né giới hạn.
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
  // App React Native không cần CORS; chỉ bật cho các origin khai báo rõ (vd. bản web nội bộ).
  const origins = (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  if (origins.length) app.use(cors({ origin: origins }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000'); // chỉ khi kết nối thực sự là HTTPS
    if (req.path.startsWith('/auth')) res.set('Cache-Control', 'no-store');
    next();
  });

  const auth = authenticate(db);
  const staff = requireRole('staff', 'manager');
  const manager = requireRole('manager');

  // Riêng ảnh món được gửi tới 1 MB, và chỉ đọc nội dung sau khi đã xác thực quản lý.
  app.put('/menu/:id/image', auth, manager, express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.get('/menu-images/:id', menuImage(db));
  app.use('/auth', authRoutes(db));
  app.use('/rooms', auth, roomRoutes(db));
  app.use('/bookings', auth, bookingRoutes(db));
  app.use('/payments', auth, paymentRoutes(db));
  app.use('/notifications', auth, notificationRoutes(db));
  app.use('/loyalty', auth, loyaltyRoutes(db));
  app.use('/stays', auth, staff, stayRoutes(db));
  app.use('/shifts', auth, staff, shiftRoutes(db));
  app.use('/menu', auth, staff, menuRoutes(db, { manager }));
  app.use('/users', auth, manager, userRoutes(db));
  app.use('/customers', auth, manager, customerRoutes(db));
  app.use('/reports', auth, manager, reportRoutes(db));
  app.use('/audit', auth, manager, auditRoutes(db));
  app.use('/expenses', auth, manager, expenseRoutes(db));
  app.use('/promos', auth, manager, promoRoutes(db));

  app.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, details: err.details });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON không hợp lệ' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn' });
    console.error(err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  });

  return app;
}
