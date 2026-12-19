import React, { useEffect, useState } from 'react';
import { BackHandler, View } from 'react-native';
import type { AuditLog, MenuItem, Promo, RoomType, Shift, User } from '../types';
import { del, patch, post } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, Button, Card, Chip, Empty, ErrorBox, Field, H, KV, Row, Screen, Stepper, T, ListRow, LoadMore, ProgressBar, confirm, useAction, useGet, usePaged, usePasswordPrompt } from '../ui';
import { EXPENSE_LABEL, ROLE_LABEL, ROOM_STATUS, dowLabel, fmtDateTime, fmtTime, isValidDate, isValidHolidayDate, isoDateVn, money, vnToIso } from '../format';
import type { IconName } from '../icons';
import { space, useTheme } from '../theme';

interface Summary {
  date: string;
  revenue_today: number;
  bookings_today: number;
  active_stays: number;
  rooms: { status: string; n: number }[];
}
interface RevenueRow { period: string; gross: number; refunds: number; net: number }
interface RoomRow { room_code: string; room_type: string; stays: number; billed: number; items_total: number; room_total: number }
interface ProfitReport { totals: { revenue: number; expenses: number; cogs: number; profit: number } }
interface StaffRow { user_id: string; full_name: string; transactions: number; net: number }
interface Occupancy { used_hours: number; capacity_hours: number; occupancy_rate: number; days: number }

function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
  const ratio = max > 0 && value > 0 ? Math.max(0.02, value / max) : 0;
  return <View style={{ marginTop: 4 }}><ProgressBar value={ratio} color={color} /></View>;
}

export function DashboardScreen() {
  const { c } = useTheme();
  const from = isoDateVn(-6);
  const to = isoDateVn(0);
  const sum = useGet<Summary>('/reports/summary');
  const rev = useGet<{ total_net: number; rows: RevenueRow[] }>(`/reports/revenue?from=${from}&to=${to}`);
  const rooms = useGet<{ rows: RoomRow[] }>(`/reports/by-room?from=${from}&to=${to}`);
  const staff = useGet<{ rows: StaffRow[] }>(`/reports/by-staff?from=${from}&to=${to}`);
  const occ = useGet<Occupancy>(`/reports/occupancy?from=${from}&to=${to}`);
  const profit = useGet<ProfitReport>(`/reports/profit?from=${from}&to=${to}`);
  const reload = () => { sum.reload(); rev.reload(); rooms.reload(); staff.reload(); occ.reload(); profit.reload(); };
  const maxRev = Math.max(0, ...(rev.data?.rows.map(r => r.net) ?? [0]));
  const maxRoom = Math.max(0, ...(rooms.data?.rows.map(r => r.billed) ?? [0]));
  const err = sum.error || rev.error;

  return (
    <Screen onRefresh={reload} refreshing={sum.loading}>
      {err ? <ErrorBox message={err} onRetry={reload} /> : null}
      {sum.data ? (
        <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <Card style={{ width: '48.5%' }}>
            <T muted>Doanh thu hôm nay</T>
            <T bold size={20} color={c.primaryText}>{money(sum.data.revenue_today)}</T>
          </Card>
          <Card style={{ width: '48.5%' }}>
            <T muted>Đang hát</T>
            <T bold size={20}>{sum.data.active_stays} phòng</T>
          </Card>
          <Card style={{ width: '48.5%' }}>
            <T muted>Đơn hôm nay</T>
            <T bold size={20}>{sum.data.bookings_today}</T>
          </Card>
          <Card style={{ width: '48.5%' }}>
            <T muted>Công suất 7 ngày</T>
            <T bold size={20}>{occ.data ? `${Math.round(occ.data.occupancy_rate * 100)}%` : '—'}</T>
          </Card>
        </Row>
      ) : null}

      <H>Doanh thu 7 ngày (thực thu)</H>
      <Card>
        {rev.data?.rows.length === 0 ? <Empty text="Chưa có giao dịch" /> : null}
        {rev.data?.rows.map(r => (
          <View key={r.period} style={{ marginBottom: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>{r.period.slice(5).split('-').reverse().join('/')}</T>
              <T bold>{money(r.net)}</T>
            </Row>
            <Bar value={r.net} max={maxRev} />
          </View>
        ))}
        {rev.data ? <KV k="Tổng" v={money(rev.data.total_net)} bold /> : null}
      </Card>

      <H>Lãi / lỗ 7 ngày</H>
      <Card>
        {profit.data ? (
          <>
            <KV k="Doanh thu thực thu" v={money(profit.data.totals.revenue)} />
            <KV k="Chi phí vận hành" v={`− ${money(profit.data.totals.expenses)}`} />
            <KV k="Giá vốn đồ ăn / uống" v={`− ${money(profit.data.totals.cogs)}`} />
            <KV k={profit.data.totals.profit >= 0 ? 'Lãi' : 'Lỗ'} v={money(Math.abs(profit.data.totals.profit))} bold />
          </>
        ) : (
          <Empty text="Đang tải…" />
        )}
      </Card>

      <H>Theo phòng (tiền giờ + đồ ăn/uống)</H>
      <Card>
        {rooms.data?.rows.map(r => (
          <View key={r.room_code} style={{ marginBottom: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>{r.room_code} · {r.room_type} ({r.stays} lượt)</T>
              <T bold>{money(r.billed)}</T>
            </Row>
            <T muted size={12}>Giờ hát {money(r.room_total)} · Đồ ăn/uống {money(r.items_total)}</T>
            <Bar value={r.billed} max={maxRoom} color={c.accent} />
          </View>
        ))}
      </Card>

      <H>Theo nhân viên</H>
      <Card>
        {staff.data?.rows.map(r => <KV key={r.user_id} k={`${r.full_name} (${r.transactions} gd)`} v={money(r.net)} />)}
      </Card>
    </Screen>
  );
}

type Tab = 'users' | 'rooms' | 'menu' | 'expenses' | 'promos' | 'shifts' | 'prices' | 'audit';

const SECTIONS: { title: string; items: { tab: Tab; icon: IconName; title: string; subtitle: string }[] }[] = [
  {
    title: 'Vận hành',
    items: [
      { tab: 'rooms', icon: 'door-open', title: 'Phòng', subtitle: 'Thêm phòng, loại phòng' },
      { tab: 'prices', icon: 'tag', title: 'Giá phòng', subtitle: 'Đơn giá, giờ cao điểm, ngày lễ' },
      { tab: 'shifts', icon: 'clock', title: 'Xếp ca', subtitle: 'Lịch làm việc của nhân viên' },
      { tab: 'menu', icon: 'utensils', title: 'Thực đơn', subtitle: 'Món, giá bán, giá vốn, tồn kho' },
    ],
  },
  {
    title: 'Kinh doanh',
    items: [
      { tab: 'promos', icon: 'badge-percent', title: 'Khuyến mãi', subtitle: 'Mã giảm giá' },
      { tab: 'expenses', icon: 'wallet', title: 'Chi phí', subtitle: 'Thuê mặt bằng, lương, điện nước...' },
    ],
  },
  {
    title: 'Hệ thống',
    items: [
      { tab: 'users', icon: 'users', title: 'Nhân sự', subtitle: 'Tài khoản và vai trò' },
      { tab: 'audit', icon: 'scroll-text', title: 'Nhật ký', subtitle: 'Mọi thao tác quan trọng' },
    ],
  },
];
const TAB_TITLE: Record<Tab, string> = Object.fromEntries(SECTIONS.flatMap(g => g.items.map(i => [i.tab, i.title]))) as Record<Tab, string>;

/** Danh sách nhóm chức năng; chọn một mục thì vào mục đó, Back (phần cứng hoặc nút) quay lại danh sách. */
export function AdminScreen() {
  const [tab, setTab] = useState<Tab | null>(null);
  useEffect(() => {
    if (!tab) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setTab(null);
      return true;
    });
    return () => sub.remove();
  }, [tab]);

  if (!tab) {
    return (
      <Screen>
        {SECTIONS.map(g => (
          <View key={g.title}>
            <H>{g.title}</H>
            <Card style={{ paddingVertical: space.xs }}>
              {g.items.map(i => (
                <ListRow key={i.tab} icon={i.icon} title={i.title} subtitle={i.subtitle} onPress={() => setTab(i.tab)} />
              ))}
            </Card>
          </View>
        ))}
      </Screen>
    );
  }
  return (
    <Screen>
      <Button title={`Quản trị · ${TAB_TITLE[tab]}`} icon="chevron-left" variant="ghost" onPress={() => setTab(null)} accessibilityHint="Quay lại danh sách chức năng" style={{ alignSelf: 'flex-start' }} />
      {tab === 'users' ? <UsersTab /> : null}
      {tab === 'rooms' ? <RoomsTab /> : null}
      {tab === 'menu' ? <MenuTab /> : null}
      {tab === 'expenses' ? <ExpensesTab /> : null}
      {tab === 'promos' ? <PromosTab /> : null}
      {tab === 'shifts' ? <ShiftsTab /> : null}
      {tab === 'prices' ? <PricesTab /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
    </Screen>
  );
}

function UsersTab() {
  const { c } = useTheme();
  const { user: me } = useAuth();
  const { busy, run } = useAction();
  const { ask, node } = usePasswordPrompt();
  const { data, error, reload } = useGet<{ users: (User & { active: boolean })[] }>('/users');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [role, setRole] = useState<'staff' | 'manager'>('staff');

  // Thao tác nhạy cảm: hỏi lại mật khẩu của chính quản lý rồi mới gọi server.
  const sensitivePatch = async (id: string, body: object, title: string) => {
    const pw = await ask(title);
    if (pw) {
      await run(async () => {
        await patch(`/users/${id}`, { ...body, confirm_password: pw });
        await reload();
      });
    }
  };

  return (
    <>
      {node}
      <H>Thêm nhân sự</H>
      <Card>
        <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
        <Field label="Mật khẩu ban đầu (≥ 8 ký tự)" value={pw} onChangeText={setPw} secureTextEntry />
        <Row>
          <Chip label="Nhân viên" active={role === 'staff'} onPress={() => setRole('staff')} />
          <Chip label="Quản lý" active={role === 'manager'} onPress={() => setRole('manager')} />
        </Row>
        <Button
          title="Tạo tài khoản"
          loading={busy}
          disabled={!name || !email || pw.length < 8}
          onPress={async () => {
            const confirmPw = await ask('Xác nhận tạo tài khoản');
            if (!confirmPw) {
              return;
            }
            await run(async () => {
              await post('/users', { full_name: name.trim(), email: email.trim(), password: pw, role, confirm_password: confirmPw });
              setName(''); setEmail(''); setPw('');
              await reload();
            }, 'Đã tạo tài khoản.');
          }}
        />
      </Card>
      <H>Người dùng</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.users.map(u => (
        <Card key={u.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold>{u.full_name}</T>
              <T muted size={12}>{u.email}</T>
            </View>
            <Badge text={ROLE_LABEL[u.role]} color={u.role === 'manager' ? c.accent : u.role === 'staff' ? c.info : c.muted} />
          </Row>
          {u.id !== me?.id ? (
            <Row style={{ marginTop: 6 }}>
              <Button
                style={{ flex: 1 }}
                variant={u.active ? 'secondary' : 'primary'}
                title={u.active ? 'Khóa tài khoản' : 'Mở khóa'}
                onPress={() => confirm(u.active ? 'Khóa tài khoản?' : 'Mở khóa?', u.full_name, () => sensitivePatch(u.id, { active: !u.active }, u.active ? 'Xác nhận khóa tài khoản' : 'Xác nhận mở khóa'))}
              />
              {u.role !== 'customer' ? (
                <Button
                  style={{ flex: 1, marginLeft: 8 }}
                  variant="ghost"
                  title={u.role === 'manager' ? 'Hạ xuống NV' : 'Lên quản lý'}
                  onPress={() => confirm('Đổi vai trò?', u.full_name, () => sensitivePatch(u.id, { role: u.role === 'manager' ? 'staff' : 'manager' }, 'Xác nhận đổi vai trò'), true)}
                />
              ) : null}
            </Row>
          ) : (
            <T muted size={12}>(Tài khoản của bạn)</T>
          )}
          {!u.active ? <T color={c.danger} variant="caption">Đã khóa</T> : null}
        </Card>
      ))}
    </>
  );
}

function ShiftsTab() {
  const { c } = useTheme();
  const { busy, run } = useAction();
  const users = useGet<{ users: (User & { active: boolean })[] }>('/users?role=staff');
  const shifts = useGet<{ shifts: Shift[] }>('/shifts');
  const [staffId, setStaffId] = useState('');
  const [dayOffset, setDayOffset] = useState(0);
  const [startH, setStartH] = useState(9);
  const [hours, setHours] = useState(8);

  const schedule = () =>
    run(async () => {
      const [y, mo, d] = isoDateVn(dayOffset).split('-').map(Number);
      const start = vnToIso(y, mo, d, startH, 0);
      await post('/shifts', { user_id: staffId, start_at: start, end_at: new Date(Date.parse(start) + hours * 3600000).toISOString() });
      await shifts.reload();
    }, 'Đã xếp ca.');

  return (
    <>
      <H>Xếp ca mới</H>
      <Card>
        <T muted>Nhân viên</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 6 }}>
          {users.data?.users.filter(u => u.active).map(u => (
            <Chip key={u.id} label={u.full_name} active={staffId === u.id} onPress={() => setStaffId(u.id)} />
          ))}
        </Row>
        <T muted>Ngày</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 6 }}>
          {[0, 1, 2, 3, 4, 5, 6].map(i => {
            const iso = isoDateVn(i);
            const dow = dowLabel(new Date(`${iso}T00:00:00Z`).getUTCDay());
            return <Chip key={i} label={`${dow} ${iso.slice(8)}/${iso.slice(5, 7)}`} active={dayOffset === i} onPress={() => setDayOffset(i)} />;
          })}
        </Row>
        <Stepper label="Giờ bắt đầu" value={startH} min={0} max={23} format={h => `${h}:00`} onChange={setStartH} />
        <Stepper label="Số giờ" value={hours} min={1} max={12} onChange={setHours} />
        <Button title="Xếp ca" loading={busy} disabled={!staffId} onPress={schedule} />
      </Card>
      <H>Lịch ca</H>
      {shifts.data?.shifts.length === 0 ? <Empty text="Chưa có ca nào" /> : null}
      {shifts.data?.shifts.map(s => (
        <Card key={s.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{s.full_name}</T>
            <Badge text={s.status === 'open' ? 'Đang mở' : s.status === 'closed' ? 'Đã đóng' : 'Đã xếp'} color={s.status === 'open' ? c.success : s.status === 'closed' ? c.muted : c.info} />
          </Row>
          <T muted>{fmtDateTime(s.start_at)} → {fmtTime(s.end_at)}</T>
          {s.status === 'scheduled' ? (
            <Button title="Xóa ca" variant="ghost" onPress={() => confirm('Xóa ca?', '', () => run(async () => { await del(`/shifts/${s.id}`); await shifts.reload(); }), true)} />
          ) : null}
        </Card>
      ))}
    </>
  );
}

function PromosTab() {
  const { busy, run } = useAction();
  const { data, error, reload } = useGet<{ promos: Promo[] }>('/promos');
  const [code, setCode] = useState('');
  const [kind, setKind] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState('');
  const [minTotal, setMinTotal] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const valueNum = Number(value);
  const minNum = minTotal.trim() === '' ? 0 : Number(minTotal);
  const maxNum = maxUses.trim() === '' ? null : Number(maxUses);
  const valid =
    /^[A-Za-z0-9_-]{3,20}$/.test(code.trim()) && Number.isInteger(valueNum) && valueNum >= 1 && (kind === 'fixed' || valueNum <= 100) &&
    Number.isInteger(minNum) && minNum >= 0 && (maxNum === null || (Number.isInteger(maxNum) && maxNum >= 1));
  return (
    <>
      <H>Tạo mã khuyến mãi</H>
      <Card>
        <Field label="Mã (3-20 ký tự chữ/số/-/_)" value={code} onChangeText={t => setCode(t.toUpperCase())} autoCapitalize="characters" maxLength={20} />
        <Row>
          <Chip label="Giảm theo %" active={kind === 'percent'} onPress={() => setKind('percent')} />
          <Chip label="Giảm số tiền" active={kind === 'fixed'} onPress={() => setKind('fixed')} />
        </Row>
        <Field label={kind === 'percent' ? 'Phần trăm giảm (1-100)' : 'Số tiền giảm (VND)'} value={value} onChangeText={setValue} keyboardType="number-pad" />
        <Field label="Hóa đơn tối thiểu (VND, để trống = 0)" value={minTotal} onChangeText={setMinTotal} keyboardType="number-pad" />
        <Field label="Số lượt dùng tối đa (để trống = không giới hạn)" value={maxUses} onChangeText={setMaxUses} keyboardType="number-pad" />
        <Button
          title="Tạo mã"
          loading={busy}
          disabled={!valid}
          onPress={() =>
            run(async () => {
              await post('/promos', { code: code.trim(), kind, value: valueNum, min_total: minNum, max_uses: maxNum });
              setCode(''); setValue(''); setMinTotal(''); setMaxUses('');
              await reload();
            }, 'Đã tạo mã.')
          }
        />
      </Card>
      <H>Danh sách mã</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.promos.length === 0 ? <Empty text="Chưa có mã nào" /> : null}
      {data?.promos.map(p => (
        <Card key={p.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold>{p.code} · {p.kind === 'percent' ? `${p.value}%` : money(p.value)}</T>
              <T muted size={12}>
                Đã dùng {p.used_count}{p.max_uses !== null ? `/${p.max_uses}` : ''}{p.min_total ? ` · từ ${money(p.min_total)}` : ''}{p.valid_to ? ` · đến ${fmtDateTime(p.valid_to)}` : ''}
              </T>
            </View>
            <Button
              variant={p.active ? 'secondary' : 'primary'}
              title={p.active ? 'Tắt' : 'Bật'}
              onPress={() => run(async () => { await patch(`/promos/${p.id}`, { active: !p.active }); await reload(); })}
            />
          </Row>
        </Card>
      ))}
    </>
  );
}

function ExpensesTab() {
  const { busy, run } = useAction();
  const from = isoDateVn(-29);
  const to = isoDateVn(0);
  const { data, error, reload } = useGet<{ expenses: { id: string; spent_on: string; category: string; amount: number; note: string | null }[]; total: number }>(`/expenses?from=${from}&to=${to}`);
  const [date, setDate] = useState(to);
  const [cat, setCat] = useState('rent');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const amountNum = Number(amount);
  return (
    <>
      <H>Ghi khoản chi</H>
      <Card>
        <Field label="Ngày chi (YYYY-MM-DD)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
        <Row style={{ flexWrap: 'wrap', marginBottom: 8 }}>
          {Object.entries(EXPENSE_LABEL).map(([k, label]) => (
            <Chip key={k} label={label} active={cat === k} onPress={() => setCat(k)} />
          ))}
        </Row>
        <Field label="Số tiền (VND)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
        <Field label="Ghi chú (tùy chọn)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={200} />
        <Button
          title="Lưu khoản chi"
          loading={busy}
          disabled={!isValidDate(date) || !Number.isInteger(amountNum) || amountNum < 1}
          onPress={() =>
            run(async () => {
              await post('/expenses', { spent_on: date.trim(), category: cat, amount: amountNum, note: note.trim() || undefined });
              setAmount(''); setNote('');
              await reload();
            }, 'Đã ghi khoản chi.')
          }
        />
      </Card>
      <H>30 ngày gần nhất: {money(data?.total ?? 0)}</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.expenses.length === 0 ? <Empty text="Chưa có khoản chi" /> : null}
      {data?.expenses.map(e => (
        <Card key={e.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold>{EXPENSE_LABEL[e.category] ?? e.category} · {money(e.amount)}</T>
              <T muted size={12}>{e.spent_on}{e.note ? ` · ${e.note}` : ''}</T>
            </View>
            <Button title="Hủy" variant="ghost" onPress={() => confirm('Hủy khoản chi?', `${money(e.amount)} ngày ${e.spent_on}`, () => run(async () => { await del(`/expenses/${e.id}`); await reload(); }), true)} />
          </Row>
        </Card>
      ))}
    </>
  );
}

function MenuTab() {
  const { busy, run } = useAction();
  const { data, error, reload } = useGet<{ items: MenuItem[] }>('/menu');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [stock, setStock] = useState('');
  const priceNum = Number(price);
  const costNum = cost.trim() === '' ? 0 : Number(cost);
  const stockNum = stock.trim() === '' ? null : Number(stock);
  const valid =
    name.trim().length > 0 && Number.isInteger(priceNum) && priceNum >= 0 && price !== '' && Number.isInteger(costNum) && costNum >= 0 && (stockNum === null || (Number.isInteger(stockNum) && stockNum >= 0));
  return (
    <>
      <H>Thêm món</H>
      <Card>
        <Field label="Tên món" value={name} onChangeText={setName} autoCapitalize="sentences" maxLength={80} />
        <Field label="Giá bán (VND)" value={price} onChangeText={setPrice} keyboardType="number-pad" />
        <Field label="Giá vốn (VND, để trống = 0)" value={cost} onChangeText={setCost} keyboardType="number-pad" />
        <Field label="Tồn kho (để trống nếu không theo dõi)" value={stock} onChangeText={setStock} keyboardType="number-pad" />
        <Button
          title="Thêm vào thực đơn"
          loading={busy}
          disabled={!valid}
          onPress={() =>
            run(async () => {
              await post('/menu', { name: name.trim(), price: priceNum, cost: costNum, stock: stockNum });
              setName(''); setPrice(''); setCost(''); setStock('');
              await reload();
            }, 'Đã thêm món.')
          }
        />
      </Card>
      <H>Thực đơn ({data?.items.length ?? 0})</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.items.map(m => (
        <Card key={m.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold>{m.name}</T>
              <T muted size={12}>{money(m.price)} (vốn {money(m.cost)}) · {m.stock === null ? 'không theo dõi kho' : `còn ${m.stock}`}</T>
            </View>
            <Button
              variant={m.active ? 'secondary' : 'primary'}
              title={m.active ? 'Ngừng bán' : 'Bán lại'}
              onPress={() => run(async () => { await patch(`/menu/${m.id}`, { active: !m.active }); await reload(); })}
            />
          </Row>
        </Card>
      ))}
    </>
  );
}

function RoomsTab() {
  const { busy, run } = useAction();
  const types = useGet<{ room_types: RoomType[] }>('/rooms/types');
  const rooms = useGet<{ rooms: { id: string; code: string; status: string; room_type: string; capacity: number }[] }>('/rooms');
  const [code, setCode] = useState('');
  const [typeId, setTypeId] = useState('');
  const tid = typeId || types.data?.room_types[0]?.id || '';
  return (
    <>
      <H>Thêm phòng mới</H>
      <Card>
        <Field label="Mã phòng (ví dụ: P09)" value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={20} />
        <T muted>Loại phòng</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 8, marginBottom: 12 }}>
          {types.data?.room_types.map(t => (
            <Chip key={t.id} label={`${t.name} · ${t.capacity} người · ${money(t.price_per_hour)}/giờ`} active={tid === t.id} onPress={() => setTypeId(t.id)} />
          ))}
        </Row>
        <Button
          title="Thêm phòng"
          loading={busy}
          disabled={!code.trim() || !tid}
          onPress={() =>
            run(async () => {
              await post('/rooms', { code: code.trim().toUpperCase(), room_type_id: tid });
              setCode('');
              await rooms.reload();
            }, 'Đã thêm phòng mới.')
          }
        />
      </Card>
      <H>Danh sách phòng ({rooms.data?.rooms.length ?? 0})</H>
      {rooms.data?.rooms.map(r => (
        <Card key={r.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{r.code} · {r.room_type}</T>
            <T muted>{r.capacity} người · {ROOM_STATUS[r.status]}</T>
          </Row>
        </Card>
      ))}
    </>
  );
}

function PricesTab() {
  const { c } = useTheme();
  const { busy, run } = useAction();
  const types = useGet<{ room_types: RoomType[] }>('/rooms/types');
  const rules = useGet<{ price_rules: { id: string; name: string; start_hour: number; end_hour: number; multiplier: number; weekend_only: number }[] }>('/rooms/price-rules');
  const holidays = useGet<{ holidays: { id: string; date: string; name: string; multiplier: number }[] }>('/rooms/holidays');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [hDate, setHDate] = useState('');
  const [hName, setHName] = useState('');
  const [hMult, setHMult] = useState('1.3');
  const hMultNum = Number(hMult);
  return (
    <>
      <H>Đơn giá theo loại phòng</H>
      {types.data?.room_types.map(t => (
        <Card key={t.id}>
          <T bold>{t.name} · {t.capacity} người</T>
          <Field label="Giá mỗi giờ (VNĐ)" value={edit[t.id] ?? String(t.price_per_hour)} onChangeText={v => setEdit({ ...edit, [t.id]: v })} keyboardType="number-pad" />
          <Button
            title="Cập nhật giá"
            variant="secondary"
            loading={busy}
            disabled={edit[t.id] === undefined || Number(edit[t.id]) === t.price_per_hour}
            onPress={() =>
              confirm('Đổi đơn giá?', `${t.name}: ${money(Number(edit[t.id]))}/giờ`, () =>
                run(async () => { await patch(`/rooms/types/${t.id}`, { price_per_hour: Number(edit[t.id]) }); await types.reload(); }),
              )
            }
          />
        </Card>
      ))}
      <H>Hệ số giờ cao điểm / cuối tuần</H>
      {rules.data?.price_rules.map(r => (
        <Card key={r.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <T bold>{r.name}</T>
              <T muted>{r.start_hour}h – {r.end_hour}h{r.weekend_only ? ' · chỉ T7, CN' : ''}</T>
            </View>
            <T bold color={c.primaryText}>×{r.multiplier}</T>
          </Row>
          <Button title="Xóa" variant="ghost" onPress={() => confirm('Xóa quy tắc giá?', r.name, () => run(async () => { await del(`/rooms/price-rules/${r.id}`); await rules.reload(); }), true)} />
        </Card>
      ))}
      <H>Ngày lễ</H>
      <Card>
        <T muted>Nhập YYYY-MM-DD cho một ngày, hoặc MM-DD để lặp hằng năm. Tết âm lịch cần nhập ngày cụ thể mỗi năm. Khi trùng giờ cao điểm hoặc cuối tuần, hệ số lớn nhất được áp dụng.</T>
        <Field label="Ngày (vd. 09-02 hoặc 2027-02-06)" value={hDate} onChangeText={setHDate} keyboardType="numbers-and-punctuation" maxLength={10} />
        <Field label="Tên ngày lễ" value={hName} onChangeText={setHName} autoCapitalize="sentences" maxLength={60} />
        <Field label="Hệ số (0.5 – 5)" value={hMult} onChangeText={setHMult} keyboardType="decimal-pad" />
        <Button
          title="Thêm ngày lễ"
          loading={busy}
          disabled={!isValidHolidayDate(hDate) || !hName.trim() || !(hMultNum >= 0.5 && hMultNum <= 5)}
          onPress={() =>
            run(async () => {
              await post('/rooms/holidays', { date: hDate.trim(), name: hName.trim(), multiplier: hMultNum });
              setHDate(''); setHName('');
              await holidays.reload();
            }, 'Đã thêm ngày lễ.')
          }
        />
      </Card>
      {holidays.data?.holidays.map(h => (
        <Card key={h.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold>{h.name}</T>
              <T muted>{h.date.length === 5 ? `${h.date} (hằng năm)` : h.date}</T>
            </View>
            <T bold color={c.primaryText}>×{h.multiplier}</T>
          </Row>
          <Button title="Xóa" variant="ghost" onPress={() => confirm('Xóa ngày lễ?', h.name, () => run(async () => { await del(`/rooms/holidays/${h.id}`); await holidays.reload(); }), true)} />
        </Card>
      ))}
    </>
  );
}

function AuditTab() {
  const { items, loading, loadingMore, error, reload, more, hasMore } = usePaged<AuditLog>('/audit', 'logs', 50);
  return (
    <>
      <H>Nhật ký thao tác (mới nhất trước)</H>
      <Button title={loading ? 'Đang tải…' : 'Tải lại'} variant="secondary" onPress={reload} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {items.map(l => (
        <Card key={l.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold size={13}>{l.action}</T>
            <T muted size={11}>{fmtDateTime(l.created_at)}</T>
          </Row>
          <T muted size={12}>{l.full_name ?? 'Hệ thống/khách'}{l.ip ? ` · ${l.ip}` : ''}</T>
          {l.detail ? <T muted size={11}>{JSON.stringify(l.detail).slice(0, 160)}</T> : null}
        </Card>
      ))}
      <LoadMore hasMore={hasMore} loading={loadingMore} onPress={more} />
    </>
  );
}

