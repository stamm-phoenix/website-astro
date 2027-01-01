package de.stammphoenix.leitende.demo

import android.app.Application
import android.content.Intent
import android.net.Uri

class LeitendeApplication : Application() {
  // Nitro Links dispatches through the application context. Keep this route in the app rather
  // than registering a public intent filter or letting another app handle the same scheme.
  override fun startActivity(intent: Intent) {
    val uri = intent.data
    if (intent.action != Intent.ACTION_VIEW || uri?.scheme != "phoenix-leitende") {
      super.startActivity(intent)
      return
    }
    val path = WorkspaceUrls.entryPath(uri)
      ?: throw android.content.ActivityNotFoundException("Ungültiger Leitendenbereich")
    super.startActivity(
      Intent(this, WorkspaceActivity::class.java)
        .setData(Uri.parse(WorkspaceUrls.ORIGIN + path))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
  }
}

internal object WorkspaceUrls {
  const val ORIGIN = "https://www.stamm-phoenix.de"
  private const val HOST = "www.stamm-phoenix.de"
  private val entry = Regex("/leitendenbereich(?:/[a-z0-9][a-z0-9-]*)*/?")
  private val loginHosts = setOf(
    "login.microsoftonline.com", "login.microsoft.com", "login.live.com",
    "account.live.com", "mysignins.microsoft.com"
  )

  fun entryPath(uri: Uri): String? {
    if (uri.encodedAuthority != "app" || uri.encodedQuery != null || uri.encodedFragment != null)
      return null
    return uri.encodedPath?.takeIf { it.length <= 256 && entry.matches(it) }
  }

  fun isSite(uri: Uri): Boolean = isHttps(uri) && uri.host == HOST

  fun isInWorkspace(uri: Uri): Boolean =
    isHttps(uri) && (uri.host == HOST || uri.host in loginHosts)

  private fun isHttps(uri: Uri): Boolean =
    uri.scheme == "https" && uri.userInfo == null && (uri.port == -1 || uri.port == 443)
}
