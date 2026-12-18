import React, { useState } from 'react';
import { useAuth } from '../AuthContext';
import { patch, post } from '../api';
import type { LoyaltyView, User } from '../types';
import { Button, Card, Chip, Field, H, KV, Row, Screen, T, confirm, useAction, useGet } from '../ui';
import { ROLE_LABEL, fmtDateTime, money, pointsToVnd } from '../format';
import { Mode, useTheme } from '../theme';

export const MODE_LABEL: Record<Mode, string> = { system: 'Theo hệ thống', dark: 'Tối', light: 'Sáng' };

export function ProfileScreen() {
  const { user, logout, setUser } = useAuth();
  const { busy, run } = useAction();
  const { c, mode, setMode } = useTheme();
  const [name, setName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const loyalty = useGet<LoyaltyView>(user?.role === 'customer' ? '/loyalty/me?limit=10' : null);

  if (!user) {
    return null;
  }
  return (
    <Screen>
      <Card>
        <T variant="heading">{user.full_name}</T>
        <T muted>{user.email}</T>
        <KV k="Vai trò" v={ROLE_LABEL[user.role]} />
      </Card>

      {user.role === 'customer' && loyalty.data ? (
        <>
          <H>Điểm thân thiết</H>
          <Card>
            <T variant="title" color={c.primaryText} tabular>{loyalty.data.balance} điểm</T>
            <T muted variant="caption">
              ≈ {money(pointsToVnd(loyalty.data.balance, loyalty.data.rules.point_value_vnd))} · Tích 1 điểm cho mỗi {money(loyalty.data.rules.earn_per_vnd)} hóa đơn; dùng tối đa {Math.round(loyalty.data.rules.max_share * 100)}% hóa đơn khi thanh toán.
            </T>
            {loyalty.data.history.map(h => (
              <Row key={h.id} style={{ justifyContent: 'space-between' }}>
                <T muted variant="caption">{h.reason === 'earn' ? 'Tích điểm' : 'Dùng điểm'} · {fmtDateTime(h.created_at)}</T>
                <T bold color={h.delta > 0 ? c.success : c.danger}>{h.delta > 0 ? `+${h.delta}` : h.delta}</T>
              </Row>
            ))}
          </Card>
        </>
      ) : null}

      <H>Giao diện</H>
      <Card>
        <T muted variant="caption" style={{ marginBottom: 8 }}>
          "Theo hệ thống" tự đổi sáng/tối theo điện thoại. Giao diện tối dễ nhìn trong phòng tối và tiết kiệm pin trên màn OLED.
        </T>
        <Row style={{ flexWrap: 'wrap' }}>
          {(Object.keys(MODE_LABEL) as Mode[]).map(m => (
            <Chip key={m} label={MODE_LABEL[m]} active={mode === m} onPress={() => setMode(m)} />
          ))}
        </Row>
      </Card>

      <H>Thông tin cá nhân</H>
      <Card>
        <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Button
          title="Lưu thay đổi"
          loading={busy}
          disabled={name.trim().length < 2}
          onPress={() =>
            run(async () => {
              const r = await patch<{ user: User }>('/auth/me', { full_name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) });
              setUser(r.user);
            }, 'Đã cập nhật thông tin.')
          }
        />
      </Card>

      <H>Đổi mật khẩu</H>
      <Card>
        <Field label="Mật khẩu hiện tại" value={oldPw} onChangeText={setOldPw} secureTextEntry />
        <Field label="Mật khẩu mới (tối thiểu 8 ký tự)" value={newPw} onChangeText={setNewPw} secureTextEntry />
        <Field label="Xác nhận mật khẩu mới" value={confirmPw} onChangeText={setConfirmPw} secureTextEntry />
        {confirmPw.length > 0 && confirmPw !== newPw ? <T color={c.danger} variant="caption" style={{ marginBottom: 10 }}>Mật khẩu xác nhận không khớp.</T> : null}
        <Button
          title="Đổi mật khẩu"
          variant="secondary"
          loading={busy}
          disabled={!oldPw || newPw.length < 8 || confirmPw !== newPw}
          onPress={() =>
            run(async () => {
              await post('/auth/change-password', { old_password: oldPw, new_password: newPw });
              setOldPw('');
              setNewPw('');
              setConfirmPw('');
              await logout();
            }, 'Đã đổi mật khẩu. Vui lòng đăng nhập lại.')
          }
        />
      </Card>

      <Button title="Đăng xuất" icon="log-out" variant="danger" onPress={() => confirm('Đăng xuất?', 'Bạn sẽ cần đăng nhập lại.', () => logout())} />
    </Screen>
  );
}
