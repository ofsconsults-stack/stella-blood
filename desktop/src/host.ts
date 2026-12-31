/** What the window asks of the Rust side: see src-tauri/src/chat.rs. */
export interface Model { name: string; context: number; canThinkLonger: boolean }
export interface SavedChat { id: number; title: string; updated: number }
export interface SavedTurn { id: number; question: string; thought: string; answer: string; done: Done | null }
export interface Memory { id: number; text: string }
export interface Learned { memory: Memory; replaced: string | null }
export type ReplyEvent =
  | { kind: 'chat'; id: number; title: string }
  | { kind: 'learned'; learned: Learned }
  | { kind: 'thought'; text: string }
  | { kind: 'answer'; text: string }
  | { kind: 'forgot'; messages: number }
export interface Done { tokens: number; seconds: number; stopped: boolean; cutShort: boolean }

export interface Host {
  /** Opens the last used model, if there is one. */
  start(): Promise<Model | null>
  /** Lets the user pick a file. Null if they changed their mind. */
  chooseModel(): Promise<Model | null>
  /** Without a chat, the question starts a new one. */
  send(chatId: number | null, question: string, thinkLonger: boolean, onEvent: (event: ReplyEvent) => void): Promise<Done>
  stop(): Promise<void>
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
  return {
    start: () => invoke('start'),
    chooseModel: () => invoke('choose_model'),
    send(chatId, question, thinkLonger, onEvent) {
      const events = new Channel<ReplyEvent>()
      events.onmessage = onEvent
      return invoke('send', { chatId, question, thinkLonger, events })
    },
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
