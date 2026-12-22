package com.musicbox

import android.util.Log
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.IOException
import javax.net.ssl.SSLException
import okhttp3.Call
import okhttp3.CertificatePinner
import okhttp3.EventListener
import okhttp3.OkHttpClient

/**
 * SSL pinning cho mọi yêu cầu mạng của JS (fetch) — MASVS-NETWORK-2.
 * Cấu hình qua gradle.properties: musicboxPinHost và musicboxPins (các "sha256/<base64>" cách nhau bằng dấu phẩy).
 * Để trống thì không ghim (bản debug/dev). Bắt buộc ít nhất 2 pin (pin chính + pin dự phòng) để khi đổi
 * chứng chỉ không làm app ngừng kết nối.
 */
class PinnedOkHttpClientFactory(
    private val host: String,
    private val pinList: List<String>,
) : OkHttpClientFactory {

  init {
    require(pinList.size >= 2) { "Cần ít nhất 2 pin (chính + dự phòng), hiện có ${pinList.size}" }
    require(pinList.all { it.startsWith("sha256/") }) { "Pin phải có dạng sha256/<base64>" }
  }

  override fun createNewNetworkModuleClient(): OkHttpClient {
    // Không đặt tên tham số là `pins`: trùng thuộc tính của CertificatePinner.Builder.
    val builder = CertificatePinner.Builder()
    pinList.forEach { builder.add(host, it) }
    val pinner = builder.build()
    return OkHttpClientProvider.createClientBuilder().certificatePinner(pinner).eventListener(TlsFailureLog).build()
  }

  companion object {
    fun fromBuildConfig(): PinnedOkHttpClientFactory? {
      val pins = BuildConfig.PINS.split(',').map { it.trim() }.filter { it.isNotEmpty() }
      if (BuildConfig.PIN_HOST.isBlank() && pins.isEmpty()) return null
      return PinnedOkHttpClientFactory(BuildConfig.PIN_HOST, pins)
    }
  }
}

/** Ghi lý do TLS thất bại (sai khóa ghim, CA lạ, sai địa chỉ) ra logcat; giao diện chỉ báo chung là không kết nối được. */
private object TlsFailureLog : EventListener() {
  override fun callFailed(call: Call, ioe: IOException) {
    if (ioe is SSLException) {
      Log.w("MusicBoxTLS", "Từ chối ${call.request().url.host}: ${ioe.message}")
    }
  }
}
