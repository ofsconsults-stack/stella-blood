/** What the shared parts and skills use, and the phone's JavaScript engine may not have. */
import * as Crypto from 'expo-crypto'

Map.groupBy ??= function groupBy<K, T>(items: Iterable<T>, keyOf: (item: T, index: number) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  let index = 0
  for (const item of items) {
    const key = keyOf(item, index++)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

const scope = globalThis as unknown as { crypto?: Partial<Crypto>; TextDecoder: typeof TextDecoder }
scope.crypto ??= {}
const crypto = scope.crypto as { getRandomValues?: unknown; subtle?: unknown }
crypto.getRandomValues ??= Crypto.getRandomValues
crypto.subtle ??= { digest: (name: string, data: BufferSource) => Crypto.digest(name as Crypto.CryptoDigestAlgorithm, data) }

try {
  new TextDecoder('latin1')
} catch {
  const Utf8 = scope.TextDecoder
  scope.TextDecoder = class {
    #utf8?: TextDecoder
    constructor(label = 'utf-8') { if (/^utf-?8$/i.test(label)) this.#utf8 = new Utf8() }
    decode(data: Uint8Array) {
      if (this.#utf8) return this.#utf8.decode(data)
      let text = ''
      for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192))
      return text
    }
  } as unknown as typeof TextDecoder
}
