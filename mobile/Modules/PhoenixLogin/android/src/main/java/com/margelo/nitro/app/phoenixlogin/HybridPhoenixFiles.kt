package com.margelo.nitro.app.phoenixlogin

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.Base64
import java.util.concurrent.Executors
import kotlin.math.roundToInt

class HybridPhoenixFiles : HybridPhoenixFilesSpec() {
  override fun pickImage(): Promise<String> = openPicker(
    Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),
    "",
    "Das Foto konnte nicht geladen werden.",
    ::encodePhoto,
  )

  override fun pickFile(): Promise<String> = openPicker(
    Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),
    "",
    "Die Datei konnte nicht geladen werden.",
    ::encodeDocument,
  )

  override fun saveFile(name: String, mime: String, base64: String): Promise<Boolean> {
    val result = Promise<Boolean>()
    fileWork.execute {
      try {
        require(name.isNotBlank() && name != "." && name != "..")
        require(name.none { it == '/' || it == '\\' || it.isISOControl() })
        val bytes = Base64.getDecoder().decode(base64)
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
          .addCategory(Intent.CATEGORY_OPENABLE)
          .setType(mime.substringBefore(';').trim().ifEmpty { "application/octet-stream" })
          .putExtra(Intent.EXTRA_TITLE, name)
        launchPicker(intent, result, false, "Die Datei konnte nicht gespeichert werden.") { resolver, uri ->
          try {
            checkNotNull(resolver.openOutputStream(uri, "wt")).use { it.write(bytes) }
            true
          } catch (error: Exception) {
            // ACTION_CREATE_DOCUMENT has already created a new entry at this point.
            runCatching { DocumentsContract.deleteDocument(resolver, uri) }
            throw error
          }
        }
      } catch (_: IllegalArgumentException) {
        result.reject(IllegalArgumentException("Die Dateidaten sind ungültig."))
      }
    }
    return result
  }

  companion object : HybridPhoenixFilesSpec.Companion {
    override fun constructor() = HybridPhoenixFiles()
  }
}

private const val PICKER_TAG = "PhoenixFilesPicker"
private const val PHOTO_EDGE = 2000
private const val MAX_JPEG_BYTES = 4 * 1024 * 1024
private const val MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
private val main = Handler(Looper.getMainLooper())
private val fileWork = Executors.newSingleThreadExecutor()

private class DocumentTooLarge : IOException("Die Datei ist größer als 10 MB.")

private fun <T> openPicker(
  intent: Intent,
  canceled: T,
  failure: String,
  read: (ContentResolver, Uri) -> T,
): Promise<T> = Promise<T>().also { launchPicker(intent, it, canceled, failure, read) }

private fun <T> launchPicker(
  intent: Intent,
  promise: Promise<T>,
  canceled: T,
  failure: String,
  read: (ContentResolver, Uri) -> T,
) {
  main.post {
    try {
      val activity = AndroidHost.activity
      val manager = activity.supportFragmentManager
      check(!activity.isFinishing && !manager.isStateSaved)
      val fragment = manager.findFragmentByTag(PICKER_TAG) as? PhoenixFilesPicker
        ?: PhoenixFilesPicker().also { manager.beginTransaction().add(it, PICKER_TAG).commitNow() }
      val resolver = activity.applicationContext.contentResolver
      fragment.launch(intent) { code, uri ->
        when {
          code == Activity.RESULT_CANCELED -> promise.resolve(canceled)
          code == Activity.RESULT_OK && uri != null && uri.scheme == ContentResolver.SCHEME_CONTENT -> fileWork.execute {
            try {
              promise.resolve(read(resolver, uri))
            } catch (error: DocumentTooLarge) {
              promise.reject(error)
            } catch (_: Exception) {
              promise.reject(IllegalStateException(failure))
            }
          }
          else -> promise.reject(IllegalStateException(failure))
        }
      }
    } catch (_: Exception) {
      promise.reject(IllegalStateException("Die Dateiauswahl ist gerade nicht verfügbar."))
    }
  }
}

// FragmentManager restores the launcher, and its ViewModel retains the pending result across rotation.
class PhoenixFilesPicker : Fragment() {
  private val state get() = ViewModelProvider(this)[PhoenixFilesPickerState::class.java]
  private val launcher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
    state.finish(result.resultCode, result.data?.data)
  }

  fun launch(intent: Intent, complete: (Int, Uri?) -> Unit) {
    val pending = state
    check(pending.complete == null)
    pending.complete = complete
    try {
      launcher.launch(intent)
    } catch (error: Exception) {
      pending.complete = null
      throw error
    }
  }
}

class PhoenixFilesPickerState : ViewModel() {
  var complete: ((Int, Uri?) -> Unit)? = null

  fun finish(code: Int, uri: Uri?) {
    val callback = complete
    complete = null
    callback?.invoke(code, uri)
  }

  override fun onCleared() = finish(Activity.RESULT_FIRST_USER, null)
}

private fun encodeDocument(resolver: ContentResolver, uri: Uri): String {
  val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
    val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
    if (column >= 0 && cursor.moveToFirst()) cursor.getString(column) else null
  }?.takeIf { it.isNotBlank() } ?: "Datei"

  val bytes = ByteArrayOutputStream()
  checkNotNull(resolver.openInputStream(uri)).use { input ->
    val buffer = ByteArray(64 * 1024)
    while (true) {
      val count = input.read(buffer)
      if (count < 0) break
      if (bytes.size() + count > MAX_DOCUMENT_BYTES) throw DocumentTooLarge()
      bytes.write(buffer, 0, count)
    }
  }
  return JSONObject()
    .put("fileName", name)
    .put("base64", Base64.getEncoder().encodeToString(bytes.toByteArray()))
    .toString()
}

private fun encodePhoto(resolver: ContentResolver, uri: Uri): String {
  val (source, transform) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
    ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
      val (width, height) = photoSize(info.size.width, info.size.height)
      decoder.setTargetSize(width, height)
    } to Matrix()
  } else {
    decodeLegacyPhoto(resolver, uri)
  }
  try {
    val bounds = RectF(0f, 0f, source.width.toFloat(), source.height.toFloat())
    transform.mapRect(bounds)
    val (width, height) = photoSize(bounds.width().roundToInt(), bounds.height().roundToInt())
    transform.postTranslate(-bounds.left, -bounds.top)
    transform.postScale(width / bounds.width(), height / bounds.height())
    val flattened = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    try {
      val canvas = Canvas(flattened)
      canvas.drawColor(Color.WHITE)
      canvas.drawBitmap(source, transform, Paint(Paint.FILTER_BITMAP_FLAG))
      val jpeg = ByteArrayOutputStream()
      for (quality in listOf(85, 70, 55)) {
        jpeg.reset()
        check(flattened.compress(Bitmap.CompressFormat.JPEG, quality, jpeg))
        if (jpeg.size() <= MAX_JPEG_BYTES) return Base64.getEncoder().encodeToString(jpeg.toByteArray())
      }
      error("JPEG exceeds the receipt upload limit.")
    } finally {
      flattened.recycle()
    }
  } finally {
    source.recycle()
  }
}

private fun photoSize(width: Int, height: Int): Pair<Int, Int> {
  val edge = maxOf(width, height)
  require(width > 0 && height > 0)
  val scale = minOf(1.0, PHOTO_EDGE.toDouble() / edge)
  return (width * scale).roundToInt().coerceAtLeast(1) to (height * scale).roundToInt().coerceAtLeast(1)
}

private fun decodeLegacyPhoto(resolver: ContentResolver, uri: Uri): Pair<Bitmap, Matrix> {
  fun open() = checkNotNull(resolver.openInputStream(uri))
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  open().use { BitmapFactory.decodeStream(it, null, options) }
  require(options.outWidth > 0 && options.outHeight > 0)
  val edge = maxOf(options.outWidth, options.outHeight)
  val orientation = try {
    open().use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }
  } catch (_: IOException) {
    ExifInterface.ORIENTATION_NORMAL
  }
  options.inJustDecodeBounds = false
  options.inSampleSize = Integer.highestOneBit((edge / PHOTO_EDGE).coerceAtLeast(1))
  options.inPreferredConfig = Bitmap.Config.ARGB_8888
  val bitmap = checkNotNull(open().use { BitmapFactory.decodeStream(it, null, options) })
  val matrix = Matrix()
  when (orientation) {
    ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
    ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
    ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
    ExifInterface.ORIENTATION_TRANSPOSE -> {
      matrix.setRotate(90f)
      matrix.postScale(-1f, 1f)
    }
    ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
    ExifInterface.ORIENTATION_TRANSVERSE -> {
      matrix.setRotate(270f)
      matrix.postScale(-1f, 1f)
    }
    ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
  }
  return bitmap to matrix
}
