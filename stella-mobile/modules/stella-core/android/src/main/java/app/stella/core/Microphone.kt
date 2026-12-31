package app.stella.core

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import kotlin.concurrent.thread

/** Sends sound to the native part while a voice chat is open. */
internal object Microphone {
  private const val RATE = 16_000
  /** 32 ms. */
  private const val PIECE = 512

  @Volatile private var current: AudioRecord? = null

  @SuppressLint("MissingPermission")
  @Synchronized
  fun start() {
    if (current != null) return
    val least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    // This source takes out echo where the phone can.
    val recorder = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(least, PIECE * 8))
    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
      recorder.release()
      throw IllegalStateException("The microphone can't be used. Another app may be using it.")
    }
    if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(recorder.audioSessionId)?.enabled = true
    recorder.startRecording()
    current = recorder
    thread(name = "stella-microphone") {
      val piece = ShortArray(PIECE)
      while (current === recorder) {
        val length = recorder.read(piece, 0, PIECE)
        if (length < 0) break
        Native.hear(piece, length)
      }
      recorder.stop()
      recorder.release()
    }
  }

  @Synchronized
  fun stop() {
    current = null
  }
}
