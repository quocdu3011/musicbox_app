// Dev: 10.0.2.2 là địa chỉ máy host nhìn từ emulator Android (HTTP, chỉ bản debug được phép cleartext).
// Thiết bị thật khi dev: đổi thành IP LAN của máy chạy server (vd http://192.168.1.10:3000).
// Release: bắt buộc HTTPS. Thay host bên dưới bằng tên miền thật của server trước khi build release.
const DEV_URL = 'http://10.0.2.2:3000';
const PROD_URL = 'https://api.musicbox.invalid'; // .invalid: không phân giải được, build release sẽ lỗi rõ ràng nếu quên đổi

/** Bản release không được phép dùng HTTP (MASVS-NETWORK-1). */
export function assertSecureUrl(url: string, dev: boolean): string {
  if (!dev && !url.startsWith('https://')) {
    throw new Error(`API_URL phải là HTTPS ở bản release: ${url}`);
  }
  return url;
}

export const API_URL = assertSecureUrl(__DEV__ ? DEV_URL : PROD_URL, __DEV__);
