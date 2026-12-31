/** Sizes in bytes, times in seconds. */
export interface SystemInfo {
  system: string; processor: string; cores: number; processor_use: number; memory: number; memory_free: number; running_for: number
  disks: { name: string; size: number; free: number }[]
  /** Those that use the most memory. */
  programs: { name: string; memory: number }[]
}

/** A file that moves into the folder `kind`. */
export interface Move { name: string; kind: string }
export type FullFolder = 'downloads' | 'desktop'

/** What the app gives a skill. Skills have no other way to reach the network, the disk or secrets. */
export interface SkillHost {
  fetch(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<Response>
  lan: {
    /** Sends bytes to a device on the local network and returns its reply. */
    tcp(host: string, port: number, data: Uint8Array): Promise<Uint8Array>
    /** Broadcasts and collects replies for `ms` milliseconds. */
    broadcast(port: number, data: Uint8Array, ms: number): Promise<{ host: string; data: Uint8Array }[]>
  }
  /** The system's key store. */
  secrets: { get(key: string): Promise<string | undefined>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> }
  /** The skill's own part of the app's database. */
  store: { get<T>(key: string): Promise<T | undefined>; set<T>(key: string, value: T): Promise<void> }
  /** Stella's own folder. Paths are relative to it. */
  files: { list(): Promise<{ path: string; size: number; changed: number }[]>; read(path: string): Promise<Uint8Array>; write(path: string, bytes: Uint8Array): Promise<void>; delete(path: string): Promise<void>; /** The text of a PDF. */ pdf(path: string): Promise<string> }
  /** Reads any page of the public internet, without the user's cookies. */
  web: { read(url: string): Promise<{ url: string; kind: string; text: string }> }
  system: { info(): Promise<SystemInfo> }
  platform: 'desktop' | 'mobile'
  /** Hands an address to the app that the system has for it: a page, an e-mail, a message or a phone number. The user finishes it there. */
  open(address: string): Promise<void>
  /** The programs of a computer or the apps of a phone. The answers have their full names. */
  apps: { list(): Promise<string[]>; open(name: string): Promise<string>; /** Computers only. */ close(name: string): Promise<string> }
  /** Computers only. The user reads the command in a window of the system first. Null if they said no. */
  terminal: { run(command: string): Promise<{ code: number | null; output: string } | null> }
  /** Computers only. Sorts files into folders by their kind, or `back`. Returns those that moved. */
  folders: { plan(folder: FullFolder): Promise<Move[]>; sort(folder: FullFolder, moves: Move[], back: boolean): Promise<Move[]> }
  /** Phones only. */
  phone: { battery(): Promise<{ battery: number; charging: boolean }>; alarm(hour: number, minute: number, label: string): Promise<void>; timer(seconds: number, label: string): Promise<void>; torch(on: boolean): Promise<void>; settings(page: string): Promise<void> }
  /** Loudness and brightness in percent, or `up`, `down` and `mute`. False if the user has to do it on the page that opened. */
  control(what: 'volume' | 'brightness' | 'media', value: string): Promise<boolean>
  /** Computers only. Shows a message of the system. */
  notify(title: string, text: string): Promise<void>
  sleep(ms: number): Promise<void>
  /** Hands a goal to a new background agent. */
  agents: { start(goal: string): Promise<void> }
}

/** A failed skill says so. It never returns invented data. */
export type SkillResult = { ok: true; say: string; data?: unknown } | { ok: false; say: string }

export interface Parameter {
  type: 'string' | 'number' | 'boolean'
  description: string
  enum?: string[]
  /** Every parameter is required unless it says so here. */
  optional?: boolean
}

/** Tells the model about an operation that it may call by itself. */
export interface Tool {
  description: string
  parameters: Record<string, Parameter>
  /** For tools of MCP servers: their own JSON schema, instead of `parameters`. The server checks the arguments. */
  schema?: object
  /** What to ask the user before this runs. Nothing is asked if it returns undefined. */
  asks?(args: Record<string, unknown>): string | undefined
}

export interface Skill {
  name: string
  /** Keys are names of operations. The other operations are only for the app's own screens. */
  tools: Record<string, Tool>
  operations: Record<string, (host: SkillHost, args: Record<string, unknown>) => Promise<SkillResult>>
  /** An operation that runs every few minutes while the app is open, unless the skill is turned off. It must be quick if there is nothing to do. */
  background?: string
  /** It runs twice a minute instead. */
  often?: boolean
}

/** What SKILL.md says about a skill. `tools/skills.ts` collects these into an index. */
export interface SkillInfo {
  name: string
  description: string
  /** Words and phrases in a request that call for this skill. */
  keywords: string[]
  /** The only addresses that the skill may reach on the internet. */
  hosts: string[]
  /** Parts of the host besides `fetch` and `sleep`. */
  needs: ('lan' | 'secrets' | 'store' | 'agents' | 'files' | 'web' | 'system' | 'open' | 'apps' | 'terminal' | 'folders' | 'phone' | 'notify' | 'control')[]
  /** Skills with tools that a guide needs. */
  uses: string[]
  /** What to call the key that the user must enter, if the skill needs one. It is kept as `<name>.key`. */
  key?: string
  /** The folder it is in. */
  group: string
  /** Where the skill works. */
  platforms: ('desktop' | 'mobile')[]
}

/** A skill with code has `skill`. A guide has only instructions, which the model gets together with the request. */
export type IndexedSkill = SkillInfo & { skill?: Skill; guide?: string }
