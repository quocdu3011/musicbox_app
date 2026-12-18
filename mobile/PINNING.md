# SSL pinning (Android)

App ghim khóa công khai (SPKI) của chứng chỉ server để chống kết nối tới server giả mạo dù thiết bị đã cài CA lạ.
Cài đặt: `android/app/src/main/java/com/musicbox/PinnedOkHttpClientFactory.kt`. Để trống = không ghim (dev).

1. Lấy pin của chứng chỉ hiện tại và của một khóa dự phòng (khóa sẽ dùng khi đổi chứng chỉ):

   ```bash
   openssl s_client -connect api.tenmiencuaban.vn:443 -servername api.tenmiencuaban.vn </dev/null 2>/dev/null \
     | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der \
     | openssl dgst -sha256 -binary | base64
   ```
   (với khóa dự phòng chưa có chứng chỉ: dùng `openssl pkey -in backup.key -pubout -outform der | openssl dgst -sha256 -binary | base64`)

2. Thêm vào `~/.gradle/gradle.properties` (không commit nếu không muốn lộ cấu hình):

   ```
   musicboxPinHost=api.tenmiencuaban.vn
   musicboxPins=sha256/<pin chính>=,sha256/<pin dự phòng>=
   ```

3. Cần ít nhất 2 pin, nếu không app sẽ không khởi động (tránh tự khóa mình khi đổi chứng chỉ).
4. Đổi `PROD_URL` trong `src/config.ts` sang `https://api.tenmiencuaban.vn` rồi build release.
