import type { SystemInfo } from '../../contracts/skill.ts'
import type { Done, Step } from '../../shared/agent/work.ts'
import type { AppHost, Learned, ReplyEvent } from '../../shared/host.ts'

export type { Done, Learned, Step }

/** What the window asks of the Rust side: see src-tauri/src/chat.rs and device.rs. */
export interface Model { name: string; context: number; canThinkLonger: boolean; canUseTools: boolean }
export interface SavedChat { id: number; title: string; updated: number }
export interface SavedTurn { id: number; question: string; thought: string; answer: string; steps: Step[]; done: Done | null }
export interface Memory { id: number; text: string }

export interface Host extends AppHost {
  /** Opens the last used model, if there is one. */
  start(): Promise<Model | null>
  /** Lets the user pick a file. Null if they changed their mind. */
  chooseModel(): Promise<Model | null>
  openLink(url: string): Promise<void>
  chats(search: string): Promise<SavedChat[]>
  turns(chatId: number): Promise<SavedTurn[]>
  renameChat(id: number, title: string): Promise<void>
  deleteChat(id: number): Promise<void>
  memories(): Promise<Memory[]>
  /** Null if Stella knew this already. */
  addMemory(text: string): Promise<Learned | null>
  editMemory(id: number, text: string): Promise<void>
  forget(id: number): Promise<void>
}

export async function getHost(): Promise<Host> {
  // A plain browser has no Rust side. Development builds then get a pretend one, releases never do.
  if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) return (await import('./pretend-host.ts')).pretendHost
  const { invoke, Channel } = await import('@tauri-apps/api/core')
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  const { fetch } = await import('@tauri-apps/plugin-http')
  return {
    platform: 'desktop',
    start: () => invoke('start'),
    chooseModel: () => invoke('choose_model'),
    begin: (chatId, question) => invoke('begin', { chatId, question }),
    generate(messages, tools, thinkLonger, onEvent) {
      const events = new Channel<ReplyEvent>()
      events.onmessage = onEvent
      return invoke('generate', { messages, tools, thinkLonger, events })
    },
    finish: (turn, { thought, answer, steps, done }) => invoke('finish', { turn, thought, answer, steps, done }),
    // A redirect could lead to an address that no skill declared.
    fetch: (url, init) => fetch(url, { ...init, maxRedirections: 0, connectTimeout: 15_000, signal: AbortSignal.timeout(30_000) }),
    setting: (scope, key) => invoke('setting', { scope, key }),
    setSetting: (scope, key, value) => invoke('set_setting', { scope, key, value }),
    secret: (key) => invoke('secret', { key }),
    setSecret: (key, value) => invoke('set_secret', { key, value }),
    files: () => invoke('files'),
    readFile: async (path) => new Uint8Array(await invoke<ArrayBuffer>('read_file', { path })),
    writeFile: (path, bytes) => invoke('write_file', { path, bytes: Array.from(bytes) }),
    deleteFile: (path) => invoke('delete_file', { path }),
    systemInfo: () => invoke<SystemInfo>('system_info'),
    lanTcp: async (host, port, data) => Uint8Array.from(await invoke<number[]>('lan_tcp', { host, port, data: Array.from(data) })),
    lanBroadcast: async (port, data, ms) => (await invoke<{ host: string; data: number[] }[]>('lan_broadcast', { port, data: Array.from(data), ms })).map((reply) => ({ ...reply, data: Uint8Array.from(reply.data) })),
    readPage: (url) => invoke('read_page', { url }),
    servers: () => invoke('servers'),
    addServer: (name, server, keys) => invoke('add_server', { name, server, keys }),
    removeServer: (name) => invoke('remove_server', { name }),
    askServer: (name, message) => invoke('ask_server', { name, message }),
    agents: () => invoke('agents'),
    saveAgent: (id, data) => invoke('save_agent', { id, data }),
    deleteAgent: (id) => invoke('delete_agent', { id }),
    stop: () => invoke('stop'),
    openLink: (url) => openUrl(url),
    chats: (search) => invoke('chats', { search }),
    turns: (id) => invoke('turns', { id }),
    renameChat: (id, title) => invoke('rename_chat', { id, title }),
    deleteChat: (id) => invoke('delete_chat', { id }),
    memories: () => invoke('memories'),
    addMemory: (text) => invoke('add_memory', { text }),
    editMemory: (id, text) => invoke('edit_memory', { id, text }),
    forget: (id) => invoke('forget', { id }),
  }
}
