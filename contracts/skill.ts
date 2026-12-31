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
  sleep(ms: number): Promise<void>
}

/** A failed skill says so. It never returns invented data. */
export type SkillResult = { ok: true; say: string; data?: unknown } | { ok: false; say: string }

export interface Skill {
  name: string
  operations: Record<string, (host: SkillHost, args: Record<string, unknown>) => Promise<SkillResult>>
}
