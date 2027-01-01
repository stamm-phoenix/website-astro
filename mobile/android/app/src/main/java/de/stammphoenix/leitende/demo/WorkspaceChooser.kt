package de.stammphoenix.leitende.demo

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.MediaStore
import android.webkit.GeolocationPermissions
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.io.File
import java.io.IOException

class WorkspaceCaptureProvider : FileProvider()

internal class WorkspaceChooser(
  private val activity: WorkspaceActivity,
  private val isVisibleSite: (WebView) -> Boolean
) {
  private data class Upload(
    val web: WebView,
    val callback: ValueCallback<Array<Uri>>,
    val types: List<String>,
    val multiple: Boolean
  )

  private var upload: Upload? = null
  private var cameraUri: Uri? = null
  private var cameraFile: File? = null
  private val captures = mutableListOf<File>()
  private var mediaRequest: PermissionRequest? = null
  private var permissionAction: (() -> Unit)? = null
  private val permissionLauncher = activity.registerForActivityResult(
    ActivityResultContracts.RequestMultiplePermissions()
  ) {
    val action = permissionAction
    permissionAction = null
    action?.invoke()
  }

  private val picker = activity.registerForActivityResult(
    ActivityResultContracts.StartActivityForResult()
  ) { result ->
    val files = if (result.resultCode == Activity.RESULT_OK) {
      val captured = cameraFile
      if (captured != null) {
        if (captured.length() > 0) cameraUri?.let { arrayOf(it) } else null
      } else {
        pickUris(result.data)
      }
    } else null
    complete(files)
  }

  fun choose(
    web: WebView,
    callback: ValueCallback<Array<Uri>>,
    options: WebChromeClient.FileChooserParams
  ): Boolean {
    if (!isVisibleSite(web) || upload != null) {
      callback.onReceiveValue(null)
      return true
    }
    val types = options.acceptTypes.flatMap { it.split(',') }.mapNotNull { acceptType(it) }.distinct()
    val pending = Upload(web, callback, types, options.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
    upload = pending
    val isImage = types.any { it.startsWith("image/") }
    when {
      isImage && options.isCaptureEnabled -> requestCapture(pending)
      isImage -> MaterialAlertDialogBuilder(activity)
        .setItems(arrayOf("Foto aufnehmen", "Datei auswählen")) { _, option ->
          if (option == 0) requestCapture(pending) else selectFiles(pending)
        }
        .setOnCancelListener { complete(null) }
        .show()
      else -> selectFiles(pending)
    }
    return true
  }

  private fun acceptType(value: String): String? {
    val type = value.trim().lowercase(java.util.Locale.ROOT)
    if (type.startsWith(".")) return MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.drop(1))
    return type.takeIf { it.contains('/') }
  }

  private fun selectFiles(pending: Upload) {
    if (upload !== pending || !isVisibleSite(pending.web)) {
      if (upload === pending) complete(null)
      return
    }
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = pending.types.singleOrNull() ?: "*/*"
      if (pending.types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, pending.types.toTypedArray())
      putExtra(Intent.EXTRA_ALLOW_MULTIPLE, pending.multiple)
    }
    try {
      picker.launch(intent)
    } catch (_: ActivityNotFoundException) {
      complete(null)
    }
  }

  private fun requestCapture(pending: Upload) {
    requestPermissions(arrayOf(Manifest.permission.CAMERA)) {
      if (upload !== pending) return@requestPermissions
      if (allowed(Manifest.permission.CAMERA) && isVisibleSite(pending.web))
        capture(pending)
      else
        selectFiles(pending)
    }
  }

  private fun capture(pending: Upload) {
    try {
      val directory = File(activity.cacheDir, "workspace-camera")
      directory.mkdirs()
      val file = File.createTempFile("photo-", ".jpg", directory)
      cameraFile = file
      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.capture", file)
      cameraUri = uri
      picker.launch(Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
        putExtra(MediaStore.EXTRA_OUTPUT, uri)
        clipData = ClipData.newRawUri("Foto", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
      })
    } catch (_: ActivityNotFoundException) {
      clearCamera()
      selectFiles(pending)
    } catch (_: IOException) {
      clearCamera()
      selectFiles(pending)
    }
  }

  private fun pickUris(intent: Intent?): Array<Uri>? {
    val clips = intent?.clipData
    val selected = if (clips == null) {
      listOfNotNull(intent?.data)
    } else {
      (0 until clips.itemCount).mapNotNull { clips.getItemAt(it).uri }
    }
    return selected.filter {
      it.scheme == "content" && it.authority != "${activity.packageName}.capture"
    }.takeIf { it.isNotEmpty() }?.toTypedArray()
  }

  private fun complete(files: Array<Uri>?) {
    val previous = upload
    upload = null
    val result = files?.takeIf { previous != null && isVisibleSite(previous.web) }
    if (result != null) cameraFile?.let(captures::add)
    clearCamera(keepFile = result != null)
    previous?.callback?.onReceiveValue(result)
  }

  private fun clearCamera(keepFile: Boolean = false) {
    cameraUri?.let { activity.revokeUriPermission(it, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) }
    if (!keepFile) cameraFile?.delete()
    cameraFile = null
    cameraUri = null
  }

  fun media(web: WebView, request: PermissionRequest) {
    val needed = request.resources.mapNotNull { permissionFor(it) }.distinct().toTypedArray()
    if (!isVisibleSite(web) || !WorkspaceUrls.isSite(request.origin) || needed.isEmpty() || mediaRequest != null) {
      request.deny()
      return
    }
    mediaRequest = request
    requestPermissions(needed) {
      if (mediaRequest !== request) return@requestPermissions
      mediaRequest = null
      val granted = request.resources.filter { permissionFor(it)?.let(::allowed) == true }
      if (isVisibleSite(web) && granted.isNotEmpty()) request.grant(granted.toTypedArray()) else request.deny()
    }
  }

  private fun permissionFor(resource: String): String? = when (resource) {
    PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
    PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
    else -> null
  }

  fun cancelMedia(request: PermissionRequest) {
    if (mediaRequest === request) mediaRequest = null
  }

  fun location(web: WebView, origin: String, callback: GeolocationPermissions.Callback) {
    if (!isVisibleSite(web) || !WorkspaceUrls.isSite(Uri.parse(origin))) {
      callback.invoke(origin, false, false)
      return
    }
    requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) {
      val granted = isVisibleSite(web) && allowed(Manifest.permission.ACCESS_COARSE_LOCATION)
      callback.invoke(origin, granted, false)
    }
  }

  private fun allowed(permission: String): Boolean =
    ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED

  private fun requestPermissions(needed: Array<String>, respond: () -> Unit) {
    if (needed.all(::allowed) || permissionAction != null) {
      respond()
      return
    }
    permissionAction = respond
    permissionLauncher.launch(needed)
  }

  fun cancel(web: WebView) {
    if (upload?.web === web) complete(null)
  }

  fun destroy() {
    complete(null)
    permissionAction = null
    mediaRequest = null
    captures.forEach { it.delete() }
  }
}
