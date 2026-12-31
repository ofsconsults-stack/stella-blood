import type { SkillHost, SkillInfo } from '../../contracts/skill.ts'
import { Agents } from '../../shared/agent/agents.ts'
import { pickSkills } from '../../shared/agent/pick.ts'
import { ModelQueue } from '../../shared/agent/queue.ts'
import { work, type Message, type Outcome, type Reply, type Step } from '../../shared/agent/work.ts'
import { skills } from '../skills/index.ts'
import type { Begun, Host, Model, ReplyEvent } from './host.ts'

/** What this version of the app can give to a skill. Skills that need more are not offered yet. */
const HAVE: SkillInfo['needs'] = ['agents']
export const available = skills.filter((skill) => skill.needs.every((need) => HAVE.includes(need)))

const AGENT = 'You are a background agent of Stella, a personal assistant. Work on the goal by yourself with your tools, one step at a time. The user can\'t answer questions. When you are done, write the result for the user, briefly and with the facts you found. If something failed, say so. Never make up a result.'
const CHAT_ROUNDS = 5
const AGENT_ROUNDS = 10

const notReady = (what: string) => () => { throw new Error(`This version of Stella has no ${what} for skills.`) }
const STOPPED: Reply = { thought: '', answer: '', calls: [], forgot: 0, done: { tokens: 0, seconds: 0, stopped: true, cutShort: false } }

interface Ask {
  chatId: number | null
  question: string
  model: Model
  thinkLonger: boolean
  /** Skills that the last reply used. */
  recent: string[]
  onBegin(begun: Begun): void
  /** The model starts to write, perhaps again after using a tool. */
  onRound(): void
  onEvent(event: ReplyEvent): void
  onSteps(steps: Step[]): void
}

export class Assistant {
  readonly agents: Agents
  #host: Host
  #queue: ModelQueue
  #skillHost: SkillHost
  #stopped = false

  constructor(host: Host) {
    this.#host = host
    this.#queue = new ModelQueue(() => host.stop())
    this.agents = new Agents(host, (goal, onStep, stopped) => this.#runAgent(goal, onStep, stopped), () => host.stop())
    this.#skillHost = {
      fetch: (url, init) => host.fetch(url, init),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      agents: { start: (goal) => this.agents.start(goal) },
      lan: { tcp: notReady('local network'), broadcast: notReady('local network') },
      secrets: { get: notReady('key store'), set: notReady('key store'), delete: notReady('key store') },
      store: { get: notReady('storage'), set: notReady('storage') },
    }
  }

  ask({ chatId, question, model, thinkLonger, recent, onBegin, onRound, onEvent, onSteps }: Ask): Promise<Outcome> {
    this.#stopped = false
    const stopped = () => this.#stopped
    return this.#queue.chat(async () => {
      const begun = await this.#host.begin(chatId, question)
      onBegin(begun)
      const outcome = await work({
        messages: begun.messages,
        skills: model.canUseTools ? pickSkills(question, available, recent) : [],
        host: this.#skillHost, rounds: CHAT_ROUNDS, stopped, onStep: onSteps,
        generate: async (messages, tools) => {
          if (stopped()) return STOPPED
          onRound()
          return this.#host.generate(messages, tools, thinkLonger, onEvent)
        },
      })
      await this.#host.finish(begun.turn, outcome)
      return outcome
    })
  }

  async stop() {
    this.#stopped = true
    await this.#host.stop()
  }

  #runAgent(goal: string, onStep: (steps: Step[]) => void, stopped: () => boolean): Promise<Outcome> {
    const messages: Message[] = [{ role: 'system', content: AGENT }, { role: 'user', content: goal }]
    return work({
      messages, host: this.#skillHost, rounds: AGENT_ROUNDS, onStep, stopped,
      // An agent that starts agents could go on for ever.
      skills: pickSkills(goal, available.filter((skill) => !skill.needs.includes('agents')), [], 4),
      generate: (all, tools) => this.#queue.agent(async () => (stopped() ? STOPPED : this.#host.generate(all, tools, false, () => {}))),
    })
  }
}
