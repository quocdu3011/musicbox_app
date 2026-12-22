import React, { useCallback, useState } from 'react';
import { AppState, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation';
import type { Room, Shift, Stay } from '../types';
import { patch, post } from '../api';
import { useAuth } from '../AuthContext';
import {
  Badge, BottomSheet, Button, Card, Empty, ErrorBox, Field, H, KV, ListRow, ProgressBar, Row, Screen, SkeletonCards, Stepper, T,
  confirm, useAction, useGet, useNow,
} from '../ui';
export { StayDetailScreen } from './StayDetailScreen';
import { Icon, IconName } from '../icons';
import { cashDiffText, ROOM_STATUS, fmtDateTime, fmtRemaining, fmtTime, money, stayProgress } from '../format';
import { space, statusColorOf, useTheme } from '../theme';
import { Filter } from '../forms';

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
  const next = room.next_booking;
  const label = [`Phòng ${room.code}`, room.room_type, `${room.capacity} người`, ROOM_STATUS[room.status], remaining, next && `đơn kế tiếp ${fmtTime(next.start_at)}`].filter(Boolean).join(', ');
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
      {next ? <T variant="caption" color={c.info} numberOfLines={1} style={{ marginTop: space.sm }}>Kế tiếp {fmtTime(next.start_at)} · {next.customer_name ?? 'Khách'}</T> : null}
    </Card>
  );
}

interface Board {
  rooms: Room[];
  unpaid?: { id: string; room_code: string; amount_due: number; refund_due: number; customer_name: string | null }[];
  shift_open?: boolean;
}
const CHECKIN_EARLY_MS = 30 * 60000; // server cho nhận phòng sớm tối đa 30 phút

export function RoomBoardScreen() {
  const nav = useNavigation<any>();
  const { user } = useAuth();
  const { busy, run } = useAction();
  const { data, loading, error, reload } = useGet<Board>('/rooms/board');
  const now = useNow();
  const { c } = useTheme();
  const [filter, setFilter] = useState('all');
  const [picked, setPicked] = useState<Room | null>(null);
  // Màn hình này thường mở suốt ở quầy: tự tải lại để thấy đơn mới và thao tác của máy khác.
  useFocusEffect(
    useCallback(() => {
      const t = setInterval(() => {
        if (AppState.currentState === 'active') {
          reload();
        }
      }, 30000);
      return () => clearInterval(t);
    }, [reload]),
  );

  const setStatus = (r: Room, status: 'available' | 'maintenance' | 'cleaning') => {
    setPicked(null);
    return run(async () => {
      await patch(`/rooms/${r.id}/status`, { status });
      await reload();
    });
  };

  // Thao tác theo trạng thái phòng, hiện trong bảng trượt từ đáy (thay cho hộp thoại nhiều nút).
  const own = (r: Room): { icon: IconName; title: string; subtitle?: string; onPress: () => void; tone?: 'danger' }[] => {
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

  type Action = ReturnType<typeof own>[number];
  const actions = (r: Room): Action[] => {
    const b = r.next_booking;
    if (!b) {
      return own(r);
    }
    const who = `${fmtTime(b.start_at)} · ${b.customer_name ?? 'Khách'}`;
    const checkIn: Action = {
      icon: 'circle-check', title: 'Nhận phòng cho đơn đã đặt', subtitle: who,
      onPress: () => {
        setPicked(null);
        run(async () => {
          const res = await post<{ stay: Stay }>(`/stays/check-in/${b.id}`);
          nav.navigate('StayDetail', { id: res.stay.id });
        });
      },
    };
    const view: Action = { icon: 'calendar-days', title: 'Xem đơn kế tiếp', subtitle: who, onPress: () => { setPicked(null); nav.navigate('BookingDetail', { id: b.id }); } };
    const ready = r.status === 'available' && Date.parse(b.start_at) - now <= CHECKIN_EARLY_MS;
    return [...(ready ? [checkIn] : []), ...own(r), view];
  };

  const rooms = data?.rooms ?? [];
  const unpaid = data?.unpaid ?? [];
  const counts = rooms.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
  const shown = filter === 'all' ? rooms : rooms.filter(r => r.status === filter);
  const sel = picked ? actions(picked) : [];
  return (
    <Screen onRefresh={reload} refreshing={loading || busy}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.shift_open === false && user?.role === 'staff' ? (
        <Card style={{ borderColor: c.warning, paddingVertical: space.xs }}>
          <ListRow icon="clock" title="Bạn chưa mở ca" subtitle="Tiền thu khi chưa mở ca sẽ không vào đối soát" onPress={() => nav.navigate('Shift')} />
        </Card>
      ) : null}
      {unpaid.length ? (
        <Card style={{ borderColor: c.warning, paddingVertical: space.xs }}>
          {unpaid.map(u => (
            <ListRow
              key={u.id}
              icon="banknote"
              title={u.amount_due > 0 ? `${u.room_code} chưa thu ${money(u.amount_due)}` : `${u.room_code} chưa trả lại khách ${money(u.refund_due)}`}
              subtitle={u.customer_name ?? 'Khách'}
              onPress={() => nav.navigate('StayDetail', { id: u.id })}
            />
          ))}
        </Card>
      ) : null}
      <Filter options={FILTERS.map(f => ({ key: f.key, label: `${f.label} ${f.key === 'all' ? rooms.length : counts[f.key] ?? 0}` }))} value={filter} onChange={setFilter} />
      {loading && !data ? <SkeletonCards count={4} /> : null}
      {data && shown.length === 0 ? <Empty icon="door-open" text={filter === 'all' ? 'Chưa có phòng nào' : 'Không có phòng ở trạng thái này'} /> : null}
      <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'stretch' }}>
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
  const { c } = useTheme();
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
          <Icon name="door-open" size={28} color={c.primaryText} />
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

interface ShiftSummary { collected_total: number; transactions: number; cash_expected: number; cash_counted: number | null }

export function ShiftScreen() {
  const { busy, run } = useAction();
  const { c } = useTheme();
  const { data, loading, error, reload } = useGet<{ shifts: Shift[] }>('/shifts');
  const [cash, setCash] = useState('');
  const open = data?.shifts.find(s => s.status === 'open');
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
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
                      const r = await post<{ summary: ShiftSummary }>('/shifts/close', {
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
          <KV k="Trong đó tiền mặt" v={money(summary.cash_expected)} />
          {summary.cash_counted !== null ? (
            <>
              <KV k="Tiền mặt kiểm đếm" v={money(summary.cash_counted)} />
              <KV k="Chênh lệch" v={cashDiffText(summary.cash_expected, summary.cash_counted)} bold />
            </>
          ) : null}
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
