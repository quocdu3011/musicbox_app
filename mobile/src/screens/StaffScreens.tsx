import React, { useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation';
import type { BillPreview, MenuItem, Room, Shift, Stay } from '../types';
import { del, get, patch, post } from '../api';
import { useAuth } from '../AuthContext';
import {
  Badge, BottomSheet, Button, Card, Chip, Empty, ErrorBox, Field, H, KV, ListRow, ProgressBar, Row, Screen, SkeletonCards, Stepper, T,
  confirm, useAction, useGet, useNow,
} from '../ui';
import { Icon, IconName } from '../icons';
import { ROOM_STATUS, billBreakdown, fmtDateTime, fmtRemaining, fmtTime, money, pointsToVnd, stayProgress } from '../format';
import { colors } from '../theme';
import { space, statusColorOf, useTheme } from '../theme';

const STATUS_ICON: Record<string, IconName> = { available: 'door-open', occupied: 'mic', cleaning: 'spray-can', maintenance: 'wrench' };
const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'available', label: 'Trống' },
  { key: 'occupied', label: 'Đang hát' },
  { key: 'cleaning', label: 'Cần dọn' },
  { key: 'maintenance', label: 'Bảo trì' },
];

/** Thẻ một phòng: màu trạng thái ở mép trái, phòng đang hát có thanh tiến độ và thời gian còn lại. */
function RoomTile({ room, now, onPress }: { room: Room; now: number; onPress: () => void }) {
  const { c } = useTheme();
  const tone = statusColorOf(c, room.status);
  const live = room.status === 'occupied' ? stayProgress(room.checkin_at, room.end_at, now) : null;
  const who = room.customer_name ?? room.guest_name ?? 'Khách';
  const remaining = live?.valid ? fmtRemaining(live.minutesLeft) : null;
  const urgent = live?.valid && (live.overdue || live.minutesLeft <= 10);
  const label = [`Phòng ${room.code}`, room.room_type, `${room.capacity} người`, ROOM_STATUS[room.status], remaining].filter(Boolean).join(', ');
  return (
    <Card
      onPress={onPress}
      accessibilityLabel={label}
      style={{ width: '48.5%', padding: space.md, borderLeftWidth: 4, borderLeftColor: tone }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="title">{room.code}</T>
        <Icon name={STATUS_ICON[room.status] ?? 'door-open'} size={20} color={tone} />
      </Row>
      <T muted variant="caption">{room.room_type} · {room.capacity} người</T>
      <View style={{ height: space.sm }} />
      <Badge text={ROOM_STATUS[room.status]} status={room.status} />
      {live ? (
        <View style={{ marginTop: space.md }}>
          <T variant="label" numberOfLines={1}>{who}</T>
          {live.valid ? (
            <>
              <View style={{ height: space.xs }} />
              <ProgressBar value={live.ratio} color={urgent ? c.danger : c.primaryText} label={`Tiến độ phòng ${room.code}`} />
              <T variant="caption" color={urgent ? c.danger : c.muted} tabular>{remaining} · đến {fmtTime(room.end_at)}</T>
            </>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

export function RoomBoardScreen() {
  const nav = useNavigation<any>();
  const { user } = useAuth();
  const { busy, run } = useAction();
  const { data, loading, error, reload } = useGet<{ rooms: Room[] }>('/rooms/board');
  const now = useNow();
  const [filter, setFilter] = useState('all');
  const [picked, setPicked] = useState<Room | null>(null);

  const setStatus = (r: Room, status: 'available' | 'maintenance' | 'cleaning') => {
    setPicked(null);
    return run(async () => {
      await patch(`/rooms/${r.id}/status`, { status });
      await reload();
    });
  };

  // Thao tác theo trạng thái phòng, hiện trong bảng trượt từ đáy (thay cho hộp thoại nhiều nút).
  const actions = (r: Room): { icon: IconName; title: string; subtitle?: string; onPress: () => void; tone?: 'danger' }[] => {
    if (r.status === 'occupied') {
      return r.stay_id ? [{ icon: 'mic', title: 'Xem phiên hát', subtitle: 'Gọi món, gia hạn, đổi phòng, check-out', onPress: () => { setPicked(null); nav.navigate('StayDetail', { id: r.stay_id }); } }] : [];
    }
    if (r.status === 'available') {
      return [
        { icon: 'door-open', title: 'Mở phòng cho khách vãng lai', subtitle: 'Bắt đầu tính giờ ngay', onPress: () => { setPicked(null); nav.navigate('WalkIn', { room: { id: r.id, code: r.code, capacity: r.capacity } }); } },
        ...(user?.role === 'manager' ? [{ icon: 'wrench' as IconName, title: 'Chuyển sang bảo trì', onPress: () => setStatus(r, 'maintenance') }] : []),
      ];
    }
    if (r.status === 'cleaning') {
      return [{ icon: 'spray-can', title: 'Đã dọn xong', subtitle: 'Đưa phòng về trạng thái trống', onPress: () => setStatus(r, 'available') }];
    }
    return [{ icon: 'wrench', title: 'Bảo trì xong', subtitle: 'Đưa phòng vào hoạt động lại', onPress: () => setStatus(r, 'available') }];
  };

  const rooms = data?.rooms ?? [];
  const counts = rooms.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
  const shown = filter === 'all' ? rooms : rooms.filter(r => r.status === filter);
  const sel = picked ? actions(picked) : [];
  return (
    <Screen onRefresh={reload} refreshing={loading || busy}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        {FILTERS.map(f => (
          <Chip key={f.key} label={f.key === 'all' ? `${f.label} ${rooms.length}` : `${f.label} ${counts[f.key] ?? 0}`} active={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </Row>
      {loading && !data ? <SkeletonCards count={4} /> : null}
      {data && shown.length === 0 ? <Empty icon="door-open" text={filter === 'all' ? 'Chưa có phòng nào' : 'Không có phòng ở trạng thái này'} /> : null}
      <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        {shown.map(r => (
          <RoomTile key={r.id} room={r} now={now} onPress={() => setPicked(r)} />
        ))}
      </Row>
      <BottomSheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? `Phòng ${picked.code} · ${picked.room_type}` : undefined}>
        {picked ? <Badge text={ROOM_STATUS[picked.status]} status={picked.status} /> : null}
        <View style={{ height: space.sm }} />
        {sel.map(a => (
          <ListRow key={a.title} icon={a.icon} title={a.title} subtitle={a.subtitle} onPress={a.onPress} tone={a.tone} />
        ))}
        {picked && sel.length === 0 ? <T muted>Không có thao tác cho phòng này.</T> : null}
      </BottomSheet>
    </Screen>
  );
}

export function WalkInScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'WalkIn'>) {
  const { room } = route.params;
  const { busy, run } = useAction();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [guests, setGuests] = useState(2);
  const [minutes, setMinutes] = useState(60);
  return (
    <Screen>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <T variant="title">Phòng {room.code}</T>
            <T muted>Tối đa {room.capacity} người</T>
          </View>
          <Icon name="door-open" size={28} color={colors.primaryDark} />
        </Row>
      </Card>
      <Field label="Tên khách" value={name} onChangeText={setName} autoCapitalize="words" helper="Bắt buộc để bắt đầu tính giờ" />
      <Field label="Số điện thoại (không bắt buộc)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Card>
        <Stepper label="Số người" value={guests} min={1} max={room.capacity} onChange={setGuests} />
        <Stepper label="Dự kiến hát" value={minutes} min={60} max={480} step={30} format={m => `${m / 60} giờ`} onChange={setMinutes} />
        <T muted variant="caption">Tiền tính theo thời gian thực tế, tối thiểu 1 giờ; giờ cao điểm, cuối tuần và ngày lễ có hệ số.</T>
      </Card>
      <Button
        title="Bắt đầu tính giờ"
        icon="clock"
        loading={busy}
        disabled={!name.trim()}
        onPress={() =>
          run(async () => {
            const r = await post<{ stay: Stay }>('/stays/walk-in', {
              room_id: room.id,
              planned_minutes: minutes,
              guest_name: name.trim(),
              guests,
              ...(phone.trim() ? { guest_phone: phone.trim() } : {}),
            });
            navigation.replace('StayDetail', { id: r.stay.id });
          })
        }
      />
    </Screen>
  );
}

export function StayDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'StayDetail'>) {
  const { busy, run } = useAction();
  const { data, error, reload } = useGet<{ stay: Stay }>(`/stays/${route.params.id}`);
  const [showRooms, setShowRooms] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [promo, setPromo] = useState('');
  const [preview, setPreview] = useState<BillPreview | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [pointsBalance, setPointsBalance] = useState<number | null>(null); // giữ riêng để chip dùng điểm không biến mất khi làm mới bản xem trước
  const menuQ = useGet<{ items: MenuItem[] }>(showMenu ? '/menu' : null);
  const boardQ = useGet<{ rooms: Room[] }>(showRooms ? '/rooms/board' : null);
  const s = data?.stay;

  const act = (path: string, body?: unknown) =>
    run(async () => {
      await post(`/stays/${route.params.id}/${path}`, body);
      await reload();
    });

  if (error) {
    return <Screen><ErrorBox message={error} onRetry={reload} /></Screen>;
  }
  if (!s) {
    return <Screen><Empty text="Đang tải…" /></Screen>;
  }
  const done = s.status === 'completed';
  return (
    <Screen onRefresh={reload}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T bold size={22}>Phòng {s.room_code}</T>
          <Badge text={done ? (s.paid ? 'Đã thanh toán' : 'Chờ thanh toán') : 'Đang hát'} color={done ? (s.paid ? colors.success : colors.warning) : colors.accent} />
        </Row>
        <T muted>{s.room_type} · {money(s.price_per_hour)}/giờ</T>
        <View style={{ height: 8 }} />
        <KV k="Khách" v={s.customer_name ?? '—'} />
        <KV k="Số người" v={String(s.guests)} />
        <KV k="Vào lúc" v={fmtDateTime(s.checkin_at)} />
        <KV k="Dự kiến đến" v={fmtDateTime(s.end_at)} />
        {done ? <KV k="Ra lúc" v={fmtDateTime(s.checkout_at)} /> : null}
      </Card>

      <H>Đồ ăn / uống</H>
      <Card>
        {s.items?.filter(i => !i.voided).length ? (
          s.items.filter(i => !i.voided).map(i => (
            <Row key={i.id} style={{ justifyContent: 'space-between' }}>
              <T style={{ flex: 1 }}>{i.qty} × {i.name}</T>
              <T bold>{money(i.unit_price * i.qty)}</T>
              {!done ? (
                <Button
                  title="Hủy"
                  variant="ghost"
                  onPress={() => confirm('Hủy món?', `${i.qty} × ${i.name}`, () => run(async () => { await del(`/stays/${route.params.id}/items/${i.id}`); await reload(); }), true)}
                />
              ) : null}
            </Row>
          ))
        ) : (
          <T muted>Chưa gọi món nào</T>
        )}
        <KV k="Tiền đồ ăn / uống" v={money(s.items_total ?? 0)} bold />
        {!done ? <Button title={showMenu ? 'Đóng thực đơn' : 'Thêm món'} variant="secondary" onPress={() => setShowMenu(v => !v)} /> : null}
        {!done && showMenu ? (
          <>
            {menuQ.data?.items.filter(m => m.active).map(m => {
              const out = m.stock !== null && m.stock <= 0;
              return (
                <Button
                  key={m.id}
                  title={`${m.name} · ${money(m.price)}${m.stock !== null ? ` (còn ${m.stock})` : ''}`}
                  variant="ghost"
                  disabled={out}
                  loading={busy}
                  onPress={() => act('items', { menu_item_id: m.id, qty: 1 })}
                />
              );
            })}
            {menuQ.data && menuQ.data.items.filter(m => m.active).length === 0 ? <T muted>Thực đơn trống</T> : null}
          </>
        ) : null}
      </Card>

      {done ? (
        <Card>
          <KV k="Tiền giờ hát" v={money(billBreakdown(s.total_amount, s.items_total, s.discount).room)} />
          <KV k="Tiền đồ ăn / uống" v={money(billBreakdown(s.total_amount, s.items_total, s.discount).items)} />
          {s.discount ? <KV k={`Giảm giá${s.promo_code ? ` (${s.promo_code})` : ''}${s.points_used ? ` · dùng ${s.points_used} điểm` : ''}`} v={`− ${money(s.discount)}`} /> : null}
          <KV k="Tổng cộng" v={money(s.total_amount)} bold />
          <KV k="Đã đặt cọc" v={money(s.deposit_paid)} />
          {s.amount_due ? <KV k="Khách cần trả" v={money(s.amount_due)} bold /> : null}
          {s.refund_due ? <KV k="Hoàn lại cho khách" v={money(s.refund_due)} bold /> : null}
        </Card>
      ) : null}

      {!done ? (
        <>
          <H>Thao tác</H>
          <Row>
            <Button style={{ flex: 1, marginRight: 6 }} variant="secondary" title="+30 phút" loading={busy} onPress={() => act('extend', { minutes: 30 })} />
            <Button style={{ flex: 1, marginLeft: 6 }} variant="secondary" title="+1 giờ" loading={busy} onPress={() => act('extend', { minutes: 60 })} />
          </Row>
          <Button title="Đổi phòng" variant="secondary" onPress={() => setShowRooms(v => !v)} />
          {showRooms ? (
            <Card>
              <T muted>Chọn phòng trống để chuyển sang:</T>
              {boardQ.data?.rooms.filter(r => r.status === 'available' && r.capacity >= s.guests).map(r => (
                <Button
                  key={r.id}
                  title={`${r.code} · ${r.room_type}`}
                  variant="ghost"
                  onPress={() =>
                    confirm('Đổi phòng?', `Chuyển sang phòng ${r.code}. Tiền tính theo đơn giá phòng mới.`, async () => {
                      const ok = await run(() => post(`/stays/${route.params.id}/change-room`, { room_id: r.id }));
                      if (ok) {
                        setShowRooms(false);
                        reload();
                      }
                    })
                  }
                />
              ))}
              {boardQ.data && boardQ.data.rooms.filter(r => r.status === 'available' && r.capacity >= s.guests).length === 0 ? <T muted>Không có phòng trống phù hợp</T> : null}
            </Card>
          ) : null}
          <H>Thanh toán</H>
          <Card>
            <Field label="Mã khuyến mãi (nếu có)" value={promo} onChangeText={v => { setPromo(v.toUpperCase()); setPreview(null); }} autoCapitalize="characters" maxLength={20} />
            <Button
              title="Xem hóa đơn tạm tính"
              variant="secondary"
              loading={busy}
              onPress={() =>
                run(async () => {
                  const qs = [promo.trim() ? `promo_code=${encodeURIComponent(promo.trim())}` : '', usePoints ? 'use_points=true' : ''].filter(Boolean).join('&');
                  const pv = await get<BillPreview>(`/stays/${route.params.id}/bill${qs ? `?${qs}` : ''}`);
                  setPreview(pv);
                  setPointsBalance(pv.points_balance);
                })
              }
            />
            {pointsBalance ? (
              <Chip
                label={`Dùng điểm (khách có ${pointsBalance} điểm ≈ ${money(pointsToVnd(pointsBalance))})`}
                active={usePoints}
                onPress={() => { setUsePoints(v => !v); setPreview(null); }}
              />
            ) : null}
            {preview ? (
              <>
                <KV k="Tiền giờ hát (tạm tính)" v={money(preview.room)} />
                <KV k="Tiền đồ ăn / uống" v={money(preview.items)} />
                {preview.discount ? <KV k={preview.points_used ? `Giảm giá (gồm ${preview.points_used} điểm)` : 'Giảm giá'} v={`− ${money(preview.discount)}`} /> : null}
                <KV k="Tạm tính phải trả" v={money(preview.payable)} bold />
                {preview.promo_error ? <T color={colors.danger}>{preview.promo_error}</T> : null}
              </>
            ) : null}
          </Card>
          <Button
            title="Check-out & tính tiền"
            variant="danger"
            loading={busy}
            onPress={() =>
              confirm('Check-out?', 'Kết thúc phiên hát và tính tiền theo thời gian thực tế (tối thiểu 1 giờ).', () =>
                act('check-out', { ...(promo.trim() ? { promo_code: promo.trim() } : {}), use_points: usePoints }),
              )
            }
          />
        </>
      ) : null}

      {done && !s.paid ? (
        <>
          <H>Thu tiền</H>
          <Button title="Đã nhận tiền mặt" loading={busy} onPress={() => act('pay', { method: 'cash' })} />
          <Button title="Đã nhận chuyển khoản" variant="secondary" loading={busy} onPress={() => act('pay', { method: 'transfer' })} />
        </>
      ) : null}
      {done && s.paid ? <Button title="Về sơ đồ phòng" variant="secondary" onPress={() => navigation.popToTop()} /> : null}
    </Screen>
  );
}

export function ShiftScreen() {
  const { busy, run } = useAction();
  const { c } = useTheme();
  const { data, loading, error, reload } = useGet<{ shifts: Shift[] }>('/shifts');
  const [cash, setCash] = useState('');
  const open = data?.shifts.find(s => s.status === 'open');
  const [summary, setSummary] = useState<{ collected_total: number; transactions: number; cash_counted: number | null } | null>(null);
  const cashNum = cash.trim() === '' ? null : Number(cash);
  const cashBad = cashNum !== null && (!Number.isInteger(cashNum) || cashNum < 0);

  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && !data ? <SkeletonCards count={2} /> : null}
      {data ? (
        <Card style={open ? { borderColor: c.success } : undefined}>
          {open ? (
            <>
              <Row>
                <Icon name="clock" size={22} color={c.success} />
                <T variant="heading" color={c.success} style={{ marginLeft: space.sm }}>Đang trong ca</T>
              </Row>
              <T muted>Mở lúc {fmtDateTime(open.opened_at)}</T>
              <View style={{ height: space.md }} />
              <Field
                label="Tiền mặt kiểm đếm cuối ca (VNĐ)"
                value={cash}
                onChangeText={setCash}
                keyboardType="number-pad"
                error={cashBad ? 'Nhập số tiền hợp lệ' : undefined}
                helper="Để trống nếu chưa kiểm đếm"
              />
              <Button
                title="Đóng ca"
                variant="danger"
                loading={busy}
                disabled={cashBad}
                onPress={() =>
                  confirm('Đóng ca?', 'Hệ thống sẽ tổng kết số tiền bạn đã thu trong ca.', () =>
                    run(async () => {
                      const r = await post<{ summary: { collected_total: number; transactions: number; cash_counted: number | null } }>('/shifts/close', {
                        ...(cashNum !== null ? { cash_counted: cashNum } : {}),
                      });
                      setSummary(r.summary);
                      setCash('');
                      await reload();
                    }),
                  )
                }
              />
            </>
          ) : (
            <>
              <T variant="heading">Chưa mở ca</T>
              <T muted>Mở ca để ghi nhận các khoản thu của bạn.</T>
              <Button
                title="Mở ca làm việc"
                icon="clock"
                loading={busy}
                onPress={() => run(async () => {
                  await post('/shifts/open');
                  setSummary(null);
                  await reload();
                })}
              />
            </>
          )}
        </Card>
      ) : null}
      {summary ? (
        <Card style={{ borderColor: c.success }}>
          <H>Tổng kết ca vừa đóng</H>
          <KV k="Số giao dịch" v={String(summary.transactions)} />
          <KV k="Tổng thu (trừ hoàn)" v={money(summary.collected_total)} bold />
          {summary.cash_counted !== null ? <KV k="Tiền mặt kiểm đếm" v={money(summary.cash_counted)} /> : null}
        </Card>
      ) : null}
      <H>Lịch ca của tôi</H>
      {data?.shifts.length === 0 ? <Empty icon="clock" text="Chưa có ca nào" /> : null}
      {data?.shifts.map(s => (
        <Card key={s.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flexShrink: 1 }}>{fmtDateTime(s.start_at)} → {fmtTime(s.end_at)}</T>
            <Badge text={s.status === 'open' ? 'Đang mở' : s.status === 'closed' ? 'Đã đóng' : 'Đã xếp'} color={s.status === 'open' ? c.success : s.status === 'closed' ? c.muted : c.info} />
          </Row>
          {s.note ? <T muted>{s.note}</T> : null}
        </Card>
      ))}
    </Screen>
  );
}
