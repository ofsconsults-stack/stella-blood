import type { Outcome, Step } from './work.ts'

export type AgentStatus = 'waiting' | 'working' | 'done' | 'failed' | 'stopped'

export interface AgentData {
  goal: string
  status: AgentStatus
  steps: Step[]
  /** The answer, or what went wrong. */
  result: string
  created: number
  /** Agents from before there were roles have none. */
  role?: string
  /** Minutes from one start to the next. */
  every?: number
  /** When it starts again, in milliseconds since 1970. */
  due?: number
  /** Another device does this: its id, or "any" until one is found. */
  device?: string
  deviceName?: string
  /** Tells an answer to this attempt from one to an earlier attempt. */
  held?: Held
  /** This was given by another device, which waits for the answer. */
  from?: { device: string; name: string; task: string; attempt: number; told: boolean }
}

export interface Order { goal: string; role?: string; every?: number; /** The id of a linked device, or "any". */ device?: string; from?: AgentData['from'] }

/** Made and read only by `rust/app`. */
export interface Held { device: string; until: number; attempt: number; state: number }

/** Other devices of the user. */
export interface Away {
  /** Null if no device can take it now, `here` if this one suits it best. */
  give(task: string, agent: AgentData): Promise<{ here: true } | { here?: false; device: string; name: string; held: Held } | null>
  accepts(held: Held, device: string, attempt: number): Promise<boolean>
  tell(device: string, task: string, attempt: number, ok: boolean, text: string): Promise<void>
}

export type Agent = AgentData & { id: number }

export interface AgentStore {
  agents(): Promise<{ id: number; data: AgentData }[]>
  saveAgent(id: number | null, data: AgentData): Promise<number>
  deleteAgent(id: number): Promise<void>
}

type Run = (agent: AgentData, onStep: (steps: Step[]) => void, stopped: () => boolean) => Promise<Outcome>

const active = (agent: Agent) => agent.status === 'waiting' || agent.status === 'working'

/** Background agents. They work one after the other, because they share one model. */
export class Agents {
  #store: AgentStore
  #run: Run
  #stopModel: () => Promise<void>
  #list: Agent[] = []
  #listeners = new Set<() => void>()
  #working: { id: number; stopped: boolean } | null = null
  #away: Away | null = null
  #visiting = false

  constructor(store: AgentStore, run: Run, stopModel: () => Promise<void>) {
    this.#store = store
    this.#run = run
    this.#stopModel = stopModel
  }

  /** The newest first. A new array after every change. */
  list = () => this.#list

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  #show(list: Agent[]) {
    this.#list = list
    for (const listener of this.#listeners) listener()
  }

  async #change(id: number, change: Partial<AgentData>) {
    const agent = this.#list.find((a) => a.id === id)
    if (!agent) return
    const { id: _, ...data } = { ...agent, ...change }
    this.#show(this.#list.map((a) => (a.id === id ? { ...data, id } : a)))
    await this.#store.saveAgent(id, data)
  }

  /** Reads the saved agents. Those that were cut off when the app closed don't start again by themselves. */
  async load() {
    this.#show((await this.#store.agents()).map(({ id, data }) => ({ ...data, id })))
    // What another device does goes on there.
    for (const agent of this.#list.filter((a) => active(a) && !a.device)) await this.#change(agent.id, { status: 'stopped', result: 'Stella was closed before this was done.' })
  }

  /** Turns the exchange of tasks with other devices on. */
  connect(away: Away) {
    this.#away = away
    void this.#visit()
  }

  /** An answer from another device. */
  async answered(device: string, task: string, attempt: number, ok: boolean, text: string) {
    const agent = this.#list.find((a) => String(a.id) === task && a.device === device && active(a))
    if (!agent?.held || !await this.#away?.accepts(agent.held, device, attempt)) return
    await this.#change(agent.id, { status: ok ? 'done' : 'failed', result: text, held: undefined })
  }

  /** Gives waiting tasks to other devices, and tells them what was done for them. */
  async #visit() {
    const away = this.#away
    if (!away || this.#visiting) return
    this.#visiting = true
    try {
      for (const agent of this.#list.filter((a) => a.device && active(a))) {
        const given = await away.give(String(agent.id), agent).catch(() => null)
        // The user may have stopped it in the meantime.
        if (!given || !this.#list.some((a) => a.id === agent.id && active(a))) continue
        await this.#change(agent.id, given.here ? { device: undefined, status: 'waiting' } : { device: given.device, deviceName: given.name, held: given.held, status: 'working' })
      }
      for (const { id, from, status, result } of this.#list.filter((a) => a.from && !a.from.told && !active(a))) {
        const told = await away.tell(from!.device, from!.task, from!.attempt, status === 'done', result).then(() => true, () => false)
        if (told) await this.#change(id, { from: { ...from!, told } })
      }
    } finally {
      this.#visiting = false
    }
    void this.#next()
  }

  async start({ goal, role, every, device, from }: Order): Promise<void> {
    if (!goal.trim()) throw new Error('An agent needs a goal.')
    const data: AgentData = { goal: goal.trim(), status: 'waiting', steps: [], result: '', created: Date.now(), ...(role && { role }), ...(every && { every, due: Date.now() + every * 60_000 }), ...(device && { device }), ...(from && { from }) }
    const id = await this.#store.saveAgent(null, data)
    this.#show([{ ...data, id }, ...this.#list])
    void this.#visit()
    void this.#next()
  }

  /** Starts the agents whose time has come. After a pause, such as a night with the app closed, each runs only once. */
  async tick(now = Date.now()) {
    for (const agent of this.#list) {
      if (!agent.every || !agent.due || agent.due > now || active(agent)) continue
      const missed = Math.floor((now - agent.due) / (agent.every * 60_000))
      await this.#change(agent.id, { status: 'waiting', steps: [], due: agent.due + (missed + 1) * agent.every * 60_000 })
    }
    void this.#visit()
    void this.#next()
  }

  async restart(id: number) {
    await this.#change(id, { status: 'waiting', steps: [], result: '' })
    void this.#visit()
    void this.#next()
  }

  async stop(id: number) {
    if (this.#working?.id === id) {
      this.#working.stopped = true
      await this.#stopModel()
    }
    // It doesn't start again by itself either. What it found before stays.
    const running = this.#list.some((a) => a.id === id && active(a))
    await this.#change(id, { ...(running && { status: 'stopped', result: 'You stopped this.' }), every: undefined, due: undefined, held: undefined })
    void this.#visit()
  }

  async remove(id: number) {
    if (this.#list.some((a) => a.id === id && active(a))) await this.stop(id)
    await this.#store.deleteAgent(id)
    this.#show(this.#list.filter((a) => a.id !== id))
  }

  async #next(): Promise<void> {
    if (this.#working) return
    const agent = this.#list.findLast((a) => a.status === 'waiting' && !a.device)
    if (!agent) return
    const token = { id: agent.id, stopped: false }
    this.#working = token
    try {
      await this.#change(agent.id, { status: 'working' })
      const { answer, steps, done } = await this.#run(agent, (now) => void this.#change(agent.id, { steps: now }), () => token.stopped)
      if (!token.stopped) {
        const ok = answer.trim() !== '' && !done.stopped
        await this.#change(agent.id, { status: ok ? 'done' : 'failed', steps, result: answer.trim() || 'The model gave no answer.' })
      }
    } catch (error) {
      if (!token.stopped) await this.#change(agent.id, { status: 'failed', result: error instanceof Error ? error.message : String(error) }).catch(() => {})
    } finally {
      this.#working = null
    }
    void this.#visit()
    void this.#next()
  }
}
