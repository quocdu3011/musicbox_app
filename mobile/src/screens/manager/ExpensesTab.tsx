import React, { useState } from 'react';
import { View } from 'react-native';
import { del, post } from '../../api';
import { Donut } from '../../charts';
import { Button, Card, Empty, ErrorBox, Field, H, Row, SkeletonCards, T, confirm, useAction, useGet } from '../../ui';
import { EXPENSE_LABEL, PeriodKey, isValidDate, isoDateVn, money, periodRange } from '../../format';
import { SERIES, useTheme } from '../../theme';
import { Choice, Filter, FormSheet, PeriodPicker, between, grow, intOf, optionsOf } from '../../forms';

interface Expense { id: string; spent_on: string; category: string; amount: number; note: string | null }
const CATS = optionsOf(EXPENSE_LABEL);

export function ExpensesTab() {
  const { scheme } = useTheme();
  const { run } = useAction();
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const { from, to } = periodRange(period);
  const { data, loading, error, reload } = useGet<{ expenses: Expense[]; total: number }>(`/expenses?from=${from}&to=${to}`);
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(isoDateVn(0));
  const [cat, setCat] = useState('rent');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const amountNum = intOf(amount);
  const slices = CATS.map(({ key, label }, i) => ({ key, label, color: SERIES[scheme][i], value: (data?.expenses ?? []).filter(e => e.category === key).reduce((a, e) => a + e.amount, 0) })).filter(s => s.value > 0);
  const list = data?.expenses.filter(e => !filter || e.category === filter) ?? [];
  return (
    <>
      <Button title="Ghi khoản chi" icon="plus" onPress={() => { setDate(isoDateVn(0)); setAmount(''); setNote(''); setAdding(true); }} />
      <PeriodPicker value={period} onChange={setPeriod} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && !data ? <SkeletonCards /> : null}
      {data ? <H>Tổng chi: {money(data.total)}</H> : null}
      {slices.length ? <Card><Donut title="Chi phí theo nhóm" slices={slices} /></Card> : null}
      <Filter options={[{ key: '', label: 'Mọi nhóm' }, ...CATS]} value={filter} onChange={setFilter} />
      {data && list.length === 0 ? <Empty icon="wallet" text="Không có khoản chi nào" /> : null}
      {list.map(e => (
        <Card key={e.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{EXPENSE_LABEL[e.category] ?? e.category} · {money(e.amount)}</T>
              <T muted variant="caption">{e.spent_on.split('-').reverse().join('/')}{e.note ? ` · ${e.note}` : ''}</T>
            </View>
            <Button title="Hủy" variant="ghost" size="sm" onPress={() => confirm('Hủy khoản chi?', `${money(e.amount)} ngày ${e.spent_on}`, () => run(async () => { await del(`/expenses/${e.id}`); await reload(); }, 'Đã hủy khoản chi.'), true)} />
          </Row>
        </Card>
      ))}

      <FormSheet
        visible={adding} title="Ghi khoản chi" submit="Lưu khoản chi" okMsg="Đã ghi khoản chi." disabled={!isValidDate(date) || !amountNum} onClose={() => setAdding(false)}
        onSubmit={async () => { await post('/expenses', { spent_on: date.trim(), category: cat, amount: amountNum, note: note.trim() || undefined }); await reload(); }}>
        <Field label="Ngày chi (YYYY-MM-DD)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
        <Choice options={CATS} value={cat} onChange={setCat} />
        <Field label="Số tiền (VND)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
        <Field label="Ghi chú (tùy chọn)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={200} />
      </FormSheet>
    </>
  );
}
