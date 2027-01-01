package de.stammphoenix.leitende.demo

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import java.io.BufferedOutputStream
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import org.json.JSONObject

internal class WorkspaceDownloads(
  private val activity: WorkspaceActivity,
  private val isVisibleSite: (WebView) -> Boolean
) {
  private data class FileInfo(val file: File, val name: String, val mime: String)
  private class BlobTransfer(val output: OutputStream, val info: FileInfo, val length: Long) {
    var received = 0L
    var writing = false
  }

  private inner class Channel(val web: WebView, val port: WebMessagePort) {
    var blob: BlobTransfer? = null
    var waitingForDownload = false
    var closed = false

    fun reply(accepted: Boolean) {
      if (!closed) port.postMessage(WebMessage(if (accepted) "ok" else "error"))
    }

    fun close() {
      closed = true
      port.close()
      val active = blob ?: return
      blob = null
      worker.execute {
        runCatching { active.output.close() }
        active.info.file.delete()
      }
    }
  }

  private val maxBytes = 1024L * 1024 * 1024
  private val sharePointMedia = Regex("[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.svc\\.ms")
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private val channels = mutableMapOf<WebView, Channel>()
  private var pendingSave: FileInfo? = null
  private var networkInProgress = false
  private var destroyed = false
  private var session = 0
  private val script by lazy {
    activity.assets.open("workspace-downloads.js").bufferedReader().use { it.readText() }
  }
  private val savePicker = activity.registerForActivityResult(
    ActivityResultContracts.StartActivityForResult()
  ) { result ->
    val file = pendingSave
    pendingSave = null
    val target = result.data?.data?.takeIf { result.resultCode == Activity.RESULT_OK && it.scheme == "content" }
    if (file != null) {
      worker.execute {
        try {
          if (target != null) {
            val stream = activity.contentResolver.openOutputStream(target, "wt") ?: throw IOException()
            stream.use { out -> file.file.inputStream().use { it.copyTo(out) } }
            report("Datei gespeichert.")
          }
        } catch (_: IOException) {
          report("Datei konnte nicht gespeichert werden.")
        } catch (_: SecurityException) {
          report("Datei konnte nicht gespeichert werden.")
        } finally {
          file.file.delete()
        }
      }
    }
  }

  fun connect(web: WebView) {
    if (channels.containsKey(web)) return
    val pair = web.createWebMessageChannel()
    val channel = Channel(web, pair[0])
    channels[web] = channel
    channel.port.setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
      override fun onMessage(port: WebMessagePort, message: WebMessage) {
        if (channel.closed) return
        if (!isVisibleSite(web)) {
          channel.reply(false)
          return
        }
        try {
          if ((message.data?.length ?: 0) > 200_000) throw IOException()
          handle(channel, JSONObject(message.data ?: ""))
        } catch (_: Exception) {
          abort(channel)
        }
      }
    })
    val marker = UUID.randomUUID().toString()
    web.evaluateJavascript("($script)(${JSONObject.quote(marker)})") {
      if (channel.closed) pair[1].close()
      else web.postWebMessage(WebMessage(marker, arrayOf(pair[1])), Uri.parse(WorkspaceUrls.ORIGIN))
    }
  }

  private fun handle(channel: Channel, command: JSONObject) {
    when (command.getString("type")) {
      "begin" -> {
        val length = command.getLong("length")
        if (channel.blob != null || pendingSave != null || length !in 0L..maxBytes) {
          abort(channel)
          return
        }
        val mime = mimeType(command.optString("mime"))
        val name = cleanName(command.optString("name").ifBlank { URLUtil.guessFileName("", null, mime) })
        val file = cacheFile()
        val out = BufferedOutputStream(file.outputStream())
        channel.blob = BlobTransfer(out, FileInfo(file, name, mime), length)
        channel.reply(true)
      }
      "chunk" -> {
        val blob = channel.blob ?: throw IOException()
        if (blob.writing) throw IOException()
        val data = command.getString("data")
        blob.writing = true
        worker.execute {
          val written = runCatching {
            val bytes = Base64.decode(data, Base64.NO_WRAP)
            require(blob.received + bytes.size <= blob.length)
            blob.output.write(bytes)
            bytes.size
          }.getOrNull()
          main.post {
            if (channel.closed || channel.blob !== blob) return@post
            blob.writing = false
            if (written == null) abort(channel) else {
              blob.received += written
              channel.reply(true)
            }
          }
        }
      }
      "end" -> {
        val blob = channel.blob ?: throw IOException()
        if (blob.writing || blob.received != blob.length) throw IOException()
        channel.blob = null
        channel.waitingForDownload = false
        worker.execute {
          val closed = runCatching { blob.output.close() }.isSuccess
          main.post {
            if (closed && !channel.closed && isVisibleSite(channel.web)) {
              channel.reply(true)
              offerSave(blob.info)
            } else {
              blob.info.file.delete()
              if (!channel.closed) abort(channel)
            }
          }
        }
      }
      "cancel" -> {
        if (channel.blob != null || channel.waitingForDownload) abort(channel, reply = false)
      }
      else -> abort(channel)
    }
  }

  private fun abort(channel: Channel, reply: Boolean = true) {
    val blob = channel.blob
    channel.blob = null
    channel.waitingForDownload = false
    if (blob != null) worker.execute {
      runCatching { blob.output.close() }
      blob.info.file.delete()
    }
    if (reply) channel.reply(false)
    report("Download fehlgeschlagen.")
  }

  fun disconnect(web: WebView) {
    channels.remove(web)?.close()
  }

  fun request(web: WebView, url: String, agent: String, disposition: String?, mime: String?) {
    if (!isVisibleSite(web)) return
    val type = mimeType(mime)
    if (url.startsWith("blob:${WorkspaceUrls.ORIGIN}/") || url.startsWith("data:")) {
      val channel = channels[web]
      if (channel == null || url.length > 100_000) {
        report("Download fehlgeschlagen.")
        return
      }
      channel.waitingForDownload = true
      val arguments = listOf(url, URLUtil.guessFileName(url.take(512), disposition, type), type)
        .joinToString(",") { JSONObject.quote(it) }
      web.evaluateJavascript("window.phoenixAndroidDownload?.($arguments)", null)
      return
    }
    val parsed = Uri.parse(url)
    if (!WorkspaceUrls.isSite(parsed) && !isSharePoint(parsed)) {
      report("Download fehlgeschlagen.")
      return
    }
    if (networkInProgress || pendingSave != null) {
      report("Ein anderer Download läuft bereits.")
      return
    }
    networkInProgress = true
    val downloadSession = session
    worker.execute {
      val result = runCatching { fetch(url, agent, disposition, type, isSharePoint(parsed)) }.getOrNull()
      main.post {
        networkInProgress = false
        if (session != downloadSession) result?.file?.delete()
        else if (result != null) offerSave(result)
        else report("Download fehlgeschlagen.")
      }
    }
  }

  private fun isSharePoint(uri: Uri): Boolean =
    uri.scheme == "https" && uri.userInfo == null && uri.port in setOf(-1, 443) &&
      uri.host?.let { it == "stammphoenix.sharepoint.com" || sharePointMedia.matches(it) } == true

  private fun fetch(
    raw: String, agent: String, disposition: String?, fallbackMime: String, sharePoint: Boolean
  ): FileInfo {
    var url = URL(raw)
    repeat(5) {
      if (url.protocol != "https" || url.userInfo != null || url.port !in setOf(-1, 443))
        throw IOException()
      val uri = Uri.parse(url.toExternalForm())
      if (sharePoint && (!isSharePoint(uri) || url.host != uri.host)) throw IOException()
      if (!sharePoint && url.host != "www.stamm-phoenix.de") throw IOException()
      val connection = url.openConnection() as HttpURLConnection
      try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        connection.useCaches = false
        connection.setRequestProperty("User-Agent", agent)
        if (!sharePoint) {
          CookieManager.getInstance().getCookie(url.toString())?.let {
            connection.setRequestProperty("Cookie", it)
          }
        }
        val status = connection.responseCode
        if (status in setOf(301, 302, 303, 307, 308)) {
          url = URL(url, connection.getHeaderField("Location") ?: throw IOException())
          return@repeat
        }
        val header = connection.getHeaderField("Content-Disposition") ?: disposition
        val mime = mimeType(connection.contentType ?: fallbackMime)
        if (status != 200 || connection.contentLengthLong > maxBytes ||
          (mime == "text/html" && header?.startsWith("attachment", ignoreCase = true) != true))
          throw IOException()
        val file = cacheFile()
        try {
          connection.inputStream.use { input ->
            file.outputStream().buffered().use { output ->
              val bytes = ByteArray(64 * 1024)
              var total = 0L
              while (true) {
                val count = input.read(bytes)
                if (count == -1) break
                total += count
                if (total > maxBytes || Thread.currentThread().isInterrupted) throw IOException()
                output.write(bytes, 0, count)
              }
            }
          }
          return FileInfo(file, cleanName(URLUtil.guessFileName(url.path, header, mime)), mime)
        } catch (error: Exception) {
          file.delete()
          throw error
        }
      } finally {
        connection.disconnect()
      }
    }
    throw IOException()
  }

  private fun cacheFile(): File = File.createTempFile("workspace-download-", ".tmp", activity.cacheDir)

  private fun mimeType(raw: String?): String =
    raw?.substringBefore(';')?.lowercase(java.util.Locale.ROOT)?.takeIf {
      it.matches(Regex("[a-z0-9!#&.+^_-]+/[a-z0-9!#&.+^_-]+"))
    } ?: "application/octet-stream"

  private fun cleanName(name: String): String =
    name.replace(Regex("[\\\\/:\\p{Cntrl}]"), "_").trim().take(180).takeIf { it.isNotBlank() && it !in setOf(".", "..") }
      ?: "Datei"

  private fun offerSave(file: FileInfo) {
    if (destroyed || activity.isFinishing || pendingSave != null) {
      file.file.delete()
      if (!destroyed) report("Ein anderer Download läuft bereits.")
      return
    }
    pendingSave = file
    try {
      savePicker.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = file.mime
        putExtra(Intent.EXTRA_TITLE, file.name)
      })
    } catch (_: ActivityNotFoundException) {
      pendingSave = null
      file.file.delete()
      report("Datei konnte nicht gespeichert werden.")
    }
  }

  private fun report(message: String) {
    main.post {
      if (!destroyed && !activity.isFinishing) Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
    }
  }

  fun clearSession() {
    session++
    channels.values.forEach { it.close() }
    channels.clear()
    pendingSave?.file?.delete()
    pendingSave = null
  }

  fun destroy() {
    destroyed = true
    clearSession()
    worker.shutdown()
  }
}
