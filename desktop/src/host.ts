import type { Done, Step } from '../../shared/agent/work.ts'
import { nativeHost, type AppHost, type Learned, type Memory, type Model, type SavedChat, type SavedTurn } from '../../shared/host.ts'

export type { Done, Learned, Memory, Model, SavedChat, SavedTurn, Step }
/** What the window asks of the Rust side: see src-tauri/src/main.rs and rust/app. */
export type Host = AppHost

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
  return {
    ...nativeHost((command, args, onEvent) => invoke('call', { command: { command, ...args }, events: channel(onEvent) })),
    platform: 'desktop',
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
