import React, { useState } from 'react';
import { View } from 'react-native';
import type { MenuItem } from '../../types';
import { launchImageLibrary } from 'react-native-image-picker';
import { del, patch, post, put } from '../../api';
import { Badge, Button, Card, Empty, ErrorBox, Field, H, Row, SkeletonCards, T, Thumb, useAction, useGet } from '../../ui';
import { CATEGORY_LABEL, money, percent } from '../../format';
import { useTheme } from '../../theme';
import { Choice, Filter, FormSheet, between, grow, intOf, optionsOf } from '../../forms';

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
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // base64 mới chọn; null = bỏ ảnh; undefined = không đổi
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [restock, setRestock] = useState<MenuItem | null>(null);
  const [qty, setQty] = useState('');
  const set = (k: keyof typeof blank) => (v: string) => setF(x => ({ ...x, [k]: v }));

  const open = (m: MenuItem | 'new') => {
    setF(m === 'new' ? blank : { name: m.name, category: m.category, price: String(m.price), cost: String(m.cost), stock: m.stock === null ? '' : String(m.stock) });
    setPhoto(undefined);
    setPhotoError(null);
    setEditing(m);
  };
  const pick = async () => {
    setPhotoError(null);
    // Thu nhỏ ngay trên máy: ảnh chỉ hiện ở ô nhỏ, và server giới hạn 1 MB
    const r = await launchImageLibrary({ mediaType: 'photo', maxWidth: 640, maxHeight: 640, quality: 0.7, includeBase64: true });
    if (r.errorCode) {
      setPhotoError('Không mở được ảnh, hãy thử ảnh khác.');
    } else if (r.assets?.[0]?.base64) {
      setPhoto(r.assets[0].base64);
    }
  };
  const current = editing && editing !== 'new' ? editing.image ?? null : null;
  const preview = photo ? `data:image/jpeg;base64,${photo}` : photo === null ? null : current;
  const price = intOf(f.price);
  const cost = intOf(f.cost) ?? 0;
  const stock = intOf(f.stock);
  const valid = f.name.trim().length > 0 && price !== null && ![price, cost, stock].some(Number.isNaN);
  const save = async () => {
    const body = { name: f.name.trim(), category: f.category, price, cost };
    let id: string;
    if (editing === 'new') {
      id = (await post<{ id: string }>('/menu', { ...body, stock })).id;
      // Món đã tạo: nếu gửi ảnh lỗi thì lần bấm Lưu sau là sửa món này, không tạo thêm món trùng.
      setEditing({ ...body, id, stock, active: true, image: null } as MenuItem);
    } else {
      id = editing!.id;
      // Chỉ gửi tồn kho khi thật sự sửa, nếu không sẽ ghi đè số vừa bán trong lúc đang mở biểu mẫu.
      await patch(`/menu/${editing!.id}`, { ...body, ...(stock !== editing!.stock ? { stock } : {}) });
    }
    if (photo) {
      await put(`/menu/${id}/image`, { data: photo });
    } else if (photo === null && current) {
      await del(`/menu/${id}/image`);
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
            <Thumb path={m.image} icon="utensils" size={56} />
            <View style={grow}>
              <T bold>{m.name}</T>
              <T muted variant="caption">{CATEGORY_LABEL[m.category]} · {m.stock === null ? 'không theo dõi kho' : `còn ${m.stock}`}</T>
              <T muted variant="caption">
                Bán {money(m.price)} · vốn {money(m.cost)}{m.cost > 0 && m.price > 0 ? ` · lãi gộp ${percent((m.price - m.cost) / m.price)}` : m.cost === 0 ? ' · chưa nhập giá vốn' : ''}
              </T>
            </View>
            {!m.active ? <Badge text="Ngừng bán" color={c.muted} /> : isLow(m) ? <Badge text={m.stock === 0 ? 'Hết hàng' : 'Sắp hết'} color={c.warning} /> : null}
          </Row>
          <Row>
            <Button style={grow} size="sm" variant="ghost" title="Sửa" onPress={() => open(m)} />
            {m.stock !== null ? <Button style={grow} size="sm" variant="ghost" title="Nhập kho" onPress={() => { setQty(''); setRestock(m); }} /> : null}
            <Button style={grow} size="sm" variant="ghost" title={m.active ? 'Ngừng bán' : 'Bán lại'} onPress={() => run(async () => { await patch(`/menu/${m.id}`, { active: !m.active }); await reload(); })} />
          </Row>
        </Card>
      ))}

      <FormSheet visible={!!editing} title={editing === 'new' ? 'Thêm món' : 'Sửa món'} submit="Lưu món" okMsg="Đã lưu món." disabled={!valid} onSubmit={save} onClose={() => setEditing(null)}>
        <Row>
          <Thumb path={preview} icon="utensils" size={88} />
          <View style={grow}>
            <Button title={preview ? 'Đổi ảnh' : 'Chọn ảnh'} variant="secondary" size="sm" onPress={pick} />
            {preview ? <Button title="Bỏ ảnh" variant="ghost" size="sm" onPress={() => setPhoto(null)} /> : null}
          </View>
        </Row>
        {photoError ? <T color={c.danger} variant="caption">{photoError}</T> : null}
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
