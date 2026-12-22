// Dev: 10.0.2.2 là địa chỉ máy host nhìn từ emulator Android (HTTP, chỉ bản debug được phép cleartext).
// Thiết bị thật khi dev: đổi thành IP LAN của máy chạy server (vd http://192.168.1.10:3000).
// Bản demo/release: bắt buộc HTTPS. Đang trỏ tới server demo trên máy tính (npm run demo:https), nhìn từ emulator.
// Demo bằng điện thoại thật: đổi thành IP LAN. Phát hành thật: đổi thành tên miền thật.
const DEV_URL = 'http://10.0.2.2:3000';
const PROD_URL = 'https://10.0.2.2:3443';

/** Bản release không được phép dùng HTTP (MASVS-NETWORK-1). */
export function assertSecureUrl(url: string, dev: boolean): string {
  if (!dev && !url.startsWith('https://')) {
    throw new Error(`API_URL phải là HTTPS ở bản release: ${url}`);
  }
  return url;
}

export const API_URL = assertSecureUrl(__DEV__ ? DEV_URL : PROD_URL, __DEV__);
