package app.stella.core

/** The other side is in rust/mobile. Letters are JSON in UTF-8. */
internal object Native {
  init {
    System.loadLibrary("stella_mobile")
  }

  /** Returns what went wrong, or nothing. */
  external fun start(folders: ByteArray): ByteArray
  external fun send(letter: ByteArray)
  /** Sound with 16,000 samples per second. Only the first `length` ones count. */
  external fun hear(sound: ShortArray, length: Int)
  /** Waits for the next letter. */
  external fun next(): ByteArray
}
