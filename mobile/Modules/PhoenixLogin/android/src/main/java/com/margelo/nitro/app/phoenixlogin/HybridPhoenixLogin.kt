package com.margelo.nitro.app.phoenixlogin

import android.os.Handler
import android.os.Looper
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

class HybridPhoenixLogin : HybridPhoenixLoginSpec() {
  override fun signIn(url: String, callbackUrl: String): Promise<String> {
    val result = Promise<String>()
    Handler(Looper.getMainLooper()).post {
      try {
        LoginPage(AndroidHost.activity, callbackUrl, result).open(url)
      } catch (_: Exception) {
        result.reject(IllegalStateException("Microsoft-Anmeldung nicht verfügbar."))
      }
    }
    return result
  }

  companion object : HybridPhoenixLoginSpec.Companion {
    override fun constructor() = HybridPhoenixLogin()
  }
}
