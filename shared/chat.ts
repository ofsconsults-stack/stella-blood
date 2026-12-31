import type { Assistant } from './assistant.ts'
import { withNames, type Attached } from './attach.ts'
import type { Done, Step } from './agent/work.ts'
import type { AppHost, Learned } from './host.ts'

export interface Turn {
  id: number
  question: string
  thought: string
  answer: string
  steps: Step[]
  forgot: number
  done?: Done
  error?: string
  learned: Learned[]
  /** From an earlier session that ended before the reply did. */
  lost?: boolean
}

export interface ChatState {
  /** Null until the first question is saved. */
  id: number | null
  turns: Turn[]
  busy: boolean
  attached: Attached[]
  /** Changes whenever the list of saved chats may have changed. */
  version: number
}

export const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The small line under a reply. */
export function footnote({ done, answer, forgot, lost }: Turn): string {
  if (lost) return 'This question was never answered.'
  if (!done) return ''
  const notes = []
  if (done.stopped) notes.push('Stopped')
  if (done.cutShort) notes.push('Cut short because it got too long')
  if (!done.stopped && !answer.trim()) notes.push('The model gave no answer')
  if (forgot > 0) notes.push('The start of this chat no longer fits in the model\'s memory')
  // The clock starts at the first visible text, so the speed of a short reply would be a guess.
  if (done.tokens >= 20 && done.seconds > 0) notes.push(`${((done.tokens - 1) / done.seconds).toFixed(1)} tokens per second`)
  return notes.join(' · ')
}

/** The chat on the screen. */
export class Chat {
  #assistant: Assistant
  #host: AppHost
  #state: ChatState = { id: null, turns: [], busy: false, attached: [], version: 0 }
  #listeners = new Set<() => void>()

  constructor(assistant: Assistant, host: AppHost) {
    this.#assistant = assistant
    this.#host = host
  }

  state = () => this.#state
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #show(change: Partial<ChatState>) {
    this.#state = { ...this.#state, ...change }
    for (const listener of this.#listeners) listener()
  }

  /** Starts an empty chat, unless a reply is being written. */
  clear = () => { if (!this.#state.busy) this.#show({ id: null, turns: [], attached: [] }) }

  attach = (one: Attached) => this.#show({ attached: [...this.#state.attached.filter(({ name }) => name !== one.name), one] })
  detach = (name: string) => this.#show({ attached: this.#state.attached.filter((one) => one.name !== name) })

  async open(id: number) {
    if (this.#state.busy) return
    const saved = await this.#host.turns(id)
    // A question may have been sent while the turns were read.
    if (!this.#state.busy) this.#show({ id, attached: [], turns: saved.map(({ done, ...turn }) => ({ ...turn, forgot: 0, learned: [], done: done ?? undefined, lost: !done })) })
  }

  /** Shows what came from another device. */
  async refresh() {
    this.#show({ version: this.#state.version + 1 })
    const { id } = this.#state
    if (id === null || this.#state.busy) return
    const saved = await this.#host.turns(id)
    if (this.#state.busy || this.#state.id !== id) return
    // It was deleted there.
    if (saved.length === 0) return this.clear()
    const known = new Map(this.#state.turns.map((turn) => [turn.id, turn]))
    this.#show({ turns: saved.map(({ done, ...turn }) => ({ forgot: 0, learned: [], ...known.get(turn.id), ...turn, done: done ?? undefined, lost: !done })) })
  }

  /** Takes back what a message taught Stella. */
  async undo(turn: number, { memory, replaced }: Learned) {
    await (replaced === null ? this.#host.forget(memory.id) : this.#host.editMemory(memory.id, replaced))
    this.#change(turn, ({ learned }) => ({ learned: learned.filter((l) => l.memory.id !== memory.id) }))
  }

  #change(id: number, update: (turn: Turn) => Partial<Turn>) {
    this.#show({ turns: this.#state.turns.map((turn) => (turn.id === id ? { ...turn, ...update(turn) } : turn)) })
  }

  /** Failures become part of the turn. */
  async send(question: string, thinkLonger: boolean) {
    if (this.#state.busy) return
    const { attached } = this.#state
    const recent = this.#state.turns.at(-1)?.steps.map((step) => step.skill) ?? []
    // Below zero, so that it can't be the id of a saved turn.
    const id = -Date.now()
    const change = (update: (turn: Turn) => Partial<Turn>) => this.#change(id, update)
    this.#show({ busy: true, turns: [...this.#state.turns, { id, question: withNames(question, attached), thought: '', answer: '', forgot: 0, steps: [], learned: [] }] })
    try {
      const outcome = await this.#assistant.ask({
        chatId: this.#state.id, question, attached, thinkLonger, recent,
        onBegin: (begun) => { this.#show({ id: begun.chat }); change(() => ({ learned: begun.learned })) },
        // What it wrote before using a tool was not the answer yet.
        onRound: () => change((turn) => ({ answer: '', thought: turn.thought && `${turn.thought.trimEnd()}\n\n` })),
        onEvent: ({ kind, text }) => change((turn) => ({ [kind]: turn[kind] + text })),
        onSteps: (steps) => change(() => ({ steps })),
      })
      change(() => ({ answer: outcome.answer, forgot: outcome.forgot, done: outcome.done }))
    } catch (error) {
      change(() => ({ error: textOf(error) }))
    } finally {
      this.#show({ busy: false, version: this.#state.version + 1 })
    }
  }
}

const DAY = 86_400_000
/** The heading of a chat in the list. */
export function dayOf(updated: number): string {
  const midnight = new Date().setHours(0, 0, 0, 0)
  if (updated >= midnight) return 'Today'
  if (updated >= midnight - DAY) return 'Yesterday'
  if (updated >= midnight - 7 * DAY) return 'Last 7 days'
  return 'Older'
}

export const IDEAS = ['Explain how a rainbow forms', 'What will the weather be tomorrow in ', 'Remember that I like short answers', 'Make a packing list for a weekend trip']
