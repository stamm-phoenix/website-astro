package com.margelo.nitro.app.phoenixlogin

import android.annotation.SuppressLint
import android.app.Dialog
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.google.android.material.button.MaterialButton
import com.margelo.nitro.core.Promise

/** The only web content in the app. No external intents or bridge into the page. */
internal class LoginPage(
  private val activity: FragmentActivity,
  private val callbackUrl: String,
  private val result: Promise<String>,
) : WebViewClient(), DefaultLifecycleObserver {
  private val dialog = Dialog(activity, android.R.style.Theme_Material_Light_NoActionBar)
  private val browser = WebView(activity)
  private val progress = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal)
  private val loadTimeout = Runnable { finish(null) }
  private var finished = false

  private fun isMicrosoft(uri: Uri): Boolean =
    uri.scheme == "https" && uri.encodedAuthority == "login.microsoftonline.com"

  @SuppressLint("SetJavaScriptEnabled") // Required by the Entra sign-in page.
  fun open(url: String) {
    val start = Uri.parse(url)
    require(isMicrosoft(start) && start.getQueryParameters("redirect_uri") == listOf(callbackUrl))
    val body = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.WHITE)
    }
    val header = LinearLayout(activity).apply {
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(16), dp(4), dp(8), dp(4))
      addView(TextView(activity).apply {
        text = "login.microsoftonline.com"
        textSize = 15f
        setTextColor(Color.rgb(0, 48, 86))
      }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
      addView(MaterialButton(activity, null, android.R.attr.borderlessButtonStyle).apply {
        text = "Abbrechen"
        setTextColor(Color.rgb(0, 48, 86))
        setOnClickListener { finish("") }
      })
    }
    body.addView(header, MATCH_PARENT, WRAP_CONTENT)
    progress.isIndeterminate = true
    progress.contentDescription = "Anmeldeseite wird geladen"
    body.addView(progress, MATCH_PARENT, dp(4))
    body.addView(browser, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
    ViewCompat.setOnApplyWindowInsetsListener(body) { view, insets ->
      val edges = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
        WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
      insets
    }
    browser.settings.apply {
      allowFileAccess = false
      allowContentAccess = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      javaScriptEnabled = true
      domStorageEnabled = true
      cacheMode = WebSettings.LOAD_NO_CACHE
    }
    browser.webViewClient = this
    dialog.setContentView(body)
    dialog.window?.apply {
      setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
        @Suppress("DEPRECATION")
        setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      }
    }
    dialog.setOnCancelListener { finish("") }
    activity.lifecycle.addObserver(this)
    dialog.show()
    // Include cookie cleanup in the deadline, but never time out someone entering credentials.
    browser.postDelayed(loadTimeout, 30_000)
    val cookies = CookieManager.getInstance()
    cookies.setAcceptThirdPartyCookies(browser, false)
    cookies.removeAllCookies { if (!finished) browser.loadUrl(url) }
  }

  private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density).toInt()

  override fun onPageCommitVisible(view: WebView, url: String) {
    if (!isMicrosoft(Uri.parse(url))) return
    browser.removeCallbacks(loadTimeout)
    progress.visibility = View.GONE
  }

  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
    if (!request.isForMainFrame) return request.url.scheme != "https"
    val target = request.url.toString()
    if (target.startsWith("$callbackUrl?")) {
      finish(target)
      return true
    }
    if (isMicrosoft(request.url)) return false
    finish(null)
    return true
  }

  // Android skips shouldOverrideUrlLoading for form POSTs.
  override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    if (!request.isForMainFrame || isMicrosoft(request.url)) return null
    val target = request.url.toString()
    Handler(Looper.getMainLooper()).post { finish(target.takeIf { it.startsWith("$callbackUrl?") }) }
    return WebResourceResponse("text/plain", "utf-8", null)
  }

  override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
    if (request.isForMainFrame) finish(null)
  }

  override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, error: WebResourceResponse) {
    if (request.isForMainFrame) finish(null)
  }

  override fun onDestroy(owner: LifecycleOwner) = finish("")

  private fun finish(value: String?) {
    if (finished) return
    finished = true
    browser.removeCallbacks(loadTimeout)
    activity.lifecycle.removeObserver(this)
    dialog.dismiss()
    (browser.parent as? LinearLayout)?.removeView(browser)
    // Let the current WebView callback return before destroying its renderer.
    Handler(Looper.getMainLooper()).post {
      browser.stopLoading()
      browser.clearHistory()
      browser.destroy()
      WebStorage.getInstance().deleteAllData()
      CookieManager.getInstance().removeAllCookies(null)
    }
    if (value == null) result.reject(IllegalStateException("Microsoft-Anmeldung fehlgeschlagen."))
    else result.resolve(value)
  }
}
