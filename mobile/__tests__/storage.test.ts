import * as Keychain from 'react-native-keychain';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearSession, loadSession, saveSession } from '../src/storage';
import type { Session } from '../src/types';

const mockVault = new Map<string, string>();
const mockLegacy = new Map<string, string>();

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async (_u: string, p: string, o: { service: string }) => {
    mockVault.set(o.service, p);
    return true;
  }),
  getGenericPassword: jest.fn(async (o: { service: string }) => (mockVault.has(o.service) ? { username: 'session', password: mockVault.get(o.service) } : false)),
  resetGenericPassword: jest.fn(async (o: { service: string }) => mockVault.delete(o.service)),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    setItem: jest.fn(async (k: string, v: string) => {
      mockLegacy.set(k, v);
    }),
    getItem: jest.fn(async (k: string) => mockLegacy.get(k) ?? null),
    removeItem: jest.fn(async (k: string) => {
      mockLegacy.delete(k);
    }),
  },
}));

const sess = { user: { id: 'u1' }, access_token: 'a', refresh_token: 'r' } as unknown as Session;

beforeEach(() => {
  mockVault.clear();
  mockLegacy.clear();
  jest.clearAllMocks();
});

test('lưu vào Keystore, không ghi token vào AsyncStorage', async () => {
  await saveSession(sess);
  expect(JSON.parse(mockVault.get('musicbox.session')!)).toEqual(sess);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
    'session', expect.any(String),
    expect.objectContaining({ accessible: 'AccessibleWhenUnlockedThisDeviceOnly' }),
  );
});

test('đọc lại đúng phiên; chưa có phiên thì null', async () => {
  expect(await loadSession()).toBeNull();
  await saveSession(sess);
  expect(await loadSession()).toEqual(sess);
});

test('di chuyển phiên cũ trong AsyncStorage sang Keystore và xóa bản văn bản thuần', async () => {
  mockLegacy.set('musicbox.session', JSON.stringify(sess));
  expect(await loadSession()).toEqual(sess);
  expect(JSON.parse(mockVault.get('musicbox.session')!)).toEqual(sess);
  expect(mockLegacy.has('musicbox.session')).toBe(false);
});

test('dữ liệu hỏng thì coi như chưa đăng nhập', async () => {
  mockVault.set('musicbox.session', '{hỏng');
  expect(await loadSession()).toBeNull();
  mockLegacy.set('musicbox.session', 'không phải json');
  mockVault.clear();
  expect(await loadSession()).toBeNull();
});

test('Keystore từ chối ghi thì ném lỗi, không xóa bản cũ', async () => {
  (Keychain.setGenericPassword as jest.Mock).mockResolvedValueOnce(false);
  mockLegacy.set('musicbox.session', JSON.stringify(sess));
  await expect(saveSession(sess)).rejects.toThrow(/Keystore/);
  expect(mockLegacy.has('musicbox.session')).toBe(true);
});

test('đăng xuất xóa ở cả Keystore lẫn AsyncStorage', async () => {
  await saveSession(sess);
  mockLegacy.set('musicbox.session', 'x');
  await clearSession();
  expect(mockVault.size).toBe(0);
  expect(mockLegacy.size).toBe(0);
});
