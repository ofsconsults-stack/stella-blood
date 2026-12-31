import type { Done, Step } from '../../shared/agent/work.ts'
import { nativeHost, NOT_A_PHONE, type AppHost, type Call, type Learned, type Memory, type Model, type SavedChat, type SavedTurn } from '../../shared/host.ts'

export type { Done, Learned, Memory, Model, SavedChat, SavedTurn, Step }
/** What the window asks of the Rust side: see src-tauri/src/main.rs and rust/app. */
export type Host = AppHost

/** For all languages but English, with a voice of the system. */
function systemVoice(text: string, language: string, onReady: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const voice = globalThis.speechSynthesis?.getVoices().find(({ lang }) => lang.split(/[-_]/)[0] === language)
    if (!voice) return reject(new Error('This computer has no voice for this language, so Stella only writes. You can add one in the settings of the system.'))
    const speech = new SpeechSynthesisUtterance(text)
    speech.voice = voice
    speech.lang = voice.lang
    speech.onend = () => resolve()
    speech.onerror = ({ error }) => (error === 'canceled' || error === 'interrupted' ? resolve() : reject(new Error(`The voice of the system failed: ${error}.`)))
    speechSynthesis.speak(speech)
    onReady()
  })
}

export async function getHost(): Promise<Host> {
  // A plain browser has no Rust side. Development builds then get a pretend one, releases never do.
  if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) return (await import('../../shared/pretend-host.ts')).pretendHost
  const { invoke, Channel } = await import('@tauri-apps/api/core')
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  const { fetch } = await import('@tauri-apps/plugin-http')
  const channel = (onEvent?: (event: never) => void) => {
    const events = new Channel<never>()
    if (onEvent) events.onmessage = onEvent
    return events
  }
  const call: Call = (command, args, onEvent) => invoke('call', { command: { command, ...args }, events: channel(onEvent) })
  // Some systems only list their voices after they were asked once.
  globalThis.speechSynthesis?.getVoices()
  return {
    ...nativeHost(call),
    listen: (language, interrupt, onEvent) => call('listen', { language, interrupt }, onEvent),
    say: (text, language, onReady) => (language === 'en' ? call('say', { text }, onReady) : systemVoice(text, language, onReady)),
    hush: async () => { globalThis.speechSynthesis?.cancel(); await call('hush') },
    platform: 'desktop',
    deviceName: async () => (await call<{ name: string }>('link')).name,
    // Computers are mostly plugged in, and the system tells a window nothing about it.
    power: async () => ({ battery: 100, charging: true }),
    device: {
      ...NOT_A_PHONE,
      apps: { list: () => invoke('programs'), open: (name) => invoke('open_program', { name }), close: (name) => invoke('close_program', { name }) },
      control: (what, value) => invoke('control', { what, value }),
      terminal: { run: (command) => invoke('run_command', { command }) },
      folders: { plan: (folder) => invoke('plan_folder', { folder }), sort: (folder, moves, back) => invoke('sort_folder', { folder, moves, back }) },
      notify: (title, text) => invoke('notify', { title, text }),
    },
    start: () => invoke('start'),
    chooseModel: () => invoke('choose_model'),
    connectCloud: (provider, access) => invoke('connect_cloud', { provider, access }),
    disconnectCloud: (provider) => invoke('disconnect_cloud', { provider }),
    cloudModels: (provider) => invoke('cloud_models', { provider }),
    cloudGenerate: (question, onEvent) => invoke('cloud_generate', { question, events: channel(onEvent) }),
    openLink: (url) => openUrl(url),
    // A redirect could lead to an address that no skill declared.
    fetch: (url, init) => fetch(url, { ...init, maxRedirections: 0, connectTimeout: 15_000, signal: AbortSignal.timeout(30_000) }),
    secret: (key) => invoke('secret', { key }),
    setSecret: (key, value) => invoke('set_secret', { key, value }),
    addServer: (name, server, keys) => invoke('add_server', { name, server, keys }),
    removeServer: (name) => invoke('remove_server', { name }),
    askServer: (name, message) => invoke('ask_server', { name, message }),
  }
}
