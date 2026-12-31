import type { Done, Step } from '../../shared/agent/work.ts'
import { nativeHost, type AppHost, type Learned, type Memory, type Model, type SavedChat, type SavedTurn } from '../../shared/host.ts'

export type { Done, Learned, Memory, Model, SavedChat, SavedTurn, Step }

/** What the window asks of the Rust side: see src-tauri/src/main.rs and rust/app. */
export interface Host extends AppHost {
  /** Opens the last used model, if there is one. */
  start(): Promise<Model | null>
  /** Lets the user pick a file. Null if they changed their mind. */
  chooseModel(): Promise<Model | null>
  openLink(url: string): Promise<void>
}

export async function getHost(): Promise<Host> {
  // A plain browser has no Rust side. Development builds then get a pretend one, releases never do.
  if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) return (await import('./pretend-host.ts')).pretendHost
  const { invoke, Channel } = await import('@tauri-apps/api/core')
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  const { fetch } = await import('@tauri-apps/plugin-http')
  return {
    ...nativeHost((command, args, onEvent) => {
      const events = new Channel<never>()
      if (onEvent) events.onmessage = onEvent
      return invoke('call', { command: { command, ...args }, events })
    }),
    platform: 'desktop',
    start: () => invoke('start'),
    chooseModel: () => invoke('choose_model'),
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
