import * as Keychain from 'react-native-keychain';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from './types';

// Phiên đăng nhập (access + refresh token) nằm trong Android Keystore qua react-native-keychain,
// không còn ở AsyncStorage dạng văn bản thuần (MASVS-STORAGE).
const SERVICE = 'musicbox.session';
const LEGACY_KEY = 'musicbox.session';

const opts = { service: SERVICE } as const;

export async function saveSession(s: Session): Promise<void> {
  const ok = await Keychain.setGenericPassword('session', JSON.stringify(s), {
    ...opts,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  if (!ok) {
    throw new Error('Không lưu được phiên đăng nhập vào Keystore');
  }
  await AsyncStorage.removeItem(LEGACY_KEY); // dọn bản cũ nếu còn
}

function parse(v: string | null): Session | null {
  if (!v) {
    return null;
  }
  try {
    return JSON.parse(v) as Session;
  } catch {
    return null;
  }
}

export async function loadSession(): Promise<Session | null> {
  const creds = await Keychain.getGenericPassword(opts);
  if (creds) {
    return parse(creds.password);
  }
  // Di chuyển phiên lưu bằng AsyncStorage của bản cũ sang Keystore, rồi xóa bản văn bản thuần.
  const legacy = parse(await AsyncStorage.getItem(LEGACY_KEY));
  if (legacy) {
    await saveSession(legacy);
  }
  return legacy;
}

export async function clearSession(): Promise<void> {
  await Keychain.resetGenericPassword(opts);
  await AsyncStorage.removeItem(LEGACY_KEY);
}

// Tùy chọn giao diện (không nhạy cảm) nên lưu bằng AsyncStorage, tách khỏi phiên đăng nhập trong Keystore.
const THEME_KEY = 'musicbox.theme';
export type ThemeMode = 'system' | 'dark' | 'light';

export async function loadThemeMode(): Promise<ThemeMode> {
  const v = await AsyncStorage.getItem(THEME_KEY);
  return v === 'dark' || v === 'light' ? v : 'system';
}

export async function saveThemeMode(m: ThemeMode): Promise<void> {
  await AsyncStorage.setItem(THEME_KEY, m);
}
