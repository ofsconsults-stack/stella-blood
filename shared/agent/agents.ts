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
}

export interface Order { goal: string; role?: string; every?: number }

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
    for (const agent of this.#list.filter(active)) await this.#change(agent.id, { status: 'stopped', result: 'Stella was closed before this was done.' })
  }

  async start({ goal, role, every }: Order): Promise<void> {
    if (!goal.trim()) throw new Error('An agent needs a goal.')
    const data: AgentData = { goal: goal.trim(), status: 'waiting', steps: [], result: '', created: Date.now(), ...(role && { role }), ...(every && { every, due: Date.now() + every * 60_000 }) }
    const id = await this.#store.saveAgent(null, data)
    this.#show([{ ...data, id }, ...this.#list])
    void this.#next()
  }

  /** Starts the agents whose time has come. After a pause, such as a night with the app closed, each runs only once. */
  async tick(now = Date.now()) {
    for (const agent of this.#list) {
      if (!agent.every || !agent.due || agent.due > now || active(agent)) continue
      const missed = Math.floor((now - agent.due) / (agent.every * 60_000))
      await this.#change(agent.id, { status: 'waiting', steps: [], due: agent.due + (missed + 1) * agent.every * 60_000 })
    }
    void this.#next()
  }

  async restart(id: number) {
    await this.#change(id, { status: 'waiting', steps: [], result: '' })
    void this.#next()
  }

  async stop(id: number) {
    if (this.#working?.id === id) {
      this.#working.stopped = true
      await this.#stopModel()
    }
    // It doesn't start again by itself either. What it found before stays.
    const running = this.#list.some((a) => a.id === id && active(a))
    await this.#change(id, { ...(running && { status: 'stopped', result: 'You stopped this.' }), every: undefined, due: undefined })
  }

  async remove(id: number) {
    if (this.#list.some((a) => a.id === id && active(a))) await this.stop(id)
    await this.#store.deleteAgent(id)
    this.#show(this.#list.filter((a) => a.id !== id))
  }

  async #next(): Promise<void> {
    if (this.#working) return
    const agent = this.#list.findLast((a) => a.status === 'waiting')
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
    void this.#next()
  }
}
