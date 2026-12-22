import React, { useState } from 'react';
import { View } from 'react-native';
import type { User } from '../../types';
import { patch, post } from '../../api';
import { useAuth } from '../../AuthContext';
import { Badge, Button, Card, Empty, ErrorBox, Field, H, Row, SkeletonCards, T, confirm, useAction, useGet, usePasswordPrompt } from '../../ui';
import { ROLE_LABEL } from '../../format';
import { useTheme } from '../../theme';
import { Choice, Filter, FormSheet, between, grow } from '../../forms';

type Row_ = User & { active: boolean };
const FILTERS = [{ key: 'team', label: 'Nhân sự' }, { key: 'staff', label: 'Nhân viên' }, { key: 'manager', label: 'Quản lý' }, { key: 'customer', label: 'Khách hàng' }, { key: 'locked', label: 'Đã khóa' }];
const ROLES = [{ key: 'staff', label: 'Nhân viên' }, { key: 'manager', label: 'Quản lý' }];

export function UsersTab() {
  const { c } = useTheme();
  const { user: me } = useAuth();
  const { run } = useAction();
  const { ask, node } = usePasswordPrompt();
  const { data, loading, error, reload } = useGet<{ users: Row_[] }>('/users');
  const [filter, setFilter] = useState('team');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [role, setRole] = useState('staff');
  const [myPw, setMyPw] = useState('');

  // Thao tác nhạy cảm: hỏi lại mật khẩu của chính quản lý rồi mới gọi server.
  const sensitivePatch = async (id: string, body: object, title: string) => {
    const confirmPw = await ask(title);
    if (confirmPw) {
      await run(async () => {
        await patch(`/users/${id}`, { ...body, confirm_password: confirmPw });
        await reload();
      }, 'Đã cập nhật tài khoản.');
    }
  };
  const list = data?.users.filter(u => (filter === 'team' ? u.role !== 'customer' : filter === 'locked' ? !u.active : u.role === filter)) ?? [];

  return (
    <>
      {node}
      <Button title="Thêm nhân sự" icon="plus" onPress={() => { setName(''); setEmail(''); setPw(''); setMyPw(''); setAdding(true); }} />
      <Filter options={FILTERS} value={filter} onChange={setFilter} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && !data ? <SkeletonCards /> : null}
      {data ? <H>Tài khoản ({list.length})</H> : null}
      {data && list.length === 0 ? <Empty icon="users" text="Không có tài khoản nào" /> : null}
      {list.map(u => (
        <Card key={u.id}>
          <Row style={between}>
            <View style={grow}>
              <T bold>{u.full_name}</T>
              <T muted variant="caption">{u.email}</T>
            </View>
            <Badge text={ROLE_LABEL[u.role]} color={u.role === 'manager' ? c.accent : u.role === 'staff' ? c.info : c.muted} />
          </Row>
          {!u.active ? <T color={c.danger} variant="caption">Đã khóa</T> : null}
          {u.id !== me?.id ? (
            <Row>
              <Button
                style={grow}
                size="sm"
                variant="ghost"
                title={u.active ? 'Khóa tài khoản' : 'Mở khóa'}
                onPress={() => confirm(u.active ? 'Khóa tài khoản?' : 'Mở khóa?', u.full_name, () => sensitivePatch(u.id, { active: !u.active }, u.active ? 'Xác nhận khóa tài khoản' : 'Xác nhận mở khóa'))}
              />
              {u.role !== 'customer' ? (
                <Button
                  style={grow}
                  size="sm"
                  variant="ghost"
                  title={u.role === 'manager' ? 'Hạ xuống nhân viên' : 'Lên quản lý'}
                  onPress={() => confirm('Đổi vai trò?', u.full_name, () => sensitivePatch(u.id, { role: u.role === 'manager' ? 'staff' : 'manager' }, 'Xác nhận đổi vai trò'), true)}
                />
              ) : null}
            </Row>
          ) : (
            <T muted variant="caption">(Tài khoản của bạn)</T>
          )}
        </Card>
      ))}

      <FormSheet
        visible={adding} title="Thêm nhân sự" submit="Tạo tài khoản" okMsg="Đã tạo tài khoản." disabled={name.trim().length < 2 || !email.trim() || pw.length < 8 || !myPw} onClose={() => setAdding(false)}
        onSubmit={async () => { await post('/users', { full_name: name.trim(), email: email.trim(), password: pw, role, confirm_password: myPw }); await reload(); }}>
        <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
        <Field label="Mật khẩu ban đầu (≥ 8 ký tự)" value={pw} onChangeText={setPw} secureTextEntry />
        <Choice options={ROLES} value={role} onChange={setRole} />
        <Field label="Mật khẩu của bạn để xác nhận" value={myPw} onChangeText={setMyPw} secureTextEntry />
      </FormSheet>
    </>
  );
}
