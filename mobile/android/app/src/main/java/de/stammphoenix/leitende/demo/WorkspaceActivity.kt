package de.stammphoenix.leitende.demo

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.google.android.material.color.MaterialColors
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import org.json.JSONObject

class WorkspaceActivity : AppCompatActivity() {
  private class Tab(val web: WebView, val opener: WebView?) {
    var popupGesture = opener != null
    var committed = false
    var loading = false
    var startedUrl: String? = null
    var failed = false
    var crashed = false
    var retryUrl: String? = null
    var loginHost: String? = null
    var sawLogin = false
    var signedOut = false
  }

  private lateinit var startUrl: String
  private lateinit var toolbar: MaterialToolbar
  private lateinit var body: FrameLayout
  private lateinit var progress: LinearProgressIndicator
  private lateinit var failure: LinearLayout
  private lateinit var chooser: WorkspaceChooser
  private lateinit var downloads: WorkspaceDownloads
  private val tabs = mutableListOf<Tab>()
  private val skin by lazy {
    JSONObject.quote(assets.open("app.css").bufferedReader().use { it.readText() })
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val address = intent.data
    if (address == null || !WorkspaceUrls.isSite(address)) {
      finish()
      return
    }
    startUrl = address.toString()
    chooser = WorkspaceChooser(this) { isVisibleSite(it) }
    downloads = WorkspaceDownloads(this) { isVisibleSite(it) }
    enableEdgeToEdge()
    setupLayout()
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() = goBack()
    })
    val restoredUrl = savedInstanceState?.getString("workspace_page")
    openTab().web.loadUrl(restoredUrl ?: startUrl)
  }

  private fun setupLayout() {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(MaterialColors.getColor(this, com.google.android.material.R.attr.colorSurface))
    }
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val safe = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      insets
    }
    toolbar = MaterialToolbar(this).apply {
      title = getString(R.string.app_name)
      setNavigationIcon(R.drawable.workspace_back)
      setNavigationContentDescription("Zurück")
      setNavigationOnClickListener { goBack() }
      menu.add("Schließen").apply {
        setIcon(R.drawable.workspace_close)
        setShowAsAction(android.view.MenuItem.SHOW_AS_ACTION_ALWAYS)
        setOnMenuItemClickListener {
          confirmLeaving(tabs.asReversed().toList()) { finish() }
          true
        }
      }
    }
    progress = LinearProgressIndicator(this).apply {
      isIndeterminate = true
      contentDescription = "Seite wird geladen"
      visibility = View.INVISIBLE
    }
    body = FrameLayout(this)
    failure = LinearLayout(this).apply {
      gravity = Gravity.CENTER
      orientation = LinearLayout.VERTICAL
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      addView(TextView(context).apply { text = "Seite konnte nicht geladen werden." })
      addView(MaterialButton(context).apply {
        text = "Erneut versuchen"
        setOnClickListener { retry() }
      })
      visibility = View.GONE
    }
    body.addView(failure, FrameLayout.LayoutParams(-1, -1))
    root.addView(toolbar, LinearLayout.LayoutParams(-1, -2))
    root.addView(progress, LinearLayout.LayoutParams(-1, -2))
    root.addView(body, LinearLayout.LayoutParams(-1, 0, 1f))
    setContentView(root)
  }

  private fun openTab(opener: WebView? = null): Tab {
    val web = WebView(this)
    val tab = Tab(web, opener)
    web.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      setSupportMultipleWindows(true)
      javaScriptCanOpenWindowsAutomatically = false
      userAgentString += " PhoenixLeitende/1 Android"
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
    web.webViewClient = navigation(tab)
    web.webChromeClient = chrome(tab)
    web.setDownloadListener { url, agent, disposition, mime, _ ->
      val opener = tab.opener
      if (!tab.committed && opener != null && tab == tabs.lastOrNull()) {
        body.post {
          if (tab == tabs.lastOrNull()) {
            closeTab(tab)
            downloads.request(opener, url, agent, disposition, mime)
          }
        }
      } else downloads.request(web, url, agent, disposition, mime)
    }
    tabs += tab
    body.addView(web, 0, FrameLayout.LayoutParams(-1, -1))
    updateLayout()
    return tab
  }

  private fun navigation(tab: Tab) = object : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      if (!request.isForMainFrame) return false
      val gesture = request.hasGesture() || tab.popupGesture
      tab.popupGesture = false
      val uri = request.url
      if (WorkspaceUrls.isInWorkspace(uri)) return false
      if (uri.toString() == "about:blank" || uri.toString().startsWith("blob:${WorkspaceUrls.ORIGIN}/"))
        return false
      if (gesture && uri.scheme in setOf("https", "mailto", "tel", "geo")) {
        openExternal(uri)
      }
      if (tab == tabs.lastOrNull() && !tab.committed && tabs.size > 1) {
        view.post { if (tab == tabs.lastOrNull()) closeTab(tab) }
      } else if (!gesture) {
        tab.failed = true
        updateLayout()
      }
      return true
    }

    override fun onPageCommitVisible(view: WebView, url: String) {
      if (url != "about:blank") {
        tab.committed = true
        updateRoute(tab, url)
      }
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
      if (url != null) updateRoute(tab, url)
    }

    override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
      if (url == "about:blank") return
      downloads.disconnect(view)
      val uri = Uri.parse(url)
      if (!WorkspaceUrls.isInWorkspace(uri) && !url.startsWith("blob:${WorkspaceUrls.ORIGIN}/")) {
        view.stopLoading()
        markFailed(tab)
        return
      }
      tab.loading = true
      tab.failed = false
      tab.startedUrl = url
      if (WorkspaceUrls.isInWorkspace(uri) && !WorkspaceUrls.isSite(uri)) {
        tab.loginHost = uri.host
        tab.sawLogin = true
      }
      if (WorkspaceUrls.isSite(uri) && uri.path?.startsWith("/leitendenbereich") == true)
        tab.retryUrl = url
      updateLayout()
    }

    override fun onPageFinished(view: WebView, url: String) {
      if (url == "about:blank" || url != tab.startedUrl || tab.crashed) return
      tab.loading = false
      if (!tab.failed && WorkspaceUrls.isSite(Uri.parse(url))) {
        updateRoute(tab, url, finished = true)
        view.evaluateJavascript("""
          (() => {
            if (location.origin !== "${WorkspaceUrls.ORIGIN}" || !document.head) return;
            function apply() {
              if (!location.pathname.match(/^\/leitendenbereich(?:\/|$)/) ||
                  document.getElementById("phoenix-android-skin")) return;
              const style = document.createElement("style");
              style.id = "phoenix-android-skin";
              style.textContent = $skin;
              document.head.append(style);
            }
            apply();
            if (!window.phoenixAndroidSkin) {
              window.phoenixAndroidSkin = true;
              document.addEventListener("astro:after-swap", apply);
              document.addEventListener("astro:page-load", apply);
            }
          })();
        """.trimIndent(), null)
        if (!tab.signedOut) downloads.connect(view)
      }
      updateLayout()
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
      if (request.isForMainFrame) markFailed(tab)
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
      if (request.isForMainFrame && response.statusCode >= 500) markFailed(tab)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      tab.crashed = true
      chooser.cancel(view)
      downloads.disconnect(view)
      body.removeView(view)
      view.destroy()
      markFailed(tab)
      return true
    }
  }

  private fun chrome(tab: Tab) = object : WebChromeClient() {
    override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: android.os.Message): Boolean {
      if (!isUserGesture || tab != tabs.lastOrNull() || tabs.size >= 5) return false
      val transport = result.obj as? WebView.WebViewTransport ?: return false
      transport.webView = openTab(opener = view).web
      result.sendToTarget()
      return true
    }

    override fun onCloseWindow(window: WebView) {
      if (tabs.size > 1 && tab == tabs.lastOrNull()) closeTab(tab)
    }

    override fun onShowFileChooser(
      webView: WebView,
      filePathCallback: android.webkit.ValueCallback<Array<Uri>>,
      fileChooserParams: FileChooserParams
    ): Boolean = chooser.choose(webView, filePathCallback, fileChooserParams)

    override fun onPermissionRequest(request: android.webkit.PermissionRequest) {
      chooser.media(tab.web, request)
    }

    override fun onPermissionRequestCanceled(request: android.webkit.PermissionRequest) {
      chooser.cancelMedia(request)
    }

    override fun onGeolocationPermissionsShowPrompt(origin: String, callback: android.webkit.GeolocationPermissions.Callback) {
      chooser.location(tab.web, origin, callback)
    }

    override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
      askToDiscard(result::confirm, result::cancel)
      return true
    }

    override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean {
      MaterialAlertDialogBuilder(this@WorkspaceActivity)
        .setTitle(dialogTitle(url))
        .setMessage(message.take(4000))
        .setPositiveButton("OK") { _, _ -> result.confirm() }
        .setOnCancelListener { result.cancel() }
        .show()
      return true
    }

    override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
      MaterialAlertDialogBuilder(this@WorkspaceActivity)
        .setTitle(dialogTitle(url))
        .setMessage(message.take(4000))
        .setNegativeButton("Abbrechen") { _, _ -> result.cancel() }
        .setPositiveButton("OK") { _, _ -> result.confirm() }
        .setOnCancelListener { result.cancel() }
        .show()
      return true
    }
  }

  private fun dialogTitle(url: String): String {
    val uri = Uri.parse(url)
    return if (WorkspaceUrls.isSite(uri)) getString(R.string.app_name) else uri.host.orEmpty()
  }

  private fun isVisibleSite(web: WebView): Boolean =
    tabs.lastOrNull()?.let { it.web === web && !it.crashed && !it.failed } == true &&
      web.url?.let { WorkspaceUrls.isSite(Uri.parse(it)) } == true

  private fun updateRoute(tab: Tab, url: String, finished: Boolean = false) {
    if (tab !in tabs || tab.crashed || tab.failed) return
    val uri = Uri.parse(url)
    if (!WorkspaceUrls.isSite(uri)) return
    val path = uri.path?.trimEnd('/') ?: return
    if (path.startsWith("/.auth/")) return
    tab.loginHost = null
    if (path == "/abgemeldet") {
      if (!tab.signedOut) {
        tab.signedOut = true
        tab.retryUrl = url
        for (other in tabs.toList()) if (other != tab) closeTab(other)
        downloads.clearSession()
      }
      tab.web.clearHistory()
    } else {
      tab.signedOut = false
      if (path == "/leitendenbereich" || path.startsWith("/leitendenbereich/")) tab.retryUrl = url
    }
    if (tab.sawLogin) {
      tab.web.clearHistory()
      if (finished) tab.sawLogin = false
    }
    updateLayout()
  }

  private fun updateLayout() {
    val active = tabs.lastOrNull()
    toolbar.title = if (active?.loginHost == null) getString(R.string.app_name) else "Anmeldung"
    toolbar.subtitle = active?.loginHost
    for (tab in tabs) {
      if (!tab.crashed) tab.web.visibility = if (tab == active && !tab.failed) View.VISIBLE else View.GONE
    }
    progress.visibility = if (active?.loading == true && !active.failed) View.VISIBLE else View.INVISIBLE
    failure.visibility = if (active?.failed == true) View.VISIBLE else View.GONE
  }

  private fun markFailed(tab: Tab) {
    tab.loading = false
    tab.failed = true
    updateLayout()
  }

  private fun retry() {
    val tab = tabs.lastOrNull() ?: return
    val target = tab.retryUrl ?: startUrl
    if (tab.crashed) {
      closeTab(tab)
      openTab().web.loadUrl(target)
    } else {
      tab.web.loadUrl(target)
    }
  }

  private fun goBack() {
    val tab = tabs.lastOrNull() ?: return
    if (!tab.crashed && tab.web.canGoBack()) {
      tab.web.goBack()
      return
    }
    confirmLeaving(listOf(tab)) {
      if (tabs.size > 1) closeTab(tab) else finish()
    }
  }

  private fun confirmLeaving(remaining: List<Tab>, leave: () -> Unit) {
    val tab = remaining.firstOrNull { !it.crashed }
    if (tab == null) {
      leave()
      return
    }
    tab.web.evaluateJavascript("window.dispatchEvent(new Event('beforeunload', {cancelable: true}))") { allowed ->
      if (isFinishing || isDestroyed) return@evaluateJavascript
      val next = { confirmLeaving(remaining.dropWhile { it != tab }.drop(1), leave) }
      if (allowed == "false") askToDiscard(next) else next()
    }
  }

  private fun askToDiscard(leave: () -> Unit, stay: () -> Unit = {}) {
    MaterialAlertDialogBuilder(this)
      .setTitle("Seite verlassen?")
      .setMessage("Ungespeicherte Änderungen gehen verloren.")
      .setNegativeButton("Weiter bearbeiten") { _, _ -> stay() }
      .setPositiveButton("Seite verlassen") { _, _ -> leave() }
      .setOnCancelListener { stay() }
      .show()
  }

  private fun openExternal(uri: Uri) {
    try {
      startActivity(Intent(Intent.ACTION_VIEW, uri))
    } catch (_: ActivityNotFoundException) {
      Toast.makeText(this, "Für diesen Link ist keine App verfügbar.", Toast.LENGTH_SHORT).show()
    }
  }

  private fun closeTab(tab: Tab) {
    tabs.remove(tab)
    if (!tab.crashed) {
      chooser.cancel(tab.web)
      downloads.disconnect(tab.web)
      body.removeView(tab.web)
      tab.web.destroy()
    }
    updateLayout()
  }

  override fun onSaveInstanceState(outState: Bundle) {
    tabs.firstOrNull()?.retryUrl?.let { outState.putString("workspace_page", it) }
    super.onSaveInstanceState(outState)
  }

  override fun onPause() {
    for (tab in tabs) if (!tab.crashed) tab.web.onPause()
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    for (tab in tabs) if (!tab.crashed) tab.web.onResume()
  }

  override fun onDestroy() {
    if (::downloads.isInitialized) {
      for (tab in tabs.toList()) closeTab(tab)
      downloads.destroy()
      chooser.destroy()
    }
    super.onDestroy()
  }
}
