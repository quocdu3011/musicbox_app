import React, { useState } from 'react';
import { View } from 'react-native';
import type { RoomType } from '../../types';
import { del, patch, post } from '../../api';
import { Button, Card, ErrorBox, Field, H, Row, T, confirm, useAction, useGet } from '../../ui';
import { isValidHolidayDate, money } from '../../format';
import { useTheme } from '../../theme';
import { FormSheet, between, grow } from '../../forms';

export function PricesTab() {
  const { c } = useTheme();
  const { busy, run } = useAction();
  const types = useGet<{ room_types: RoomType[] }>('/rooms/types');
  const rules = useGet<{ price_rules: { id: string; name: string; start_hour: number; end_hour: number; multiplier: number; weekend_only: number }[] }>('/rooms/price-rules');
  const holidays = useGet<{ holidays: { id: string; date: string; name: string; multiplier: number }[] }>('/rooms/holidays');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [hDate, setHDate] = useState('');
  const [hName, setHName] = useState('');
  const [hMult, setHMult] = useState('1.3');
  const [adding, setAdding] = useState(false);
  const hMultNum = Number(hMult);
  const error = types.error || rules.error || holidays.error;
  return (
    <>
      {error ? <ErrorBox message={error} onRetry={() => { types.reload(); rules.reload(); holidays.reload(); }} /> : null}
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
          <Row style={between}>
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
      <T muted variant="caption">Khi trùng giờ cao điểm hoặc cuối tuần, hệ số lớn nhất được áp dụng.</T>
      <Button title="Thêm ngày lễ" icon="plus" variant="secondary" onPress={() => { setHDate(''); setHName(''); setAdding(true); }} />
      {holidays.data?.holidays.map(h => (
        <Card key={h.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{h.name}</T>
              <T muted>{h.date.length === 5 ? `${h.date} (hằng năm)` : h.date}</T>
            </View>
            <T bold color={c.primaryText}>×{h.multiplier}</T>
          </Row>
          <Button title="Xóa" variant="ghost" onPress={() => confirm('Xóa ngày lễ?', h.name, () => run(async () => { await del(`/rooms/holidays/${h.id}`); await holidays.reload(); }), true)} />
        </Card>
      ))}
      <FormSheet
        visible={adding} title="Thêm ngày lễ" submit="Lưu ngày lễ" okMsg="Đã thêm ngày lễ." onClose={() => setAdding(false)}
        disabled={!isValidHolidayDate(hDate) || !hName.trim() || !(hMultNum >= 0.5 && hMultNum <= 5)}
        onSubmit={async () => { await post('/rooms/holidays', { date: hDate.trim(), name: hName.trim(), multiplier: hMultNum }); await holidays.reload(); }}>
        <T muted>Nhập YYYY-MM-DD cho một ngày, hoặc MM-DD để lặp hằng năm. Tết âm lịch cần nhập ngày cụ thể mỗi năm.</T>
        <Field label="Ngày (vd. 09-02 hoặc 2027-02-06)" value={hDate} onChangeText={setHDate} keyboardType="numbers-and-punctuation" maxLength={10} />
        <Field label="Tên ngày lễ" value={hName} onChangeText={setHName} autoCapitalize="sentences" maxLength={60} />
        <Field label="Hệ số (0.5 – 5)" value={hMult} onChangeText={setHMult} keyboardType="decimal-pad" />
      </FormSheet>
    </>
  );
}
