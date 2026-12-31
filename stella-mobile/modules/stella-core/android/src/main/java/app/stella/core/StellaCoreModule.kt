package app.stella.core

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.media.ExifInterface
import android.net.Uri
import android.os.BatteryManager
import android.util.Base64
import android.view.KeyEvent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.lang.ref.WeakReference
import kotlin.concurrent.thread
import org.json.JSONObject

class StellaCoreModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StellaCore")
    Events("onLetter")

    OnCreate { current = WeakReference(this@StellaCoreModule) }

    /** Loads the native part. Returns what went wrong, or nothing. */
    AsyncFunction("start") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val folders = JSONObject()
        .put("engines", context.applicationInfo.nativeLibraryDir)
        .put("data", File(context.filesDir, "stella").path)
        .put("files", File(context.getExternalFilesDir(null) ?: context.filesDir, "Stella").path)
      val problem = String(Native.start(folders.toString().toByteArray()))
      if (problem.isEmpty()) listen()
      problem
    }

    Function("send") { letter: String -> Native.send(letter.toByteArray()) }

    /** Names and packages of the apps on the start screen. */
    AsyncFunction("apps") {
      val packages = context().packageManager
      val start = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      packages.queryIntentActivities(start, 0).map { listOf(it.loadLabel(packages).toString(), it.activityInfo.packageName) }
    }

    Function("openApp") { name: String -> context().packageManager.getLaunchIntentForPackage(name)?.let { begin(it) } ?: false }

    /** Asks the system for something, such as an alarm. False if no app can do it. Whole numbers are sent as such. */
    Function("ask") { action: String, address: String?, values: Map<String, Any> ->
      val intent = Intent(action)
      if (address != null) intent.data = Uri.parse(address)
      for ((name, value) in values) when (value) {
        is Number -> intent.putExtra(name, value.toInt())
        is Boolean -> intent.putExtra(name, value)
        else -> intent.putExtra(name, value.toString())
      }
      begin(intent)
    }

    /** False if the phone has no light. */
    Function("torch") { on: Boolean ->
      val cameras = context().getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val camera = cameras.cameraIdList.firstOrNull { cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
      if (camera != null) cameras.setTorchMode(camera, on)
      camera != null
    }

    Function("battery") {
      val battery = context().getSystemService(Context.BATTERY_SERVICE) as BatteryManager
      listOf(battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY), battery.isCharging)
    }

    /** `value` is a number from 0 to 100, `up`, `down` or `mute`. */
    Function("volume") { value: String ->
      val sound = context().getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val music = AudioManager.STREAM_MUSIC
      when (value) {
        "up" -> sound.adjustStreamVolume(music, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
        "down" -> sound.adjustStreamVolume(music, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
        "mute" -> sound.adjustStreamVolume(music, AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.FLAG_SHOW_UI)
        else -> sound.setStreamVolume(music, sound.getStreamMaxVolume(music) * value.toInt().coerceIn(0, 100) / 100, AudioManager.FLAG_SHOW_UI)
      }
    }

    /** Presses a key for the app that plays music. */
    Function("media") { value: String ->
      val sound = context().getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val key = when (value) {
        "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
        "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
        else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
      }
      sound.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
      sound.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
    }

    /** A file that the user has picked, in Base64. Pictures become JPEG files that are no longer than `side`. */
    AsyncFunction("picked") { address: String, picture: Boolean, side: Int ->
      val bytes = context().contentResolver.openInputStream(Uri.parse(address))?.use { it.readBytes() } ?: throw Exception("The file can't be read.")
      Base64.encodeToString(if (picture) small(bytes, side) else bytes, Base64.NO_WRAP)
    }

    /** The app has asked for the permission before. */
    AsyncFunction("microphone") { on: Boolean -> if (on) Microphone.start() else Microphone.stop() }
  }

  private fun context() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun small(bytes: ByteArray, side: Int): ByteArray {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
    val longest = maxOf(size.outWidth, size.outHeight)
    if (longest <= 0) throw Exception("This is not a picture that Android can open.")
    // Leaving out rows while reading keeps large photos from filling the memory.
    var step = 1
    while (longest / (step * 2) >= side) step *= 2
    val read = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = step }) ?: throw Exception("The picture can't be read.")
    val turn = Matrix()
    val scale = minOf(1f, side.toFloat() / maxOf(read.width, read.height))
    turn.postScale(scale, scale)
    // Cameras save photos as they were held, and note how to turn them.
    turn.postRotate(when (ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    })
    val out = ByteArrayOutputStream()
    Bitmap.createBitmap(read, 0, 0, read.width, read.height, turn, true).compress(Bitmap.CompressFormat.JPEG, 85, out)
    return out.toByteArray()
  }

  private fun begin(intent: Intent) = try {
    context().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (_: ActivityNotFoundException) {
    false
  }

  companion object {
    /** The screen can start again while the native part goes on. */
    private var current = WeakReference<StellaCoreModule>(null)
    private var listening = false

    @Synchronized
    private fun listen() {
      if (listening) return
      listening = true
      thread(name = "stella-letters", isDaemon = true) {
        while (true) {
          val letter = Native.next()
          if (letter.isEmpty()) break
          current.get()?.sendEvent("onLetter", mapOf("letter" to String(letter)))
        }
      }
    }
  }
}
