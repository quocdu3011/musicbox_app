import React, { useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation';
import { useAuth } from '../AuthContext';
import { ApiError, errorMessage } from '../api';
import { Icon } from '../icons';
import { Button, Field, Screen, T, useAction } from '../ui';
import { radius, space, useTheme, withAlpha } from '../theme';

/** Dấu hiệu thương hiệu: micro trong khối tím, có quầng sáng nhẹ (gợi đèn sân khấu) — không cần ảnh. */
export function Brand() {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', marginTop: space.xl, marginBottom: space.xl }}>
      <View style={{ width: 96, height: 96, borderRadius: 32, backgroundColor: withAlpha(c.primary, 0.18), alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 68, height: 68, borderRadius: radius.xl, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="mic" size={34} color={c.onPrimary} />
        </View>
      </View>
      <T variant="display" style={{ marginTop: space.lg }}>MusicBox</T>
      <T muted>Đặt phòng karaoke nhanh gọn</T>
    </View>
  );
}

export function LoginScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Login'>) {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  // Lỗi đăng nhập hiện ngay dưới ô mật khẩu, không dùng hộp thoại
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Brand />
      <Field
        label="Email"
        value={email}
        onChangeText={v => { setEmail(v); setError(''); }}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        placeholder="ban@email.com"
      />
      <Field
        label="Mật khẩu"
        value={password}
        onChangeText={v => { setPassword(v); setError(''); }}
        secureTextEntry
        textContentType="password"
        autoComplete="current-password"
        placeholder="Nhập mật khẩu"
        error={error || undefined}
        returnKeyType="go"
        onSubmitEditing={() => email && password && !busy && submit()}
      />
      <Button title="Đăng nhập" loading={busy} disabled={!email || !password} onPress={submit} />
      <Button title="Chưa có tài khoản? Đăng ký" variant="ghost" onPress={() => navigation.navigate('Register')} />
    </Screen>
  );
}

export function RegisterScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Register'>) {
  const { register } = useAuth();
  const { busy, run } = useAction();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [emailError, setEmailError] = useState('');
  const mismatch = confirmPw.length > 0 && confirmPw !== password;
  const short = password.length > 0 && password.length < 8;

  const submit = async () => {
    setEmailError('');
    // Email đã dùng (409) hiện ngay tại ô email; lỗi khác báo bằng toast qua run().
    const ok = await run(async () => {
      try {
        await register(name, email, phone, password);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          setEmailError(e.message);
          return;
        }
        throw e;
      }
    });
    return ok;
  };
  return (
    <Screen>
      <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" autoComplete="name" />
      <Field
        label="Email"
        value={email}
        onChangeText={v => { setEmail(v); setEmailError(''); }}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        error={emailError || undefined}
      />
      <Field label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" />
      <Field
        label="Mật khẩu"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        textContentType="newPassword"
        helper="Tối thiểu 8 ký tự"
        error={short ? 'Mật khẩu cần tối thiểu 8 ký tự' : undefined}
      />
      <Field
        label="Nhập lại mật khẩu"
        value={confirmPw}
        onChangeText={setConfirmPw}
        secureTextEntry
        textContentType="newPassword"
        error={mismatch ? 'Mật khẩu nhập lại không khớp' : undefined}
      />
      <Button
        title="Tạo tài khoản"
        loading={busy}
        disabled={!name || !email || password.length < 8 || mismatch || !confirmPw}
        onPress={submit}
      />
      <Button title="Đã có tài khoản? Đăng nhập" variant="ghost" onPress={() => navigation.goBack()} />
    </Screen>
  );
}
