package app.stella.core

/** The other side is in rust/mobile. Letters are JSON in UTF-8. */
internal object Native {
  init {
    System.loadLibrary("stella_mobile")
  }

  /** Returns what went wrong, or nothing. */
  external fun start(folders: ByteArray): ByteArray
  external fun send(letter: ByteArray)
  /** Waits for the next letter. */
  external fun next(): ByteArray
}
