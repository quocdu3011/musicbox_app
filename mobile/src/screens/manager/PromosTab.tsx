import React, { useState } from 'react';
import { View } from 'react-native';
import type { Promo } from '../../types';
import { patch, post } from '../../api';
import { Button, Card, Empty, ErrorBox, Field, H, ProgressBar, Row, SkeletonCards, T, useAction, useGet } from '../../ui';
import { fmtDateTime, money } from '../../format';
import { Choice, FormSheet, between, grow, intOf } from '../../forms';

const KINDS = [{ key: 'percent', label: 'Giảm theo %' }, { key: 'fixed', label: 'Giảm số tiền' }];

export function PromosTab() {
  const { run } = useAction();
  const { data, loading, error, reload } = useGet<{ promos: Promo[] }>('/promos');
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [kind, setKind] = useState('percent');
  const [value, setValue] = useState('');
  const [minTotal, setMinTotal] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const valueNum = intOf(value);
  const minNum = intOf(minTotal) ?? 0;
  const maxNum = intOf(maxUses);
  const valid = /^[A-Za-z0-9_-]{3,20}$/.test(code.trim()) && !!valueNum && (kind === 'fixed' || valueNum <= 100) && !Number.isNaN(minNum) && (maxNum === null || maxNum >= 1);
  return (
    <>
      <Button title="Tạo mã khuyến mãi" icon="plus" onPress={() => { setCode(''); setValue(''); setMinTotal(''); setMaxUses(''); setAdding(true); }} />
      <H>Danh sách mã</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && !data ? <SkeletonCards /> : null}
      {data?.promos.length === 0 ? <Empty icon="badge-percent" text="Chưa có mã nào" /> : null}
      {data?.promos.map(p => (
        <Card key={p.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{p.code} · {p.kind === 'percent' ? `${p.value}%` : money(p.value)}</T>
              <T muted variant="caption">
                Đã dùng {p.used_count}{p.max_uses !== null ? `/${p.max_uses}` : ''}{p.min_total ? ` · từ ${money(p.min_total)}` : ''}{p.valid_to ? ` · đến ${fmtDateTime(p.valid_to)}` : ''}
              </T>
            </View>
            <Button
              variant={p.active ? 'secondary' : 'primary'}
              title={p.active ? 'Tắt' : 'Bật'}
              onPress={() => run(async () => { await patch(`/promos/${p.id}`, { active: !p.active }); await reload(); })}
            />
          </Row>
          {p.max_uses !== null ? <ProgressBar value={p.used_count / p.max_uses} label={`Lượt đã dùng của mã ${p.code}`} /> : null}
        </Card>
      ))}

      <FormSheet
        visible={adding} title="Tạo mã khuyến mãi" submit="Tạo mã" okMsg="Đã tạo mã." disabled={!valid} onClose={() => setAdding(false)}
        onSubmit={async () => { await post('/promos', { code: code.trim(), kind, value: valueNum, min_total: minNum, max_uses: maxNum }); await reload(); }}>
        <Field label="Mã (3-20 ký tự chữ/số/-/_)" value={code} onChangeText={t => setCode(t.toUpperCase())} autoCapitalize="characters" maxLength={20} />
        <Choice options={KINDS} value={kind} onChange={setKind} />
        <Field label={kind === 'percent' ? 'Phần trăm giảm (1-100)' : 'Số tiền giảm (VND)'} value={value} onChangeText={setValue} keyboardType="number-pad" />
        <Field label="Hóa đơn tối thiểu (VND, để trống = 0)" value={minTotal} onChangeText={setMinTotal} keyboardType="number-pad" />
        <Field label="Số lượt dùng tối đa (để trống = không giới hạn)" value={maxUses} onChangeText={setMaxUses} keyboardType="number-pad" />
      </FormSheet>
    </>
  );
}
