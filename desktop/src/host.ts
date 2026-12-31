/** What the window asks of the Rust side: see src-tauri/src/chat.rs. */
export interface Model { name: string; context: number; canThinkLonger: boolean }
export interface Message { role: 'system' | 'user' | 'assistant'; content: string }
export type ReplyEvent =
  | { kind: 'thought'; text: string }
  | { kind: 'answer'; text: string }
  | { kind: 'forgot'; messages: number }
export interface Done { tokens: number; seconds: number; stopped: boolean; cutShort: boolean }

export interface Host {
  /** Opens the last used model, if there is one. */
  start(): Promise<Model | null>
  /** Lets the user pick a file. Null if they changed their mind. */
  chooseModel(): Promise<Model | null>
  send(messages: Message[], thinkLonger: boolean, onEvent: (event: ReplyEvent) => void): Promise<Done>
  stop(): Promise<void>
  openLink(url: string): Promise<void>
}

export async function getHost(): Promise<Host> {
  // A plain browser has no Rust side. Development builds then get a pretend one, releases never do.
  if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) return (await import('./pretend-host.ts')).pretendHost
  const { invoke, Channel } = await import('@tauri-apps/api/core')
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  return {
    start: () => invoke('start'),
    chooseModel: () => invoke('choose_model'),
    send(messages, thinkLonger, onEvent) {
      const events = new Channel<ReplyEvent>()
      events.onmessage = onEvent
      return invoke('send', { messages, thinkLonger, events })
    },
    stop: () => invoke('stop'),
    openLink: (url) => openUrl(url),
  }
}
