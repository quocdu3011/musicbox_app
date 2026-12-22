import React, { useState } from 'react';
import { View } from 'react-native';
import type { MenuItem } from '../../types';
import { patch, post } from '../../api';
import { Badge, Button, Card, Empty, ErrorBox, Field, H, Row, SkeletonCards, T, useAction, useGet } from '../../ui';
import { CATEGORY_LABEL, money, percent } from '../../format';
import { useTheme } from '../../theme';
import { Choice, Filter, FormSheet, between, grow, intOf, optionsOf } from './shared';

const LOW = 10; // khớp LOW_STOCK của server (reports.js)
const isLow = (m: MenuItem) => m.active && m.stock !== null && m.stock <= LOW;
const FILTERS = [{ key: 'all', label: 'Tất cả' }, ...optionsOf(CATEGORY_LABEL), { key: 'low', label: 'Sắp hết' }];
const blank = { name: '', category: 'drink', price: '', cost: '', stock: '' };

export function MenuTab() {
  const { c } = useTheme();
  const { run } = useAction();
  const { data, loading, error, reload } = useGet<{ items: MenuItem[] }>('/menu');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<MenuItem | 'new' | null>(null);
  const [f, setF] = useState(blank);
  const [restock, setRestock] = useState<MenuItem | null>(null);
  const [qty, setQty] = useState('');
  const set = (k: keyof typeof blank) => (v: string) => setF(x => ({ ...x, [k]: v }));

  const open = (m: MenuItem | 'new') => {
    setF(m === 'new' ? blank : { name: m.name, category: m.category, price: String(m.price), cost: String(m.cost), stock: m.stock === null ? '' : String(m.stock) });
    setEditing(m);
  };
  const price = intOf(f.price);
  const cost = intOf(f.cost) ?? 0;
  const stock = intOf(f.stock);
  const valid = f.name.trim().length > 0 && price !== null && ![price, cost, stock].some(Number.isNaN);
  const save = async () => {
    const body = { name: f.name.trim(), category: f.category, price, cost };
    if (editing === 'new') {
      await post('/menu', { ...body, stock });
    } else {
      // Chỉ gửi tồn kho khi thật sự sửa, nếu không sẽ ghi đè số vừa bán trong lúc đang mở biểu mẫu.
      await patch(`/menu/${editing!.id}`, { ...body, ...(stock !== editing!.stock ? { stock } : {}) });
    }
    await reload();
  };
  const items = data?.items.filter(m => filter === 'all' || (filter === 'low' ? isLow(m) : m.category === filter)) ?? [];
  const qtyNum = intOf(qty);

  return (
    <>
      <Button title="Thêm món" icon="plus" onPress={() => open('new')} />
      <Filter options={FILTERS} value={filter} onChange={setFilter} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && !data ? <SkeletonCards /> : null}
      {data ? <H>Thực đơn ({items.length})</H> : null}
      {data && items.length === 0 ? <Empty icon="utensils" text={filter === 'low' ? 'Không có món nào sắp hết' : 'Chưa có món nào'} /> : null}
      {items.map(m => (
        <Card key={m.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{m.name}</T>
              <T muted variant="caption">{CATEGORY_LABEL[m.category]} · {m.stock === null ? 'không theo dõi kho' : `còn ${m.stock}`}</T>
            </View>
            {!m.active ? <Badge text="Ngừng bán" color={c.muted} /> : isLow(m) ? <Badge text={m.stock === 0 ? 'Hết hàng' : 'Sắp hết'} color={c.warning} /> : null}
          </Row>
          <T muted variant="caption">
            Bán {money(m.price)} · vốn {money(m.cost)}{m.cost > 0 && m.price > 0 ? ` · lãi gộp ${percent((m.price - m.cost) / m.price)}` : m.cost === 0 ? ' · chưa nhập giá vốn' : ''}
          </T>
          <Row>
            <Button style={grow} size="sm" variant="ghost" title="Sửa" onPress={() => open(m)} />
            {m.stock !== null ? <Button style={grow} size="sm" variant="ghost" title="Nhập kho" onPress={() => { setQty(''); setRestock(m); }} /> : null}
            <Button style={grow} size="sm" variant="ghost" title={m.active ? 'Ngừng bán' : 'Bán lại'} onPress={() => run(async () => { await patch(`/menu/${m.id}`, { active: !m.active }); await reload(); })} />
          </Row>
        </Card>
      ))}

      <FormSheet visible={!!editing} title={editing === 'new' ? 'Thêm món' : 'Sửa món'} submit="Lưu món" okMsg="Đã lưu món." disabled={!valid} onSubmit={save} onClose={() => setEditing(null)}>
        <Field label="Tên món" value={f.name} onChangeText={set('name')} autoCapitalize="sentences" maxLength={80} />
        <Choice options={optionsOf(CATEGORY_LABEL)} value={f.category} onChange={set('category')} />
        <Field label="Giá bán (VND)" value={f.price} onChangeText={set('price')} keyboardType="number-pad" />
        <Field label="Giá vốn (VND, để trống = 0)" value={f.cost} onChangeText={set('cost')} keyboardType="number-pad" helper="Cần có để tính lãi gộp và lãi lỗ" />
        <Field label="Tồn kho (để trống nếu không theo dõi)" value={f.stock} onChangeText={set('stock')} keyboardType="number-pad" />
      </FormSheet>
      <FormSheet
        visible={!!restock} title={`Nhập kho: ${restock?.name ?? ''}`} submit="Cộng vào kho" okMsg="Đã nhập kho." disabled={!qtyNum}
        onSubmit={async () => { await post(`/menu/${restock!.id}/restock`, { qty: qtyNum }); await reload(); }} onClose={() => setRestock(null)}>
        <Field label="Số lượng nhập thêm" value={qty} onChangeText={setQty} keyboardType="number-pad" helper={restock ? `Đang còn ${restock.stock}` : undefined} />
      </FormSheet>
    </>
  );
}
