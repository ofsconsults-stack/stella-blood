package app.stella.core

import android.content.Context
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

    Function("battery") {
      val battery = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).getSystemService(Context.BATTERY_SERVICE) as BatteryManager
      listOf(battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY), battery.isCharging)
    }

    /** The app has asked for the permission before. */
    AsyncFunction("microphone") { on: Boolean -> if (on) Microphone.start() else Microphone.stop() }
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
