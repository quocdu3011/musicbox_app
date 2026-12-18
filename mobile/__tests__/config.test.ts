import { API_URL, assertSecureUrl } from '../src/config';

test('release từ chối HTTP, chấp nhận HTTPS', () => {
  expect(() => assertSecureUrl('http://10.0.2.2:3000', false)).toThrow(/HTTPS/);
  expect(() => assertSecureUrl('http://api.musicbox.vn', false)).toThrow(/HTTPS/);
  expect(assertSecureUrl('https://api.musicbox.vn', false)).toBe('https://api.musicbox.vn');
});

test('dev cho phép HTTP tới emulator', () => {
  expect(assertSecureUrl('http://10.0.2.2:3000', true)).toBe('http://10.0.2.2:3000');
  expect(API_URL).toBe('http://10.0.2.2:3000'); // Jest chạy với __DEV__ = true
});
