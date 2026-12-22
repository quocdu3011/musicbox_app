import React, { useState } from 'react';
import { View } from 'react-native';
import type { Shift, User } from '../../types';
import { del, post } from '../../api';
import { Badge, Button, Card, Empty, ErrorBox, H, KV, Row, SkeletonCards, Stepper, T, confirm, useAction, useGet } from '../../ui';
import { cashDiffText, dowLabel, fmtDateTime, fmtTime, isoDateVn, money, vnToIso } from '../../format';
import { useTheme } from '../../theme';
import { Choice, Filter, FormSheet, between, grow } from '../../forms';

const FILTERS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'scheduled', label: 'Đã xếp' },
  { key: 'open', label: 'Đang mở' },
  { key: 'closed', label: 'Đã đóng' },
  { key: 'diff', label: 'Lệch tiền' },
];
/** Chỉ so được khi ca đã đóng, có đếm tiền, và server đã ghi số tiền mặt trong ca. */
const reconciled = (s: Shift): s is Shift & { cash_expected: number; cash_counted: number } => typeof s.cash_expected === 'number' && typeof s.cash_counted === 'number';

export function ShiftsTab() {
  const { c } = useTheme();
  const { run } = useAction();
  const users = useGet<{ users: (User & { active: boolean })[] }>('/users?role=staff');
  const shifts = useGet<{ shifts: Shift[] }>('/shifts');
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [day, setDay] = useState('0');
  const [startH, setStartH] = useState(9);
  const [hours, setHours] = useState(8);

  const schedule = async () => {
    const [y, mo, d] = isoDateVn(Number(day)).split('-').map(Number);
    const start = vnToIso(y, mo, d, startH, 0);
    await post('/shifts', { user_id: staffId, start_at: start, end_at: new Date(Date.parse(start) + hours * 3600000).toISOString() });
    await shifts.reload();
  };
  const list = shifts.data?.shifts.filter(s => filter === 'all' || (filter === 'diff' ? reconciled(s) && s.cash_expected !== s.cash_counted : s.status === filter)) ?? [];

  return (
    <>
      <Button title="Xếp ca mới" icon="plus" onPress={() => setAdding(true)} />
      <Filter options={FILTERS} value={filter} onChange={setFilter} />
      {shifts.error ? <ErrorBox message={shifts.error} onRetry={shifts.reload} /> : null}
      {shifts.loading && !shifts.data ? <SkeletonCards /> : null}
      {shifts.data ? <H>Lịch ca ({list.length})</H> : null}
      {shifts.data && list.length === 0 ? <Empty icon="clock" text="Không có ca nào" /> : null}
      {list.map(s => (
        <Card key={s.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{s.full_name}</T>
              <T muted variant="caption">{fmtDateTime(s.opened_at ?? s.start_at)} → {fmtTime(s.closed_at ?? s.end_at)}</T>
            </View>
            <Badge text={s.status === 'open' ? 'Đang mở' : s.status === 'closed' ? 'Đã đóng' : 'Đã xếp'} color={s.status === 'open' ? c.success : s.status === 'closed' ? c.muted : c.info} />
          </Row>
          {typeof s.cash_expected === 'number' ? <KV k="Tiền mặt hệ thống ghi nhận" v={money(s.cash_expected)} /> : null}
          {reconciled(s) ? (
            <>
              <KV k="Tiền mặt đếm được" v={money(s.cash_counted)} />
              <KV k="Đối soát" v={<T bold color={s.cash_counted === s.cash_expected ? c.success : c.danger}>{cashDiffText(s.cash_expected, s.cash_counted)}</T>} />
            </>
          ) : s.status === 'closed' ? <T muted variant="caption">Ca này không có số tiền đếm để đối soát</T> : null}
          {s.note ? <T muted variant="caption">{s.note}</T> : null}
          {s.status === 'scheduled' ? (
            <Button title="Xóa ca" variant="ghost" size="sm" onPress={() => confirm('Xóa ca?', `${s.full_name}, ${fmtDateTime(s.start_at)}`, () => run(async () => { await del(`/shifts/${s.id}`); await shifts.reload(); }, 'Đã xóa ca.'), true)} />
          ) : null}
        </Card>
      ))}

      <FormSheet visible={adding} title="Xếp ca mới" submit="Xếp ca" okMsg="Đã xếp ca." disabled={!staffId} onSubmit={schedule} onClose={() => setAdding(false)}>
        <T muted>Nhân viên</T>
        <Choice options={users.data?.users.filter(u => u.active).map(u => ({ key: u.id, label: u.full_name })) ?? []} value={staffId} onChange={setStaffId} />
        <T muted>Ngày</T>
        <Choice
          options={[0, 1, 2, 3, 4, 5, 6].map(i => {
            const iso = isoDateVn(i);
            return { key: String(i), label: `${dowLabel(new Date(`${iso}T00:00:00Z`).getUTCDay())} ${iso.slice(8)}/${iso.slice(5, 7)}` };
          })}
          value={day}
          onChange={setDay}
        />
        <Stepper label="Giờ bắt đầu" value={startH} min={0} max={23} format={h => `${h}:00`} onChange={setStartH} />
        <Stepper label="Số giờ" value={hours} min={1} max={12} onChange={setHours} />
      </FormSheet>
    </>
  );
}
