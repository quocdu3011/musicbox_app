import React, { useState } from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BookingStatus, Customer } from '../../types';
import { Badge, BottomSheet, Card, Empty, ErrorBox, H, KV, ListRow, Row, SkeletonCards, T, useGet } from '../../ui';
import { BOOKING_STATUS, fmtDate, fmtRange, money } from '../../format';
import { Filter, SearchField, between, grow } from '../../forms';

type Sort = 'spent' | 'visits' | 'recent' | 'new';
const SORTS: { key: Sort; label: string }[] = [
  { key: 'spent', label: 'Chi nhiều nhất' },
  { key: 'visits', label: 'Đến nhiều nhất' },
  { key: 'recent', label: 'Mới ghé' },
  { key: 'new', label: 'Mới đăng ký' },
];
interface History { id: string; start_at: string; end_at: string; status: BookingStatus; total_estimate: number; total_amount: number | null; room_code: string }

export function CustomersTab() {
  const nav = useNavigation<any>();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('spent');
  const [open, setOpen] = useState<string | null>(null);
  const list = useGet<{ customers: Customer[]; total: number }>(`/customers?sort=${sort}&q=${encodeURIComponent(q)}`);
  const one = useGet<{ customer: Customer & { cancelled: number }; bookings: History[] }>(open ? `/customers/${open}` : null);
  const d = one.data;
  return (
    <>
      <SearchField label="Tìm theo tên, email, số điện thoại" onSearch={setQ} />
      <Filter options={SORTS} value={sort} onChange={setSort} />
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data ? <SkeletonCards /> : null}
      {list.data ? <H>Khách hàng ({list.data.total})</H> : null}
      {list.data?.customers.length === 0 ? <Empty icon="users" text="Không tìm thấy khách nào" /> : null}
      {list.data?.customers.map(u => (
        <Card key={u.id} onPress={() => setOpen(u.id)} accessibilityLabel={`${u.full_name}, đã chi ${money(u.spent)}, ${u.visits} lượt`}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{u.full_name}</T>
              <T muted variant="caption">{u.phone ?? u.email}</T>
            </View>
            <T bold tabular>{money(u.spent)}</T>
          </Row>
          <T muted variant="caption">{u.visits} lượt · {u.points} điểm · {u.last_visit ? `ghé gần nhất ${fmtDate(u.last_visit)}` : 'chưa ghé lần nào'}</T>
        </Card>
      ))}
      {list.data && list.data.total > list.data.customers.length ? <T muted>Đang hiện {list.data.customers.length} khách đầu tiên, hãy tìm kiếm để thu hẹp.</T> : null}

      <BottomSheet visible={!!open} onClose={() => setOpen(null)} title={d?.customer.full_name ?? 'Khách hàng'}>
        {one.error ? <ErrorBox message={one.error} onRetry={one.reload} /> : null}
        {!d && !one.error ? <SkeletonCards count={1} /> : null}
        {d ? (
          <>
            <KV k="Email" v={d.customer.email} />
            <KV k="Điện thoại" v={d.customer.phone ?? '—'} />
            <KV k="Khách từ" v={fmtDate(d.customer.created_at)} />
            <KV k="Tổng chi tiêu" v={money(d.customer.spent)} bold />
            <KV k="Trung bình mỗi lượt" v={d.customer.visits ? money(d.customer.spent / d.customer.visits) : '—'} />
            <KV k="Số lượt hát" v={String(d.customer.visits)} />
            <KV k="Đơn đã hủy" v={String(d.customer.cancelled)} />
            <KV k="Điểm hiện có" v={String(d.customer.points)} />
            <H>Lịch sử đơn</H>
            {d.bookings.length === 0 ? <T muted>Chưa có đơn nào</T> : null}
            {d.bookings.map(b => (
              <ListRow
                key={b.id}
                title={`${b.room_code} · ${money(b.total_amount ?? b.total_estimate)}`}
                subtitle={fmtRange(b.start_at, b.end_at)}
                right={<Badge text={BOOKING_STATUS[b.status]} status={b.status} />}
                onPress={() => { setOpen(null); nav.navigate('BookingDetail', { id: b.id }); }}
              />
            ))}
          </>
        ) : null}
      </BottomSheet>
    </>
  );
}
