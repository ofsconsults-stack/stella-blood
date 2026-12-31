import { requireNativeModule, type NativeModule } from 'expo'
import * as DocumentPicker from 'expo-document-picker'
import * as SecureStore from 'expo-secure-store'
import * as Speech from 'expo-speech'
import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native'
import { fromBase64, nativeHost, type AppHost, type Call } from '../../shared/host.ts'

declare class StellaCore extends NativeModule<{ onLetter(event: { letter: string }): void }> {
  start(): Promise<string>
  send(letter: string): void
  /** Starts or ends the sound of the microphone, which goes to rust/mobile. */
  microphone(on: boolean): Promise<void>
  /** The charge in percent, and whether it is charging. */
  battery(): [number, boolean]
}

/** The key store only takes these letters in names. */
const safe = (key: string) => key.replace(/[^\w.-]/g, (letter) => `_${letter.codePointAt(0)!.toString(16)}_`)
const read = (key: string) => SecureStore.getItemAsync(safe(key))
const write = (key: string, value: string | null) => (value === null ? SecureStore.deleteItemAsync(safe(key)) : SecureStore.setItemAsync(safe(key), value))
const parsed = async (key: string) => JSON.parse(await read(key) ?? '{}') as Record<string, string>

const agree = (title: string, text: string, yes: string) => new Promise<boolean>((resolve) => {
  Alert.alert(title, text, [{ text: 'Cancel', style: 'cancel', onPress: () => resolve(false) }, { text: yes, onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) })
})

/** What skills need of a response. The one of React Native reads bytes as Latin text. */
function response(url: string, { status, headers, body }: { status: number; headers: Record<string, string>; body: string }): Response {
  const bytes = fromBase64(body)
  const text = async () => new TextDecoder().decode(bytes)
  return {
    url, status, ok: status >= 200 && status < 300, headers: { get: (name: string) => headers[name.toLowerCase()] ?? null, has: (name: string) => name.toLowerCase() in headers },
    text, json: async () => JSON.parse(await text()) as unknown, arrayBuffer: async () => bytes.slice().buffer, bytes: async () => bytes,
  } as unknown as Response
}

/** Sends letters to rust/mobile and gives every answer to the one who asked. */
async function connect(core: StellaCore): Promise<Call> {
  const open = new Map<number, { onEvent?: (event: never) => void; resolve(value: never): void; reject(error: Error): void }>()
  let last = 0
  core.addListener('onLetter', ({ letter }) => {
    const { id, event, error, result } = JSON.parse(letter) as { id: number; event?: never; error?: string; result?: never }
    const asked = open.get(id)
    if (event !== undefined) return asked?.onEvent?.(event)
    open.delete(id)
    if (error !== undefined) asked?.reject(new Error(error))
    else asked?.resolve(result ?? null as never)
  })
  const problem = await core.start()
  if (problem) throw new Error(problem)
  return (command, args, onEvent) => new Promise((resolve, reject) => {
    // Above those of a screen that was started before, whose answers may still come.
    const id = Date.now() * 1000 + (++last % 1000)
    open.set(id, { onEvent, resolve, reject })
    core.send(JSON.stringify({ id, command: { command, ...args } }))
  })
}

export async function getHost(): Promise<AppHost> {
  // On the web there is no native part. Development builds then get a pretend one.
  if (process.env.EXPO_OS === 'web') {
    const { pretendHost } = await import('../../shared/pretend-host.ts')
    return { ...pretendHost, platform: 'mobile' }
  }
  const core = requireNativeModule<StellaCore>('StellaCore')
  const call = await connect(core)
  const host = nativeHost(call)
  return {
    ...host,
    platform: 'mobile',
    start: async () => null,
    chooseModel: async () => {
      const { assets } = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true })
      const file = assets?.[0]
      if (!file) return null
      await call('import_model', { path: decodeURIComponent(file.uri), name: file.name })
      return host.openModel(file.name)
    },
    listen: async (language, interrupt, onEvent) => {
      if (Platform.OS === 'android') {
        const allowed = await PermissionsAndroid.request('android.permission.RECORD_AUDIO')
        if (allowed !== 'granted') throw new Error('Stella may not use the microphone. You can allow it in the settings of your phone, under Apps, Stella, Permissions.')
      }
      let failed: unknown
      try {
        await call('listen', { language, interrupt }, (event: Parameters<typeof onEvent>[0]) => {
          if (event.kind === 'ready') core.microphone(true).catch((error: unknown) => { failed = error; void host.stopListening() })
          onEvent(event)
        })
      } finally {
        await core.microphone(false)
      }
      if (failed) throw failed
    },
    deviceName: async () => (Platform.OS === 'android' ? Platform.constants.Model : 'iPhone'),
    power: async () => { const [battery, charging] = core.battery(); return { battery, charging } },
    // The phone's own voices know most languages and take no memory of Stella.
    say: (text, language, onReady) => new Promise((resolve, reject) => {
      Speech.speak(text, { language, onDone: () => resolve(), onStopped: () => resolve(), onError: () => reject(new Error('This phone has no voice for this language. You can add one in its settings, under Text-to-speech.')) })
      onReady()
    }),
    hush: () => Speech.stop(),
    connectCloud: async (provider, access) => {
      const models = await call<Awaited<ReturnType<AppHost['connectCloud']>>>('cloud_models', { provider, access })
      await write(`cloud.${provider}`, JSON.stringify(access))
      return models
    },
    disconnectCloud: (provider) => write(`cloud.${provider}`, null),
    cloudModels: async (provider) => call('cloud_models', { provider, access: await parsed(`cloud.${provider}`) }),
    cloudGenerate: async (question, onEvent) => call('cloud_generate', { ...question, access: await parsed(`cloud.${question.provider}`) }, onEvent),
    openLink: async (url) => { await Linking.openURL(url) },
    fetch: async (url, init) => response(url, await call('fetch', { url, ...init })),
    secret: read,
    setSecret: write,
    addServer: async (name, server, keys) => {
      if (server.kind !== 'web') throw new Error('Phones can only use servers that have a web address.')
      if (!await agree(`Add ${name}?`, `Stella will connect to ${server.url}. Only add servers that you trust.`, 'Add')) return false
      await call('add_server', { name, server })
      await write(`mcp.${name}`, Object.keys(keys).length ? JSON.stringify(keys) : null)
      return true
    },
    removeServer: async (name) => { await call('remove_server', { name }); await write(`mcp.${name}`, null) },
    askServer: async (name, message) => call('ask_server', { name, message, keys: await parsed(`mcp.${name}`) }),
  }
}
