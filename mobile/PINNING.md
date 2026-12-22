# Ký bản phát hành, HTTPS và SSL pinning (Android)

App ghim khóa công khai (SPKI) của chứng chỉ server, nên server giả bị từ chối kể cả khi chứng chỉ của nó do một CA mà máy tin cậy ký.
Nơi thực thi: `android/app/src/main/java/com/musicbox/PinnedOkHttpClientFactory.kt` (mọi yêu cầu mạng của app).

| Bản build | Kết nối | CA được tin | Ghim khóa | Khóa ký | Rối mã Java/Kotlin (R8) |
|---|---|---|---|---|---|
| `debug` | HTTP tới máy tính | hệ thống | không | debug | không |
| `demo` | chỉ HTTPS | chỉ CA demo tự tạo | bắt buộc | riêng | có |
| `release` | chỉ HTTPS | hệ thống | bắt buộc | riêng | có |

## 1. Khóa ký (làm một lần trên mỗi máy, không commit)

Trong `mobile/android/`:

```bash
keytool -genkeypair -keystore release.keystore -storetype PKCS12 -alias musicbox -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=MusicBox"
```

rồi tạo `keystore.properties`:

```
storeFile=release.keystore
storePassword=...
keyAlias=musicbox
keyPassword=...
```

Giữ bản sao của hai tệp này ở nơi an toàn: mất khóa thì không cập nhật được app đã cài.

## 2. Demo trên emulator

```powershell
cd server
npm run demo:certs          # tạo CA, chứng chỉ thật và chứng chỉ giả; ghi cấu hình ghim khóa cho app
cd ../mobile/android
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat app:installDemo -PreactNativeArchitectures=x86_64
```

- **Ca hợp lệ:** `npm run demo:https` (trong `server/`), mở app và đăng nhập được.
- **Ca vi phạm 1, server giả:** dừng server trên, chạy `npm run demo:https:fake`. Chứng chỉ giả do cùng CA ký và đúng địa chỉ, chỉ khác khóa.
  App báo "Không kết nối được máy chủ". Lý do thật xem bằng `adb logcat -s MusicBoxTLS`.
- **Ca vi phạm 2, HTTP thường:** bản demo và release không gửi được HTTP (`usesCleartextTraffic=false`, và `src/config.ts` từ chối địa chỉ `http://`).

Demo bằng điện thoại thật: `npm run demo:certs -- <IP máy tính> --force`, sửa `PROD_URL` trong `src/config.ts` thành `https://<IP máy tính>:3443`, rồi build với `-PreactNativeArchitectures=arm64-v8a`.
Bản demo và bản debug khác khóa ký nên phải gỡ bản này mới cài được bản kia.

## 3. Phát hành thật

1. Lấy pin của chứng chỉ server và của một khóa dự phòng (dùng khi đổi chứng chỉ):

   ```bash
   openssl s_client -connect api.tenmiencuaban.vn:443 -servername api.tenmiencuaban.vn </dev/null 2>/dev/null \
     | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64
   openssl pkey -in backup.key -pubout -outform der | openssl dgst -sha256 -binary | base64
   ```

2. Thêm vào `~/.gradle/gradle.properties`:

   ```
   musicboxPinHost=api.tenmiencuaban.vn
   musicboxPins=sha256/<pin chính>=,sha256/<pin dự phòng>=
   ```

   Cần ít nhất 2 pin, nếu không app không khởi động (tránh tự khóa mình khi đổi chứng chỉ). Thiếu cấu hình này thì lệnh build release dừng ngay.
3. Đổi `PROD_URL` trong `src/config.ts` sang tên miền thật rồi chạy `gradlew app:assembleRelease`.
