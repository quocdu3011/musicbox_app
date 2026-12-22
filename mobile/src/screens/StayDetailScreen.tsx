import React, { useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation';
import type { BillPreview, BookingStay, MenuItem, Room, Stay } from '../types';
import { del, get, post } from '../api';
import {
  Badge, BottomSheet, Button, Card, Chip, Empty, ErrorBox, Field, H, IconButton, KV, ListRow, ProgressBar, Row, Screen, SkeletonCards, T,
  confirm, useAction, useGet, useNow,
} from '../ui';
import { billBreakdown, fmtDateTime, fmtRemaining, money, pointsToVnd, stayProgress } from '../format';
import { space, useTheme } from '../theme';
import { FormSheet, intOf } from '../forms';

/** Phần "Hóa đơn" sau check-out: tách tiền giờ, đồ ăn/uống, giảm giá, cọc và số phải thu/hoàn. */
export function FinalBill({ s }: { s: Stay | BookingStay }) {
  const b = billBreakdown(s.total_amount, s.items_total, s.discount);
  return (
    <Card>
      <KV k="Tiền giờ hát" v={money(b.room)} />
      <KV k="Tiền đồ ăn / uống" v={money(b.items)} />
      {s.discount ? <KV k={`Giảm giá${s.promo_code ? ` (${s.promo_code})` : ''}${s.points_used ? ` · dùng ${s.points_used} điểm` : ''}`} v={`− ${money(s.discount)}`} /> : null}
      <KV k="Tổng cộng" v={money(s.total_amount)} bold />
      <KV k="Đã đặt cọc" v={money(s.deposit_paid)} />
      {s.amount_due ? <KV k="Khách cần trả" v={money(s.amount_due)} bold /> : null}
      {s.refund_due ? <KV k="Hoàn lại cho khách" v={money(s.refund_due)} bold /> : null}
    </Card>
  );
}

export function StayDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'StayDetail'>) {
  const { c } = useTheme();
  const { busy, run } = useAction();
  const now = useNow();
  const id = route.params.id;
  const { data, loading, error, reload } = useGet<{ stay: Stay }>(`/stays/${id}`);
  const [sheet, setSheet] = useState<'menu' | 'rooms' | null>(null);
  const [promo, setPromo] = useState('');
  const [preview, setPreview] = useState<BillPreview | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [pointsBalance, setPointsBalance] = useState<number | null>(null); // giữ riêng để chip dùng điểm không biến mất khi làm mới bản xem trước
  const menuQ = useGet<{ items: MenuItem[] }>(sheet === 'menu' ? '/menu' : null);
  const boardQ = useGet<{ rooms: Room[] }>(sheet === 'rooms' ? '/rooms/board' : null);
  const s = data?.stay;
  const [cart, setCart] = useState<Record<string, number>>({});
  const [given, setGiven] = useState('');
  const menu = menuQ.data?.items.filter(m => m.active) ?? [];
  const picked = Object.values(cart).reduce((a, n) => a + n, 0);
  const cartTotal = menu.reduce((a, m) => a + m.price * (cart[m.id] ?? 0), 0);
  const setQty = (itemId: string, n: number) => setCart(({ [itemId]: _old, ...rest }) => (n > 0 ? { ...rest, [itemId]: n } : rest));

  const act = (path: string, body?: unknown, okMsg?: string) =>
    run(async () => {
      await post(`/stays/${id}/${path}`, body);
      await reload();
    }, okMsg);

  if (error) {
    return <Screen><ErrorBox message={error} onRetry={reload} /></Screen>;
  }
  if (!s) {
    return <Screen>{loading ? <SkeletonCards count={3} /> : <Empty text="Không tìm thấy phiên hát" />}</Screen>;
  }
  const done = s.status === 'completed';
  const due = s.amount_due ?? 0;
  const refunding = due === 0 && !!s.refund_due;
  const givenNum = intOf(given);
  const live = !done ? stayProgress(s.checkin_at, s.end_at, now) : null;
  const urgent = !!live?.valid && (live.overdue || live.minutesLeft <= 10);
  const lines = s.items?.filter(i => !i.voided) ?? [];
  const roomChoices = boardQ.data?.rooms.filter(r => r.status === 'available' && r.capacity >= s.guests) ?? [];

  return (
    <Screen onRefresh={reload}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="display">{s.room_code}</T>
          <Badge text={done ? (s.paid ? 'Đã thanh toán' : 'Chờ thanh toán') : 'Đang hát'} color={done ? (s.paid ? c.success : c.warning) : c.accent} />
        </Row>
        <T muted>{s.room_type} · {money(s.price_per_hour)}/giờ</T>
        {live?.valid ? (
          <View style={{ marginTop: space.md }}>
            <ProgressBar value={live.ratio} color={urgent ? c.danger : c.primaryText} label="Tiến độ phiên hát" />
            <T variant="label" color={urgent ? c.danger : c.text} tabular style={{ marginTop: space.xs }}>{fmtRemaining(live.minutesLeft)}</T>
          </View>
        ) : null}
        <View style={{ height: space.md }} />
        <KV k="Khách" v={s.customer_name ?? '—'} />
        <KV k="Số người" v={String(s.guests)} />
        <KV k="Vào lúc" v={fmtDateTime(s.checkin_at)} />
        <KV k="Dự kiến đến" v={fmtDateTime(s.end_at)} />
        {done ? <KV k="Ra lúc" v={fmtDateTime(s.checkout_at)} /> : null}
        {s.note ? <T>Ghi chú: {s.note}</T> : null}
      </Card>

      <H>Đồ ăn / uống</H>
      <Card>
        {lines.length ? (
          lines.map(i => (
            <Row key={i.id} style={{ justifyContent: 'space-between' }}>
              <T style={{ flex: 1 }}>{i.qty} × {i.name}</T>
              <T bold tabular>{money(i.unit_price * i.qty)}</T>
              {!done ? (
                <IconButton
                  icon="x"
                  tone="danger"
                  label={`Hủy món ${i.name}`}
                  onPress={() => confirm('Hủy món?', `${i.qty} × ${i.name}`, () => run(async () => { await del(`/stays/${id}/items/${i.id}`); await reload(); }), true)}
                />
              ) : null}
            </Row>
          ))
        ) : (
          <T muted>Chưa gọi món nào</T>
        )}
        <KV k="Tiền đồ ăn / uống" v={money(s.items_total ?? 0)} bold />
        {!done ? <Button title="Thêm món" icon="utensils" variant="secondary" onPress={() => { setCart({}); setSheet('menu'); }} /> : null}
      </Card>

      {done ? <FinalBill s={s} /> : null}

      {!done ? (
        <>
          <H>Thao tác</H>
          <Row>
            <Button style={{ flex: 1, marginRight: space.sm }} variant="secondary" icon="clock" title="+30 phút" loading={busy} onPress={() => act('extend', { minutes: 30 }, 'Đã gia hạn 30 phút')} />
            <Button style={{ flex: 1 }} variant="secondary" icon="clock" title="+1 giờ" loading={busy} onPress={() => act('extend', { minutes: 60 }, 'Đã gia hạn 1 giờ')} />
          </Row>
          <Button title="Đổi phòng" icon="door-open" variant="secondary" onPress={() => setSheet('rooms')} />

          <H>Thanh toán</H>
          <Card>
            <Field label="Mã khuyến mãi (nếu có)" value={promo} onChangeText={v => { setPromo(v.toUpperCase()); setPreview(null); }} autoCapitalize="characters" maxLength={20} />
            <Button
              title="Xem hóa đơn tạm tính"
              variant="secondary"
              icon="receipt"
              loading={busy}
              onPress={() =>
                run(async () => {
                  const qs = [promo.trim() ? `promo_code=${encodeURIComponent(promo.trim())}` : '', usePoints ? 'use_points=true' : ''].filter(Boolean).join('&');
                  const pv = await get<BillPreview>(`/stays/${id}/bill${qs ? `?${qs}` : ''}`);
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
              <View style={{ marginTop: space.sm }}>
                <KV k="Tiền giờ hát (tạm tính)" v={money(preview.room)} />
                <KV k="Tiền đồ ăn / uống" v={money(preview.items)} />
                {preview.discount ? <KV k={preview.points_used ? `Giảm giá (gồm ${preview.points_used} điểm)` : 'Giảm giá'} v={`− ${money(preview.discount)}`} /> : null}
                <KV k="Tạm tính phải trả" v={money(preview.payable)} bold />
                {preview.promo_error ? <T color={c.danger}>{preview.promo_error}</T> : null}
              </View>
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
          <H>{refunding ? 'Trả lại khách' : 'Thu tiền'}</H>
          {refunding ? null : (
            <Card>
              <Field label="Khách đưa tiền mặt (để trống nếu vừa đủ)" value={given} onChangeText={setGiven} keyboardType="number-pad" />
              {givenNum !== null && !Number.isNaN(givenNum) ? (
                <KV k={givenNum >= due ? 'Tiền thừa trả khách' : 'Còn thiếu'} v={money(Math.abs(givenNum - due))} bold />
              ) : null}
            </Card>
          )}
          <Button title={refunding ? 'Đã trả lại bằng tiền mặt' : 'Đã nhận tiền mặt'} icon="banknote" loading={busy} onPress={() => act('pay', { method: 'cash' }, 'Đã ghi nhận thanh toán')} />
          <Button title={refunding ? 'Đã trả lại bằng chuyển khoản' : 'Đã nhận chuyển khoản'} icon="credit-card" variant="secondary" loading={busy} onPress={() => act('pay', { method: 'transfer' }, 'Đã ghi nhận thanh toán')} />
        </>
      ) : null}
      {done && s.paid ? <Button title="Về sơ đồ phòng" variant="secondary" onPress={() => navigation.popToTop()} /> : null}

      <FormSheet
        visible={sheet === 'menu'} title="Thêm món" onClose={() => setSheet(null)}
        submit={picked ? `Thêm ${picked} món · ${money(cartTotal)}` : 'Chọn món để thêm'} okMsg={`Đã thêm ${picked} món`} disabled={!picked}
        onSubmit={async () => {
          await post(`/stays/${id}/items`, { items: Object.entries(cart).map(([menu_item_id, qty]) => ({ menu_item_id, qty })) });
          await reload();
        }}>
        {menuQ.error ? <ErrorBox message={menuQ.error} onRetry={menuQ.reload} /> : null}
        {menuQ.loading && !menuQ.data ? <SkeletonCards count={2} /> : null}
        {menu.map(m => {
          const n = cart[m.id] ?? 0;
          const max = Math.min(99, m.stock ?? 99);
          return (
            <ListRow
              key={m.id}
              icon="utensils"
              image={m.image ?? null}
              title={m.name}
              subtitle={max <= 0 ? 'Hết hàng' : `${money(m.price)}${m.stock !== null ? ` · còn ${m.stock}` : ''}`}
              right={max <= 0 ? <Badge text="Hết" color={c.muted} /> : (
                <Row>
                  {n ? <IconButton icon="minus" label={`Bớt ${m.name}`} onPress={() => setQty(m.id, n - 1)} /> : null}
                  {n ? <T bold tabular>{n}</T> : null}
                  {n < max ? <IconButton icon="plus" label={`Thêm ${m.name}`} onPress={() => setQty(m.id, n + 1)} /> : null}
                </Row>
              )}
            />
          );
        })}
        {menuQ.data && menu.length === 0 ? <Empty icon="utensils" text="Thực đơn trống" /> : null}
      </FormSheet>

      <BottomSheet visible={sheet === 'rooms'} onClose={() => setSheet(null)} title="Đổi sang phòng khác">
        <T muted variant="caption">Tiền tính theo đơn giá của phòng mới tại lúc check-out.</T>
        {boardQ.loading && !boardQ.data ? <SkeletonCards count={2} /> : null}
        {roomChoices.map(r => (
          <ListRow
            key={r.id}
            icon="door-open"
            title={`${r.code} · ${r.room_type}`}
            subtitle={`Tối đa ${r.capacity} người`}
            onPress={() =>
              confirm('Đổi phòng?', `Chuyển sang phòng ${r.code}. Tiền tính theo đơn giá phòng mới.`, async () => {
                const ok = await run(() => post(`/stays/${id}/change-room`, { room_id: r.id }), `Đã chuyển sang phòng ${r.code}`);
                if (ok) {
                  setSheet(null);
                  reload();
                }
              })
            }
          />
        ))}
        {boardQ.data && roomChoices.length === 0 ? <Empty icon="door-open" text="Không có phòng trống phù hợp" /> : null}
      </BottomSheet>
    </Screen>
  );
}
