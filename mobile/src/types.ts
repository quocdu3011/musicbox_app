export type Role = 'customer' | 'staff' | 'manager';

export interface User {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: Role;
  active?: boolean;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  user: User;
}

export type RoomStatus = 'available' | 'occupied' | 'cleaning' | 'maintenance';

export interface Room {
  id: string;
  code: string;
  status: RoomStatus;
  room_type: string;
  capacity: number;
  price_per_hour?: number;
  available?: boolean;
  price_estimate?: number;
  deposit_estimate?: number;
  stay_id?: string | null;
  checkin_at?: string | null;
  end_at?: string | null;
  guest_name?: string | null;
  customer_name?: string | null;
  next_booking?: { id: string; start_at: string; customer_name: string | null } | null;
}

export type BookingStatus = 'pending' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled';

export interface Booking {
  id: string;
  user_id: string | null;
  guest_name: string | null;
  guest_phone: string | null;
  room_id: string;
  room_code: string;
  room_type: string;
  start_at: string;
  end_at: string;
  guests: number;
  status: BookingStatus;
  total_estimate: number;
  deposit: number;
  note: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  created_at: string;
}

/** Phiên hát của đơn, phần khách được xem. */
export type BookingStay = Pick<Stay, 'id' | 'status' | 'checkin_at' | 'checkout_at' | 'end_at' | 'paid' | 'total_amount' | 'discount' | 'promo_code' | 'points_used' | 'deposit_paid' | 'amount_due' | 'refund_due' | 'items_total'> & {
  items: Pick<StayItem, 'id' | 'name' | 'unit_price' | 'qty'>[];
};

export interface BookingDetail {
  booking: Booking;
  payments: Payment[];
  stay?: BookingStay | null;
  /** Hạn đặt cọc của đơn đang giữ chỗ. */
  pay_before?: string | null;
  /** Đơn còn hủy được: tiền cọc đang giữ và hạn hủy để được hoàn. */
  cancel?: { held: number; free_until: string } | null;
}

export interface Payment {
  id: string;
  booking_id: string | null;
  stay_id: string | null;
  kind: 'deposit' | 'final' | 'refund';
  amount: number;
  method: 'cash' | 'transfer' | 'sandbox';
  status: string;
  ref: string | null;
  created_at: string;
  room_code?: string | null;
  customer_name?: string | null;
  /** Tổng đã hoàn trong cùng phạm vi (cọc của đơn hoặc hóa đơn của phiên). */
  refunded?: number;
}

export interface Stay {
  id: string;
  booking_id: string;
  room_id: string;
  room_code: string;
  room_type: string;
  price_per_hour: number;
  status: 'active' | 'completed';
  checkin_at: string;
  checkout_at: string | null;
  start_at: string;
  end_at: string;
  guests: number;
  note?: string | null;
  customer_name: string | null;
  total_amount: number | null;
  deposit_paid: number | null;
  amount_due: number | null;
  refund_due: number | null;
  paid: number;
  items?: StayItem[];
  items_total?: number;
  discount?: number;
  promo_code?: string | null;
  points_used?: number;
}

export interface StayItem {
  id: string;
  menu_item_id: string;
  name: string;
  unit_price: number;
  qty: number;
  voided: number;
}

export interface MenuItem {
  id: string;
  name: string;
  category: 'drink' | 'food' | 'other';
  price: number;
  cost: number;
  stock: number | null;
  active: boolean;
  /** Đường dẫn tương đối trên server, đổi mỗi khi thay ảnh; null nếu chưa có ảnh. */
  image?: string | null;
}

export interface Shift {
  id: string;
  user_id: string;
  full_name?: string;
  start_at: string;
  end_at: string;
  opened_at: string | null;
  closed_at: string | null;
  status: 'scheduled' | 'open' | 'closed';
  note: string | null;
  cash_expected?: number | null;
  cash_counted?: number | null;
}

export interface RoomType {
  id: string;
  name: string;
  capacity: number;
  price_per_hour: number;
}

export interface AuditLog {
  id: string;
  user_id: string | null;
  full_name: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  detail: unknown;
  ip: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  entity: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface Promo {
  id: string;
  code: string;
  kind: 'percent' | 'fixed';
  value: number;
  min_total: number;
  max_uses: number | null;
  used_count: number;
  valid_from: string | null;
  valid_to: string | null;
  active: boolean;
}

export interface BillPreview {
  room: number;
  items: number;
  gross: number;
  discount: number;
  payable: number;
  promo_error: string | null;
  points_balance: number | null;
  points_used: number;
}

export interface Customer {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  active: boolean;
  created_at: string;
  visits: number;
  spent: number;
  points: number;
  last_visit: string | null;
}

export interface Kpis {
  revenue: number;
  expenses: number;
  cogs: number;
  profit: number;
  stays: number;
  avg_bill: number;
  occupancy_rate: number;
  bookings: number;
  cancelled: number;
  cancel_rate: number;
}

export interface Overview {
  days: number;
  group: 'hour' | 'day';
  current: Kpis;
  previous: Kpis;
  /** group 'hour' chỉ có doanh thu; 'day' có đủ chi phí, giá vốn, lãi. */
  series: { period: string; revenue: number; expenses?: number; cogs?: number; profit?: number }[];
  methods: { key: string; amount: number }[];
  expenses: { key: string; amount: number }[];
  busy: { dow: number; hour: number; n: number }[];
}

export interface Attention {
  low_stock: { id: string; name: string; stock: number }[];
  overdue_stays: { id: string; room_code: string; end_at: string; customer_name: string | null }[];
  unpaid_stays: { id: string; room_code: string; amount_due: number; refund_due: number; customer_name: string | null }[];
  pending_bookings: { id: string; room_code: string; start_at: string; deposit: number; customer_name: string | null }[];
}

export interface LoyaltyView {
  balance: number;
  rules: { earn_per_vnd: number; point_value_vnd: number; max_share: number };
  history: { id: string; delta: number; reason: 'earn' | 'redeem'; stay_id: string | null; created_at: string }[];
}
