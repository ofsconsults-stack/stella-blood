package app.stella.core

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.os.BatteryManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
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

    /** The app has asked for the permission before. */
    AsyncFunction("microphone") { on: Boolean -> if (on) Microphone.start() else Microphone.stop() }
  }

  private fun context() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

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
