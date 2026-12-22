import React, { useState } from 'react';
import { View } from 'react-native';
import type { Room, RoomType } from '../../types';
import { patch, post } from '../../api';
import { Badge, BottomSheet, Button, Card, ErrorBox, Field, H, KV, ListRow, ProgressBar, Row, SkeletonCards, T, useAction, useGet } from '../../ui';
import { PeriodKey, ROOM_STATUS, money, percent, periodRange } from '../../format';
import type { RoomRow } from './DashboardScreen';
import { Choice, FormSheet, PeriodPicker, between, grow } from '../../forms';

const NEXT = [
  { status: 'available', icon: 'check', title: 'Sẵn sàng đón khách' },
  { status: 'cleaning', icon: 'spray-can', title: 'Đang dọn' },
  { status: 'maintenance', icon: 'wrench', title: 'Bảo trì (không nhận đơn mới)' },
] as const;

export function RoomsTab() {
  const { run } = useAction();
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const { from, to } = periodRange(period);
  const types = useGet<{ room_types: RoomType[] }>('/rooms/types');
  const rooms = useGet<{ rooms: Room[] }>('/rooms');
  const stats = useGet<{ rows: RoomRow[] }>(`/reports/by-room?from=${from}&to=${to}`);
  const cap = useGet<{ days: number; rooms: number; capacity_hours: number }>(`/reports/occupancy?from=${from}&to=${to}`);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [typeId, setTypeId] = useState('');
  const [picked, setPicked] = useState<Room | null>(null);
  const tid = typeId || types.data?.room_types[0]?.id || '';
  const error = rooms.error || types.error || stats.error || cap.error;
  const reload = () => { rooms.reload(); types.reload(); stats.reload(); cap.reload(); };
  // Giờ mở cửa của MỘT phòng trong kỳ
  const hoursPerRoom = cap.data?.rooms ? cap.data.capacity_hours / cap.data.rooms : 0;
  return (
    <>
      <Button title="Thêm phòng mới" icon="plus" onPress={() => { setCode(''); setAdding(true); }} />
      <PeriodPicker value={period} onChange={setPeriod} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {rooms.loading && !rooms.data ? <SkeletonCards /> : null}
      {rooms.data ? <H>Danh sách phòng ({rooms.data.rooms.length})</H> : null}
      {rooms.data?.rooms.map(r => {
        const s = stats.data?.rows.find(x => x.room_code === r.code);
        const rate = s && hoursPerRoom ? s.used_hours / hoursPerRoom : 0;
        return (
          <Card key={r.id} onPress={() => setPicked(r)} accessibilityLabel={`Phòng ${r.code}, ${ROOM_STATUS[r.status]}. Chạm để xem và đổi trạng thái`}>
            <Row style={between}>
              <View style={grow}>
                <T bold>{r.code} · {r.room_type}</T>
                <T muted variant="caption">{r.capacity} người · {money(r.price_per_hour)}/giờ</T>
              </View>
              <Badge text={ROOM_STATUS[r.status]} status={r.status} />
            </Row>
            {s ? (
              <>
                <KV k={`Doanh thu (${s.stays} lượt)`} v={money(s.billed)} bold />
                <KV k="Công suất" v={percent(rate)} />
                <ProgressBar value={rate} label={`Công suất phòng ${r.code}`} />
              </>
            ) : null}
          </Card>
        );
      })}

      <FormSheet
        visible={adding} title="Thêm phòng mới" submit="Thêm phòng" okMsg="Đã thêm phòng mới." disabled={!code.trim() || !tid} onClose={() => setAdding(false)}
        onSubmit={async () => { await post('/rooms', { code: code.trim().toUpperCase(), room_type_id: tid }); await Promise.all([rooms.reload(), stats.reload()]); }}>
        <Field label="Mã phòng (ví dụ: P09)" value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={20} />
        <T muted>Loại phòng</T>
        <Choice options={types.data?.room_types.map(t => ({ key: t.id, label: `${t.name} · ${t.capacity} người` })) ?? []} value={tid} onChange={setTypeId} />
      </FormSheet>
      <BottomSheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? `Phòng ${picked.code}` : undefined}>
        {picked?.status === 'occupied' ? <T muted>Phòng đang có khách, cần check-out trước khi đổi trạng thái.</T> : null}
        {picked && picked.status !== 'occupied' ? NEXT.filter(n => n.status !== picked.status).map(n => (
          <ListRow key={n.status} icon={n.icon} title={n.title} onPress={() => {
            setPicked(null);
            run(async () => { await patch(`/rooms/${picked.id}/status`, { status: n.status }); await rooms.reload(); }, `Đã chuyển phòng ${picked.code}: ${ROOM_STATUS[n.status]}.`);
          }} />
        )) : null}
      </BottomSheet>
    </>
  );
}
