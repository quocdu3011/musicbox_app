import React, { useState } from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { Attention, Overview } from '../../types';
import { BusyGrid, Donut, RankList, TimeChart } from '../../charts';
import { Button, Card, Empty, ErrorBox, H, KV, ListRow, Row, Screen, SkeletonCards, T, useGet } from '../../ui';
import { EXPENSE_LABEL, METHOD_LABEL, PeriodKey, dayMonth, fmtDateTime, money, percent, periodRange } from '../../format';
import { Icon, IconName } from '../../icons';
import { SERIES, space, useTheme } from '../../theme';
import { PeriodPicker, between } from './shared';

interface Summary { active_stays: number; bookings_today: number }
export interface RoomRow { room_code: string; room_type: string; stays: number; used_hours: number; billed: number; items_total: number; room_total: number }
interface StaffRow { user_id: string; full_name: string; transactions: number; net: number }
interface ItemRow { name: string; qty: number; revenue: number; cost: number; gross_profit: number }

/** Mỗi hạng mục giữ một màu cố định, không đổi khi thứ hạng hoặc kỳ thay đổi. */
const METHOD_KEYS = Object.keys(METHOD_LABEL);
const EXPENSE_KEYS = Object.keys(EXPENSE_LABEL);

/** Thay đổi so với kỳ trước. `points`: chỉ số đã là tỷ lệ nên so bằng điểm phần trăm. */
export function deltaText(now: number, before: number, points = false): { text: string; dir: -1 | 0 | 1 } {
  const dir = Math.sign(now - before) as -1 | 0 | 1;
  if (dir === 0) {
    return { text: 'Không đổi', dir };
  }
  if (points) {
    return { text: `${percent(Math.abs(now - before)).replace('%', '')} điểm %`, dir };
  }
  // Kỳ trước bằng 0 hoặc âm (lỗ) thì phần trăm vô nghĩa
  return { text: before > 0 ? percent(Math.abs(now - before) / before) : `Kỳ trước ${before < 0 ? '−' : ''}${before === 0 ? '0' : money(-before)}`, dir };
}

function Stat({ label, value, now, before, points, lowerIsBetter }: { label: string; value: string; now: number; before: number; points?: boolean; lowerIsBetter?: boolean }) {
  const { c } = useTheme();
  const d = deltaText(now, before, points);
  const good = d.dir === 0 ? null : (d.dir > 0) !== !!lowerIsBetter;
  const color = good === null ? c.muted : good ? c.success : c.danger;
  return (
    <Card style={half}>
      <T muted variant="caption">{label}</T>
      <T variant="heading">{value}</T>
      <View accessible accessibilityLabel={`${d.dir > 0 ? 'Tăng ' : d.dir < 0 ? 'Giảm ' : ''}${d.text} so với kỳ trước`}>
        <Row>
          {d.dir ? <Icon name={d.dir > 0 ? 'trending-up' : 'trending-down'} size={14} color={color} /> : null}
          <T variant="caption" color={color} style={d.dir ? iconGap : undefined}>{d.text}</T>
        </Row>
      </View>
    </Card>
  );
}
const half = { width: '48.5%' } as const;
const tiles = { flexWrap: 'wrap', justifyContent: 'space-between' } as const;
const iconGap = { marginLeft: space.xs };

function AttentionCard({ data }: { data: Attention }) {
  const nav = useNavigation<any>();
  const [all, setAll] = useState(false);
  const stay = (id: string) => () => nav.navigate('StayDetail', { id });
  const rows: { key: string; icon: IconName; title: string; subtitle: string; onPress: () => void }[] = [
    ...data.overdue_stays.map(s => ({ key: s.id, icon: 'clock' as const, title: `${s.room_code} quá giờ`, subtitle: `${s.customer_name ?? 'Khách'} · hết giờ lúc ${fmtDateTime(s.end_at)}`, onPress: stay(s.id) })),
    ...data.unpaid_stays.map(s => ({
      key: s.id, icon: 'banknote' as const, title: `${s.room_code} ${s.amount_due > 0 ? 'chưa thu tiền' : 'chưa trả lại cọc dư'}`,
      subtitle: `${s.customer_name ?? 'Khách'} · ${money(s.amount_due > 0 ? s.amount_due : s.refund_due)}`, onPress: stay(s.id),
    })),
    ...data.pending_bookings.map(b => ({ key: b.id, icon: 'calendar-days' as const, title: `${b.room_code} chờ đặt cọc`, subtitle: `${b.customer_name ?? 'Khách'} · ${fmtDateTime(b.start_at)} · cọc ${money(b.deposit)}`, onPress: () => nav.navigate('BookingDetail', { id: b.id }) })),
    ...(data.low_stock.length
      ? [{ key: 'stock', icon: 'package' as const, title: `${data.low_stock.length} món sắp hết hàng`, subtitle: data.low_stock.map(m => `${m.name} (${m.stock})`).join(', '), onPress: () => nav.navigate('Admin', { tab: 'menu' }) }]
      : []),
  ];
  return (
    <>
      <H>{rows.length ? `Cần xử lý (${rows.length})` : 'Cần xử lý'}</H>
      <Card>
        {rows.length === 0 ? <ListRow icon="circle-check" title="Không có việc tồn đọng" /> : null}
        {(all ? rows : rows.slice(0, 4)).map(({ key, ...r }) => <ListRow key={key} {...r} />)}
        {rows.length > 4 ? <Button variant="ghost" size="sm" title={all ? 'Thu gọn' : `Xem tất cả ${rows.length} việc`} onPress={() => setAll(!all)} /> : null}
      </Card>
    </>
  );
}

export function DashboardScreen() {
  const { scheme } = useTheme();
  const [period, setPeriod] = useState<PeriodKey>('7d');
  const { from, to } = periodRange(period);
  const q = `?from=${from}&to=${to}`;
  const sum = useGet<Summary>('/reports/summary');
  const todo = useGet<Attention>('/reports/attention');
  const over = useGet<Overview>(`/reports/overview${q}`);
  const rooms = useGet<{ rows: RoomRow[] }>(`/reports/by-room${q}`);
  const items = useGet<{ rows: ItemRow[] }>(`/reports/items${q}`);
  const staff = useGet<{ rows: StaffRow[] }>(`/reports/by-staff${q}`);
  const all = [sum, todo, over, rooms, items, staff];
  const reload = () => all.forEach(x => x.reload());
  const error = all.find(x => x.error)?.error;
  const o = over.data;
  const k = o?.current;
  const p = o?.previous;
  const colors = SERIES[scheme];
  const slices = (rows: { key: string; amount: number }[], keys: string[], labels: Record<string, string>) =>
    keys.flatMap((key, i) => {
      const row = rows.find(r => r.key === key);
      return row ? [{ key, label: labels[key], value: row.amount, color: colors[i] }] : [];
    });
  const label = (period_: string) => (o?.group === 'hour' ? `${Number(period_)}h` : dayMonth(period_));

  return (
    <Screen onRefresh={reload} refreshing={over.loading}>
      <PeriodPicker value={period} onChange={setPeriod} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {sum.data ? <T muted>Ngay lúc này: {sum.data.active_stays} phòng đang hát, {sum.data.bookings_today} đơn trong hôm nay</T> : null}
      {todo.data ? <AttentionCard data={todo.data} /> : null}

      <H>Chỉ số chính</H>
      {!o && !error ? <SkeletonCards count={3} /> : null}
      {o && k && p ? (
        <>
          <T muted variant="caption">{o.days === 1 ? 'So với cùng giờ hôm qua' : `So với ${o.days} ngày liền trước, tính đến cùng thời điểm`}</T>
          <Row style={{ ...tiles, marginTop: space.sm }}>
            <Stat label="Doanh thu thực thu" value={money(k.revenue)} now={k.revenue} before={p.revenue} />
            <Stat label={k.profit >= 0 ? 'Lãi' : 'Lỗ'} value={money(Math.abs(k.profit))} now={k.profit} before={p.profit} />
            <Stat label="Lượt hát" value={String(k.stays)} now={k.stays} before={p.stays} />
            <Stat label="Hóa đơn trung bình" value={money(k.avg_bill)} now={k.avg_bill} before={p.avg_bill} />
            <Stat label="Công suất phòng" value={percent(k.occupancy_rate)} now={k.occupancy_rate} before={p.occupancy_rate} points />
            <Stat label={`Tỷ lệ hủy (${k.cancelled}/${k.bookings} đơn)`} value={percent(k.cancel_rate)} now={k.cancel_rate} before={p.cancel_rate} points lowerIsBetter />
          </Row>

          <H>{o.group === 'hour' ? 'Doanh thu theo giờ' : 'Doanh thu theo ngày'}</H>
          <Card>
            <TimeChart key={`rev-${period}`} kind="bar" title="doanh thu" points={o.series.map(s => ({ key: s.period, label: label(s.period), value: s.revenue }))} />
          </Card>

          <H>Lãi / lỗ</H>
          <Card>
            {o.group === 'day' ? <TimeChart key={`profit-${period}`} kind="line" title="lãi lỗ" points={o.series.map(s => ({ key: s.period, label: label(s.period), value: s.profit ?? 0 }))} /> : null}
            <KV k="Doanh thu thực thu" v={money(k.revenue)} />
            <KV k="Chi phí vận hành" v={`− ${money(k.expenses)}`} />
            <KV k="Giá vốn đồ ăn, uống" v={`− ${money(k.cogs)}`} />
            <KV k={k.profit >= 0 ? 'Lãi' : 'Lỗ'} v={money(Math.abs(k.profit))} bold />
          </Card>

          <H>Khách trả bằng</H>
          <Card>
            {o.methods.length ? <Donut title="Doanh thu theo phương thức" slices={slices(o.methods, METHOD_KEYS, METHOD_LABEL)} /> : <Empty icon="credit-card" text="Chưa có giao dịch trong kỳ này" />}
          </Card>
          <H>Cơ cấu chi phí</H>
          <Card>
            {o.expenses.length ? <Donut title="Chi phí theo nhóm" slices={slices(o.expenses, EXPENSE_KEYS, EXPENSE_LABEL)} /> : <Empty icon="wallet" text="Chưa ghi khoản chi nào trong kỳ này" />}
          </Card>

          <H>Giờ đông khách</H>
          <Card>
            {o.busy.length ? <BusyGrid key={period} cells={o.busy} /> : <Empty icon="clock" text="Chưa có lượt hát trong kỳ này" />}
          </Card>
        </>
      ) : null}

      {items.data ? (
        <>
          <H>Món doanh thu cao</H>
          <Card>
            {items.data.rows.length ? (
              <RankList rows={[...items.data.rows].sort((x, y) => y.revenue - x.revenue).slice(0, 5).map(r => ({ key: r.name, title: r.name, value: r.revenue, detail: `${r.qty} phần · lãi gộp ${money(r.gross_profit)}` }))} />
            ) : <Empty icon="utensils" text="Chưa bán món nào trong kỳ này" />}
          </Card>
        </>
      ) : null}
      {rooms.data ? (
        <>
          <H>Theo phòng</H>
          <Card>
            <RankList rows={rooms.data.rows.map(r => ({ key: r.room_code, title: `${r.room_code} · ${r.room_type}`, value: r.billed, detail: `${r.stays} lượt · Giờ hát ${money(r.room_total)} · Đồ ăn/uống ${money(r.items_total)}` }))} />
          </Card>
        </>
      ) : null}
      {staff.data ? (
        <>
          <H>Theo người thu tiền</H>
          <Card>
            {staff.data.rows.map(r => (
              <Row key={r.user_id} style={between}>
                <ListRow icon="user" title={r.full_name} subtitle={`${r.transactions} giao dịch`} />
                <T bold tabular>{money(r.net)}</T>
              </Row>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
