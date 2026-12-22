import React, { useState } from 'react';
import { View } from 'react-native';
import type { Payment } from '../../types';
import { post } from '../../api';
import { Button, Card, Empty, ErrorBox, Field, H, KV, LoadMore, Row, SkeletonCards, T, useGet, usePaged } from '../../ui';
import { KIND_LABEL, METHOD_LABEL, PeriodKey, fmtDateTime, money, periodRange } from '../../format';
import { useTheme } from '../../theme';
import { Filter, FormSheet, PeriodPicker, between, grow, optionsOf } from '../../forms';

const KINDS = [{ key: '', label: 'Mọi loại' }, ...optionsOf(KIND_LABEL)];
const METHODS = [{ key: '', label: 'Mọi phương thức' }, ...optionsOf({ ...METHOD_LABEL, sandbox: 'Online' })];

export function PaymentsTab() {
  const { c } = useTheme();
  const [period, setPeriod] = useState<PeriodKey>('7d');
  const [kind, setKind] = useState('');
  const [method, setMethod] = useState('');
  const [refund, setRefund] = useState<Payment | null>(null);
  const [reason, setReason] = useState('');
  const [pw, setPw] = useState('');
  const { from, to } = periodRange(period);
  const path = `/payments?from=${from}&to=${to}${kind ? `&kind=${kind}` : ''}${method ? `&method=${method}` : ''}`;
  const list = usePaged<Payment>(path, 'payments');
  const sum = useGet<{ summary: { count: number; collected: number; refunded: number } }>(`${path}&limit=1`);
  const s = sum.data?.summary;
  const reload = async () => { await Promise.all([list.reload(), sum.reload()]); };
  const left = (p: Payment) => (p.kind === 'refund' ? 0 : p.amount - (p.refunded ?? 0));
  return (
    <>
      <PeriodPicker value={period} onChange={setPeriod} />
      <Filter options={KINDS} value={kind} onChange={setKind} />
      <Filter options={METHODS} value={method} onChange={setMethod} />
      {s ? (
        <Card>
          <KV k="Số giao dịch" v={String(s.count)} />
          <KV k="Đã thu" v={money(s.collected)} />
          <KV k="Đã hoàn" v={`− ${money(s.refunded)}`} />
          <KV k="Thực thu" v={money(s.collected - s.refunded)} bold />
        </Card>
      ) : null}
      <H>Danh sách giao dịch</H>
      {list.error ? <ErrorBox message={list.error} onRetry={reload} /> : null}
      {list.loading && list.items.length === 0 ? <SkeletonCards /> : null}
      {!list.loading && !list.error && list.items.length === 0 ? <Empty icon="credit-card" text="Không có giao dịch khớp bộ lọc" /> : null}
      {list.items.map(p => (
        <Card key={p.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{KIND_LABEL[p.kind]}{p.room_code ? ` · ${p.room_code}` : ''}</T>
              <T muted variant="caption">{p.customer_name ?? 'Khách'} · {METHOD_LABEL[p.method]}</T>
              <T muted variant="caption">{fmtDateTime(p.created_at)} · {p.ref}</T>
            </View>
            <T bold tabular color={p.kind === 'refund' ? c.danger : c.success}>{p.kind === 'refund' ? '−' : '+'}{money(p.amount)}</T>
          </Row>
          {left(p) > 0 ? (
            <Button title={`Hoàn ${money(left(p))}`} variant="ghost" size="sm" onPress={() => { setReason(''); setPw(''); setRefund(p); }} />
          ) : p.kind !== 'refund' ? <T muted variant="caption">Đã hoàn hết</T> : null}
        </Card>
      ))}
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onPress={list.more} />

      <FormSheet
        visible={!!refund}
        title={refund ? `Hoàn ${money(left(refund))}` : 'Hoàn tiền'}
        submit="Xác nhận hoàn tiền"
        okMsg="Đã hoàn tiền."
        danger
        disabled={reason.trim().length < 3 || !pw}
        onClose={() => setRefund(null)}
        onSubmit={async () => {
          await post(`/payments/${refund!.id}/refund`, { reason: reason.trim(), password: pw });
          await reload();
        }}>
        <T muted>{refund ? `${refund.customer_name ?? 'Khách'} · ${METHOD_LABEL[refund.method]} · ${refund.ref}` : ''}</T>
        <Field label="Lý do hoàn (ít nhất 3 ký tự)" value={reason} onChangeText={setReason} autoCapitalize="sentences" maxLength={200} />
        <Field label="Mật khẩu của bạn để xác nhận" value={pw} onChangeText={setPw} secureTextEntry />
      </FormSheet>
    </>
  );
}
