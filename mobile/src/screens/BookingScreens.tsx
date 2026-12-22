import React, { useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation';
import type { Booking, BookingDetail, Payment, Room, Stay } from '../types';
import { post } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, Button, Card, Empty, ErrorBox, H, KV, ProgressBar, Row, Screen, T, LoadMore, SkeletonCards, confirm, useAction, useGet, useNow, usePaged, usePasswordPrompt } from '../ui';
import { BOOKING_STATUS, KIND_LABEL, METHOD_LABEL, fmtDateTime, fmtRange, fmtRemaining, isoDateVn, money, stayProgress } from '../format';
import { Icon } from '../icons';
import { space, statusColorOf, useTheme } from '../theme';
import { Filter } from '../forms';
import { FinalBill } from './StayDetailScreen';

const FILTERS: { key: string; label: string }[] = [
  { key: '', label: 'Tất cả' },
  { key: 'pending', label: 'Chờ cọc' },
  { key: 'confirmed', label: 'Đã xác nhận' },
  { key: 'checked_in', label: 'Đang hát' },
  { key: 'completed', label: 'Hoàn thành' },
  { key: 'cancelled', label: 'Đã hủy' },
];

const DAYS = [{ key: '', label: 'Mọi ngày' }, { key: '0', label: 'Hôm nay' }, { key: '1', label: 'Ngày mai' }, { key: '-1', label: 'Hôm qua' }];

export function BookingsScreen() {
  const nav = useNavigation<any>();
  const { user } = useAuth();
  const [status, setStatus] = useState('');
  const [roomId, setRoomId] = useState('');
  const [day, setDay] = useState('');
  const isStaff = user?.role !== 'customer';
  const rooms = useGet<{ rooms: Room[] }>(isStaff ? '/rooms' : null);
  const query = [status && `status=${status}`, roomId && `room_id=${roomId}`, day && `date=${isoDateVn(Number(day))}`].filter(Boolean).join('&');
  const { items, loading, loadingMore, error: listError, reload, more, hasMore } = usePaged<Booking>(`/bookings${query && `?${query}`}`, 'bookings');
  const error = listError ?? rooms.error;
  const refresh = () => { reload(); rooms.reload(); };
  const { c } = useTheme();
  return (
    <Screen onRefresh={refresh} refreshing={loading}>
      {isStaff ? (
        <Button title="Đặt phòng hộ khách" icon="plus" onPress={() => nav.navigate('BookRoom', { forGuest: true })} />
      ) : (
        <Button title="Đặt phòng mới" icon="plus" onPress={() => nav.navigate('BookRoom')} />
      )}
      {isStaff ? <Filter options={DAYS} value={day} onChange={setDay} /> : null}
      <Filter options={FILTERS} value={status} onChange={setStatus} />
      {rooms.data ? (
        <Filter options={[{ key: '', label: 'Mọi phòng' }, ...rooms.data.rooms.map(r => ({ key: r.id, label: r.code }))]} value={roomId} onChange={setRoomId} />
      ) : null}
      {error ? <ErrorBox message={error} onRetry={refresh} /> : null}
      {loading && items.length === 0 ? <SkeletonCards count={3} /> : null}
      {!loading && !error && items.length === 0 ? <Empty icon="calendar-days" text={query ? 'Không có đơn nào khớp bộ lọc' : 'Chưa có đơn đặt phòng'} /> : null}
      {items.map(b => (
        <Card
          key={b.id}
          onPress={() => nav.navigate('BookingDetail', { id: b.id })}
          accessibilityLabel={`Phòng ${b.room_code}, ${b.room_type}, ${BOOKING_STATUS[b.status]}, ${fmtRange(b.start_at, b.end_at)}, ${money(b.total_estimate)}`}
          style={{ borderLeftWidth: 4, borderLeftColor: statusColorOf(c, b.status) }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="heading">{b.room_code} · {b.room_type}</T>
            <Badge text={BOOKING_STATUS[b.status]} status={b.status} />
          </Row>
          <T muted>{fmtRange(b.start_at, b.end_at)}</T>
          {isStaff ? <T muted>Khách: {b.customer_name ?? b.guest_name ?? '—'}</T> : null}
          {b.note ? <T muted variant="caption" numberOfLines={1}>Ghi chú: {b.note}</T> : null}
          <T bold color={c.primaryText} tabular>{money(b.total_estimate)}</T>
        </Card>
      ))}
      <LoadMore hasMore={hasMore} loading={loadingMore} onPress={more} />
    </Screen>
  );
}

export function BookingDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'BookingDetail'>) {
  const { user } = useAuth();
  const { busy, run } = useAction();
  const { ask, node } = usePasswordPrompt();
  const { data, error, reload } = useGet<BookingDetail>(`/bookings/${route.params.id}`);
  const isStaff = user?.role !== 'customer';
  const isManager = user?.role === 'manager';
  const { c } = useTheme();
  const now = useNow(15000);
  const b = data?.booking;
  const stay = data?.stay;
  const holdLeft = data?.pay_before ? (Date.parse(data.pay_before) - now) / 60000 : null;
  const held = data?.cancel?.held ?? 0;
  const free = !!data?.cancel && now <= Date.parse(data.cancel.free_until);

  const payDeposit = (method: 'sandbox' | 'cash' | 'transfer') =>
    run(async () => {
      await post(`/bookings/${route.params.id}/pay-deposit`, { method });
      await reload();
    }, 'Đã ghi nhận tiền cọc, đơn được xác nhận.');

  const cancel = async (force = false) => {
    // Ép hoàn cọc là thao tác nhạy cảm: server yêu cầu nhập lại mật khẩu quản lý.
    const confirmPw = force ? await ask('Xác nhận hoàn cọc ngoại lệ') : undefined;
    if (force && !confirmPw) {
      return;
    }
    await run(async () => {
      const r = await post<{ refunded: number }>(`/bookings/${route.params.id}/cancel`, { force_refund: force, confirm_password: confirmPw });
      await reload();
      Alert.alert('Đã hủy đơn', r.refunded > 0 ? `Hoàn cọc ${money(r.refunded)}` : held > 0 ? 'Không hoàn cọc (hủy sát giờ).' : 'Đơn chưa đặt cọc nên không phát sinh hoàn tiền.');
    });
  };

  const checkIn = () =>
    run(async () => {
      const r = await post<{ stay: Stay }>(`/stays/check-in/${route.params.id}`);
      navigation.replace('StayDetail', { id: r.stay.id });
    });

  if (error) {
    return <Screen><ErrorBox message={error} onRetry={reload} /></Screen>;
  }
  if (!b) {
    return <Screen><SkeletonCards count={2} /></Screen>;
  }
  const phone = b.customer_phone ?? b.guest_phone;
  const expired = holdLeft !== null && holdLeft <= 0;
  return (
    <Screen onRefresh={reload}>
      {node}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="title">Phòng {b.room_code}</T>
          <Badge text={BOOKING_STATUS[b.status]} status={b.status} />
        </Row>
        <T muted>{b.room_type}</T>
        <View style={{ height: space.sm }} />
        <KV k="Thời gian" v={fmtRange(b.start_at, b.end_at)} />
        <KV k="Số người" v={String(b.guests)} />
        <KV k="Khách" v={b.customer_name ?? b.guest_name ?? '—'} />
        {isStaff ? <KV k="Liên hệ" v={phone ?? '—'} /> : null}
        {b.note ? <T>Ghi chú: {b.note}</T> : null}
        <KV k="Tạm tính" v={money(b.total_estimate)} bold />
        <KV k="Tiền cọc (30%)" v={money(b.deposit)} bold />
        {isStaff && phone ? <Button title={`Gọi ${phone}`} icon="phone" variant="secondary" size="sm" onPress={() => run(() => Linking.openURL(`tel:${phone.replace(/[^0-9+]/g, '')}`))} /> : null}
      </Card>

      {stay ? <StaySummary stay={stay} now={now} /> : null}

      {data.payments.length ? (
        <>
          <H>Giao dịch</H>
          {data.payments.map(p => (
            <Card key={p.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold>{KIND_LABEL[p.kind]}</T>
                <T bold tabular color={p.kind === 'refund' ? c.danger : c.success}>
                  {p.kind === 'refund' ? '−' : '+'}{money(p.amount)}
                </T>
              </Row>
              <T muted size={12}>{METHOD_LABEL[p.method]} · {p.ref} · {fmtDateTime(p.created_at)}</T>
            </Card>
          ))}
        </>
      ) : null}

      {b.status === 'pending' ? (
        <>
          <Card>
            <Row>
              <Icon name="clock" size={18} color={c.warning} />
              <T muted={!expired} color={expired ? c.danger : undefined} style={{ marginLeft: space.sm, flex: 1 }}>
                {expired ? 'Đã hết thời gian giữ chỗ. Đơn sẽ tự hủy, hãy đặt lại.' : holdLeft !== null ? `Còn ${holdLeft < 1 ? 'dưới 1' : Math.floor(holdLeft)} phút để đặt cọc, sau đó đơn tự hủy.` : 'Đơn được giữ chỗ 15 phút, cần đặt cọc để xác nhận.'}
              </T>
            </Row>
          </Card>
          {isStaff ? (
            <>
              <Button title={`Thu cọc tiền mặt ${money(b.deposit)}`} loading={busy} onPress={() => payDeposit('cash')} />
              <Button title="Thu cọc chuyển khoản" variant="secondary" loading={busy} onPress={() => payDeposit('transfer')} />
            </>
          ) : (
            <Button title={`Thanh toán cọc ${money(b.deposit)} (cổng thử nghiệm)`} loading={busy} onPress={() => payDeposit('sandbox')} />
          )}
        </>
      ) : null}

      {b.status === 'confirmed' && isStaff ? <Button title="Check-in (mở phòng)" loading={busy} onPress={checkIn} /> : null}
      {stay && isStaff && (stay.status === 'active' || !stay.paid) ? (
        <Button title={stay.status === 'active' ? 'Xem phiên đang hát' : 'Thu tiền phiên này'} onPress={() => navigation.replace('StayDetail', { id: stay.id })} />
      ) : null}

      {(b.status === 'pending' || b.status === 'confirmed') ? (
        <>
          <Button
            title="Hủy đơn"
            variant="danger"
            loading={busy}
            onPress={() =>
              confirm(
                'Hủy đơn?',
                held === 0 ? 'Đơn chưa đặt cọc nên hủy không mất phí.'
                  : free ? `Sẽ hoàn cọc ${money(held)}. Hủy từ ${fmtDateTime(data.cancel!.free_until)} trở đi thì mất cọc.`
                    : `Đã quá hạn hủy miễn phí (${fmtDateTime(data.cancel!.free_until)}): tiền cọc ${money(held)} sẽ không được hoàn.`,
                () => cancel(false), true)
            }
          />
          {isManager && b.status === 'confirmed' ? (
            <Button title="Hủy & hoàn cọc (ngoại lệ)" variant="ghost" onPress={() => confirm('Hoàn cọc ngoại lệ?', 'Chỉ quản lý được ép hoàn cọc.', () => cancel(true), true)} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** Phiên hát của đơn: đang hát thì hiện giờ còn lại và món đã gọi, xong thì hiện hóa đơn. */
function StaySummary({ stay, now }: { stay: NonNullable<BookingDetail['stay']>; now: number }) {
  const { c } = useTheme();
  const live = stay.status === 'active' ? stayProgress(stay.checkin_at, stay.end_at, now) : null;
  return (
    <>
      <H>{live ? 'Đang hát' : 'Hóa đơn'}</H>
      <Card>
        <KV k="Vào lúc" v={fmtDateTime(stay.checkin_at)} />
        {live ? <KV k="Dự kiến đến" v={fmtDateTime(stay.end_at)} /> : <KV k="Ra lúc" v={fmtDateTime(stay.checkout_at)} />}
        {live?.valid ? (
          <>
            <ProgressBar value={live.ratio} color={live.minutesLeft <= 10 ? c.danger : c.primaryText} label="Tiến độ phiên hát" />
            <T variant="label" color={live.minutesLeft <= 10 ? c.danger : c.text}>{fmtRemaining(live.minutesLeft)}</T>
          </>
        ) : null}
        {stay.items.map(i => <KV key={i.id} k={`${i.qty} × ${i.name}`} v={money(i.unit_price * i.qty)} />)}
        {live ? <T muted variant="caption">Tiền giờ được tính khi trả phòng, theo thời gian thực tế.</T> : null}
      </Card>
      {live ? null : <FinalBill s={stay} />}
      {live ? null : <Badge text={stay.paid ? 'Đã thanh toán' : 'Chờ thanh toán'} color={stay.paid ? c.success : c.warning} />}
    </>
  );
}

export function PaymentsScreen() {
  const { items, loading, loadingMore, error, reload, more, hasMore } = usePaged<Payment>('/payments', 'payments');
  const { c } = useTheme();
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && items.length === 0 ? <SkeletonCards count={3} /> : null}
      {!loading && !error && items.length === 0 ? <Empty icon="credit-card" text="Chưa có giao dịch" /> : null}
      {items.map(p => (
        <Card key={p.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{KIND_LABEL[p.kind]}</T>
            <T bold tabular color={p.kind === 'refund' ? c.danger : c.success}>
              {p.kind === 'refund' ? '−' : '+'}{money(p.amount)}
            </T>
          </Row>
          <T muted size={12}>{METHOD_LABEL[p.method]} · {p.ref}</T>
          <T muted size={12}>{fmtDateTime(p.created_at)}</T>
        </Card>
      ))}
      <LoadMore hasMore={hasMore} loading={loadingMore} onPress={more} />
    </Screen>
  );
}
