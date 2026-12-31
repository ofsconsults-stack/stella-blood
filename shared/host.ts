import type { SkillHost, SystemInfo } from '../contracts/skill.ts'
import type { AgentStore, Held } from './agent/agents.ts'
import type { Done, Message, Reply, Step } from './agent/work.ts'
import type { ServerAddress } from './mcp/client.ts'

export interface Learned { memory: { id: number; text: string }; replaced: string | null }
export interface Begun { chat: number; turn: number; learned: Learned[]; messages: Message[] }
export interface ReplyEvent { kind: 'thought' | 'answer'; text: string }
/** A local model in memory. */
export interface Model { id: string; name: string; context: number; canThinkLonger: boolean; canUseTools: boolean; canSeePictures?: boolean }
/** `own` is a file in Stella's own folder, `partial` a download that has not ended. */
export interface LocalModel { id: string; name: string; size: number; own: boolean; partial: boolean }
export interface CloudModel { id: string; name: string; context: number; canThinkLonger: boolean; canUseTools: boolean; canSeePictures?: boolean; free: boolean }
export interface CloudQuestion { provider: string; model: string; messages: Message[]; tools: object[]; thinkLonger: boolean }
export interface SavedChat { id: number; title: string; updated: number }
export interface SavedTurn { id: number; question: string; thought: string; answer: string; steps: Step[]; done: Done | null }
export interface Memory { id: number; text: string }
export interface AddedServer { name: string; server: ServerAddress }
/** `size` is what is still to be downloaded, and 0 if voice is ready in this language. */
export interface VoiceLanguage { code: string; name: string; size: number }
/** `words` may still change, `heard` is final. `more`: the user goes on before Stella has answered. */
export type VoiceEvent = { kind: 'ready' | 'listening' | 'more' | 'interrupted' } | { kind: 'words' | 'heard'; text: string }

/** What two devices exchange. One bit each, the same as in core/link.blood. */
export const SHARE = { memory: 1, chats: 2, files: 4, tasks: 8 }
export interface LinkedDevice { id: string; name: string; share: number; theirs: number; online: boolean }
/** `address` is for the other device, if it can't find this one by itself. */
export interface LinkInfo { on: boolean; name: string; code: string | null; address: string | null; devices: LinkedDevice[] }
export type LinkEvent =
  | { kind: 'changed'; problem?: string } | { kind: 'linked'; id: string; name: string } | { kind: 'records'; memories: boolean; chats: boolean }
  | { kind: 'task'; device: string; name: string; task: string; attempt: number; goal: string; role: string | null }
  | { kind: 'result'; device: string; task: string; attempt: number; ok: boolean; text: string }
  | { kind: 'text'; name: string; text: string } | { kind: 'file'; name: string; path: string }
/** `battery` in percent. */
export interface Able { ready: boolean; running: number; battery: number; charging: boolean }

/** The link between the user's own devices, in `rust/app/src/link.rs`. */
export interface LinkHost {
  link(): Promise<LinkInfo>
  /** Runs until `linkOff`. */
  linkOn(name: string, onEvent: (event: LinkEvent) => void): Promise<void>
  linkOff(): Promise<void>
  /** Shows a code that links one device within two minutes, or takes it away. */
  linkCode(on: boolean): Promise<{ code: string; seconds: number } | null>
  linkJoin(code: string, address: string | null): Promise<{ id: string; name: string }>
  linkShare(id: string, share: number): Promise<void>
  unlink(id: string): Promise<void>
  linkSync(): Promise<void>
  linkAble(able: Able): Promise<void>
  linkText(id: string, text: string): Promise<void>
  /** Sends a file of Stella's own folder. */
  linkFile(id: string, path: string): Promise<void>
  /** Without a device, the one that suits it best. */
  linkTask(task: string, goal: string, role: string | null, device: string | null, held: Held | null): Promise<{ here: true } | { here?: false; device: string; name: string; held: Held } | null>
  linkFinish(held: Held, id: string, attempt: number): Promise<boolean>
  linkResult(id: string, task: string, attempt: number, ok: boolean, text: string): Promise<void>
}

/** What an app gives to the parts that all apps share. */
/** What only some systems can do. The others say so. */
export type DeviceHost = Pick<SkillHost, 'apps' | 'terminal' | 'folders' | 'phone' | 'notify' | 'control'>
const missing = (where: string) => async (): Promise<never> => { throw new Error(`Only Stella on a ${where} can do this.`) }
export const NOT_A_PHONE: Pick<DeviceHost, 'phone'> = { phone: { battery: missing('phone'), alarm: missing('phone'), timer: missing('phone'), torch: missing('phone'), settings: missing('phone') } }
export const NOT_A_COMPUTER: Omit<DeviceHost, 'phone' | 'apps' | 'control'> = { terminal: { run: missing('computer') }, folders: { plan: missing('computer'), sort: missing('computer') }, notify: missing('computer') }

export interface AppHost extends AgentStore, LinkHost {
  readonly device: DeviceHost
  readPdf(path: string): Promise<string>
  /** The text of a PDF that the user attached. */
  pdfText(bytes: Uint8Array): Promise<string>
  /** Phones only: lets the user pick a file or a picture, which comes as a small JPEG. Null if they changed their mind. */
  pickFile?(kind: 'picture' | 'file'): Promise<{ name: string; picture?: string; bytes?: Uint8Array } | null>
  /** What this device is called, until the user gives it another name. */
  deviceName(): Promise<string>
  power(): Promise<{ battery: number; charging: boolean }>
  /** Phones can't start programs, so they only use MCP servers with an address. */
  platform: 'desktop' | 'mobile'
  /** Saves a question. Without a chat, it starts a new one. */
  begin(chatId: number | null, question: string): Promise<Begun>
  /** Writes one reply, which may call tools. */
  generate(messages: Message[], tools: object[], thinkLonger: boolean, onEvent: (event: ReplyEvent) => void): Promise<Reply>
  /** Saves the reply to a question. */
  finish(turn: number, reply: { thought: string; answer: string; steps: Step[]; done: Done }): Promise<void>
  stop(): Promise<void>
  /** Opens a model that was given when Stella was started. */
  start(): Promise<Model | null>
  /** Opens the model that was used last. */
  openLast(): Promise<Model | null>
  /** Lets the user pick a file and opens it. Null if they changed their mind. */
  chooseModel(): Promise<Model | null>
  models(): Promise<LocalModel[]>
  openModel(id: string): Promise<Model>
  closeModel(): Promise<void>
  deleteModel(id: string): Promise<void>
  /** False if it was stopped before the end. */
  download(name: string, url: string, sha256: string, onProgress: (progress: { done: number; total: number }) => void): Promise<boolean>
  stopDownload(name: string): Promise<void>
  voiceLanguages(): Promise<VoiceLanguage[]>
  /** Goes on where it ended, as with models. Its name for `stopDownload` is "voice". */
  downloadVoice(language: string, onProgress: (progress: { done: number; total: number }) => void): Promise<boolean>
  deleteVoice(): Promise<void>
  /** Holds a conversation until `stopListening`. `interrupt`: also listen while Stella speaks. */
  listen(language: string, interrupt: boolean, onEvent: (event: VoiceEvent) => void): Promise<void>
  stopListening(): Promise<void>
  /** Stella starts or ends speaking. */
  speaking(starts: boolean): Promise<void>
  /** Ends when it was heard. `onReady`: the next sentence may follow. */
  say(text: string, language: string, onReady: () => void): Promise<void>
  /** Stops speaking and forgets what was still to be said. */
  hush(): Promise<void>
  /** Checks a key and saves it where no skill and no page can read it. Returns the provider's models. */
  connectCloud(provider: string, access: { key: string; address: string }): Promise<CloudModel[]>
  disconnectCloud(provider: string): Promise<void>
  cloudModels(provider: string): Promise<CloudModel[]>
  cloudGenerate(question: CloudQuestion, onEvent: (event: ReplyEvent) => void): Promise<Reply>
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
  /** Reaches only the addresses that skills have declared. */
  fetch(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<Response>
  /** Null if there is none. */
  setting(scope: string, key: string): Promise<unknown>
  setSetting(scope: string, key: string, value: unknown): Promise<void>
  secret(key: string): Promise<string | null>
  setSecret(key: string, value: string | null): Promise<void>
  files(): Promise<{ path: string; size: number; changed: number }[]>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, bytes: Uint8Array): Promise<void>
  deleteFile(path: string): Promise<void>
  systemInfo(): Promise<SystemInfo>
  lanTcp(host: string, port: number, data: Uint8Array): Promise<Uint8Array>
  lanBroadcast(port: number, data: Uint8Array, ms: number): Promise<{ host: string; data: Uint8Array }[]>
  readPage(url: string): Promise<{ url: string; kind: string; text: string }>
  servers(): Promise<AddedServer[]>
  /** Asks the user in a window of the system. False if they said no. */
  addServer(name: string, server: ServerAddress, keys: Record<string, string>): Promise<boolean>
  removeServer(name: string): Promise<void>
  askServer(name: string, message: object): Promise<unknown>
}

/** Sends a command to `rust/app`. `onEvent` gets the parts of a reply while it is written. */
export type Call = <T>(command: string, args?: object, onEvent?: (event: never) => void) => Promise<T>

export function toBase64(bytes: Uint8Array): string {
  let text = ''
  // More arguments than this don't fit in one call.
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
export function fromBase64(text: string): Uint8Array {
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

/** What `rust/app` does in the same way on every device. */
export function nativeHost(call: Call): Omit<AppHost, 'platform' | 'deviceName' | 'power' | 'device' | 'listen' | 'say' | 'hush' | 'start' | 'chooseModel' | 'connectCloud' | 'disconnectCloud' | 'cloudModels' | 'cloudGenerate' | 'openLink' | 'fetch' | 'secret' | 'setSecret' | 'addServer' | 'removeServer' | 'askServer'> {
  return {
    begin: (chatId, question) => call('begin', { chatId, question }),
    generate: (messages, tools, thinkLonger, onEvent) => call('generate', { messages, tools, thinkLonger }, onEvent),
    finish: (turn, { thought, answer, steps, done }) => call('finish', { turn, thought, answer, steps, done }),
    stop: () => call('stop'),
    openLast: () => call('open_last'),
    models: () => call('models'),
    openModel: (id) => call('open_model', { id }),
    closeModel: () => call('close_model'),
    deleteModel: (id) => call('delete_model', { id }),
    download: (name, url, sha256, onProgress) => call('download', { name, url, sha256 }, onProgress),
    stopDownload: (name) => call('stop_download', { name }),
    voiceLanguages: () => call('voice_languages'),
    downloadVoice: (language, onProgress) => call('download_voice', { language }, onProgress),
    deleteVoice: () => call('delete_voice'),
    stopListening: () => call('stop_listening'),
    speaking: (starts) => call('speaking', { starts }),
    chats: (search) => call('chats', { search }),
    turns: (id) => call('turns', { id }),
    renameChat: (id, title) => call('rename_chat', { id, title }),
    deleteChat: (id) => call('delete_chat', { id }),
    memories: () => call('memories'),
    addMemory: (text) => call('add_memory', { text }),
    editMemory: (id, text) => call('edit_memory', { id, text }),
    forget: (id) => call('forget', { id }),
    agents: () => call('agents'),
    saveAgent: (id, data) => call('save_agent', { id, data }),
    deleteAgent: (id) => call('delete_agent', { id }),
    setting: (scope, key) => call('setting', { scope, key }),
    setSetting: (scope, key, value) => call('set_setting', { scope, key, value }),
    files: () => call('files'),
    readFile: async (path) => fromBase64(await call<string>('read_file', { path })),
    writeFile: (path, bytes) => call('write_file', { path, bytes: toBase64(bytes) }),
    deleteFile: (path) => call('delete_file', { path }),
    systemInfo: () => call('system_info'),
    lanTcp: async (host, port, data) => fromBase64(await call<string>('lan_tcp', { host, port, data: toBase64(data) })),
    lanBroadcast: async (port, data, ms) => (await call<{ host: string; data: string }[]>('lan_broadcast', { port, data: toBase64(data), ms })).map((reply) => ({ ...reply, data: fromBase64(reply.data) })),
    readPage: (url) => call('read_page', { url }),
    servers: () => call('servers'),
    readPdf: (path) => call('read_pdf', { path }),
    pdfText: (bytes) => call('pdf_text', { bytes: toBase64(bytes) }),
    link: () => call('link'),
    linkOn: (name, onEvent) => call('link_on', { name }, onEvent),
    linkOff: () => call('link_off'),
    linkCode: (on) => call('link_code', { on }),
    linkJoin: (code, address) => call('link_join', { code, address }),
    linkShare: (id, share) => call('link_share', { id, share }),
    unlink: (id) => call('unlink', { id }),
    linkSync: () => call('link_sync'),
    linkAble: (able) => call('link_able', { able }),
    linkText: (id, text) => call('link_text', { id, text }),
    linkFile: (id, path) => call('link_file', { id, path }),
    linkTask: (task, goal, role, device, held) => call('link_task', { task, goal, role, device, held }),
    linkFinish: (held, id, attempt) => call('link_finish', { held, id, attempt }),
    linkResult: (id, task, attempt, ok, text) => call('link_result', { id, task, attempt, ok, text }),
  }
}
