import React from 'react';
import Armchair from 'lucide-react-native/icons/armchair';
import BadgePercent from 'lucide-react-native/icons/badge-percent';
import Banknote from 'lucide-react-native/icons/banknote';
import Bell from 'lucide-react-native/icons/bell';
import Calendar from 'lucide-react-native/icons/calendar';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Check from 'lucide-react-native/icons/check';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import CircleAlert from 'lucide-react-native/icons/circle-alert';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import Clock from 'lucide-react-native/icons/clock';
import CreditCard from 'lucide-react-native/icons/credit-card';
import DoorOpen from 'lucide-react-native/icons/door-open';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';
import Gift from 'lucide-react-native/icons/gift';
import House from 'lucide-react-native/icons/house';
import Info from 'lucide-react-native/icons/info';
import LayoutDashboard from 'lucide-react-native/icons/layout-dashboard';
import LogOut from 'lucide-react-native/icons/log-out';
import Mic from 'lucide-react-native/icons/mic';
import Minus from 'lucide-react-native/icons/minus';
import Moon from 'lucide-react-native/icons/moon';
import Music from 'lucide-react-native/icons/music';
import Package from 'lucide-react-native/icons/package';
import Pencil from 'lucide-react-native/icons/pencil';
import Percent from 'lucide-react-native/icons/percent';
import Phone from 'lucide-react-native/icons/phone';
import Plus from 'lucide-react-native/icons/plus';
import Receipt from 'lucide-react-native/icons/receipt';
import ScrollText from 'lucide-react-native/icons/scroll-text';
import Search from 'lucide-react-native/icons/search';
import Settings from 'lucide-react-native/icons/settings';
import Smartphone from 'lucide-react-native/icons/smartphone';
import Sparkles from 'lucide-react-native/icons/sparkles';
import SprayCan from 'lucide-react-native/icons/spray-can';
import Star from 'lucide-react-native/icons/star';
import Sun from 'lucide-react-native/icons/sun';
import Tag from 'lucide-react-native/icons/tag';
import TrendingDown from 'lucide-react-native/icons/trending-down';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import User from 'lucide-react-native/icons/user';
import Users from 'lucide-react-native/icons/users';
import Utensils from 'lucide-react-native/icons/utensils';
import Wallet from 'lucide-react-native/icons/wallet';
import Wrench from 'lucide-react-native/icons/wrench';
import X from 'lucide-react-native/icons/x';
import { useTheme } from './theme';

// Import từng icon (không import "thùng" lucide-react-native): Metro không tree-shake nên import cả thùng làm bundle phình ~2 MB.
// Bộ icon duy nhất của app (Lucide): nét 2px, đồng nhất, đổi màu theo chủ đề. Thêm icon ở đây, không import rải rác.
export const ICONS = {
  armchair: Armchair, 'badge-percent': BadgePercent, banknote: Banknote, bell: Bell, calendar: Calendar,
  'calendar-days': CalendarDays, check: Check, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, 'circle-alert': CircleAlert,
  'circle-check': CircleCheck, 'clipboard-list': ClipboardList, clock: Clock, 'credit-card': CreditCard,
  'door-open': DoorOpen, eye: Eye, 'eye-off': EyeOff, gift: Gift, house: House, info: Info, dashboard: LayoutDashboard, 'log-out': LogOut,
  mic: Mic, minus: Minus, moon: Moon, music: Music, package: Package, pencil: Pencil, percent: Percent, phone: Phone, plus: Plus, receipt: Receipt,
  'scroll-text': ScrollText, search: Search, settings: Settings, smartphone: Smartphone, sparkles: Sparkles,
  'spray-can': SprayCan, star: Star, sun: Sun, tag: Tag, 'trending-down': TrendingDown, 'trending-up': TrendingUp, 'triangle-alert': TriangleAlert,
  user: User, users: Users, utensils: Utensils, wallet: Wallet, wrench: Wrench, x: X,
} as const;

export type IconName = keyof typeof ICONS;

/** Icon trang trí: ẩn với trình đọc màn hình (ý nghĩa nằm ở nhãn chữ của nút/hàng chứa nó). */
export function Icon({ name, size = 20, color, strokeWidth = 2 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const { c } = useTheme();
  const Cmp = ICONS[name];
  return (
    <Cmp
      size={size}
      color={color ?? c.text}
      strokeWidth={strokeWidth}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
