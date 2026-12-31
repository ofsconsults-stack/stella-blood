import type { IndexedSkill, SkillHost, SkillResult } from '../contracts/skill.ts'
import type { Taught } from '../skills/agents/teach/skill.ts'
import { Agents, type AgentData } from './agent/agents.ts'
import { pickSkills } from './agent/pick.ts'
import { ModelQueue } from './agent/queue.ts'
import { roles, TEAM, type Role } from './agent/roles.ts'
import { teamwork } from './agent/team.ts'
import { work, type Message, type Outcome, type Reply, type Step } from './agent/work.ts'
import { textsOf, withNames, type Attached } from './attach.ts'
import type { AppHost, Begun, ReplyEvent } from './host.ts'
import { Hub } from './hub.ts'
import { Models } from './models/models.ts'

const AGENT = 'You are a background agent of Stella, a personal assistant. Work on the goal by yourself with your tools, one step at a time. The user can\'t answer questions. When you are done, write the result for the user, briefly and with the facts you found. If something failed, say so. Never make up a result.'
const CHAT_ROUNDS = 5
const AGENT_ROUNDS = 10
const BACKGROUND_EVERY = 5 * 60_000

const STOPPED: Reply = { thought: '', answer: '', calls: [], forgot: 0, done: { tokens: 0, seconds: 0, stopped: true, cutShort: false } }

interface Ask {
  chatId: number | null
  question: string
  attached: Attached[]
  thinkLonger: boolean
  /** Skills that the last reply used. */
  recent: string[]
  onBegin(begun: Begun): void
  /** The model starts to write, perhaps again after using a tool. */
  onRound(): void
  onEvent(event: ReplyEvent): void
  onSteps(steps: Step[]): void
}

type By = 'chat' | 'agent'
/** Something that Stella may only do if the user agrees. */
export interface Approval { id: number; tool: string; question: string; by: By }
type Open = Approval & { answer(yes: boolean): void }

export class Assistant {
  readonly agents: Agents
  readonly hub: Hub
  readonly models: Models
  #host: AppHost
  #queue: ModelQueue
  #stopped = false
  #approvals: Open[] = []
  #listeners = new Set<() => void>()
  #lastId = 0
  #background = 0

  constructor(host: AppHost, skills: IndexedSkill[]) {
    this.#host = host
    this.hub = new Hub(host, skills)
    this.#queue = new ModelQueue(() => host.stop())
    this.models = new Models(host, (job) => this.#queue.chat(job))
    this.agents = new Agents(host, (agent, onStep, stopped) => this.#runAgent(agent, onStep, stopped), async () => {
      this.#refuse('agent')
      await this.#queue.stopAgent()
    })
  }

  async load() {
    // A broken plugin or server must not hide the agents.
    const results = await Promise.allSettled([this.hub.load(), this.agents.load(), this.models.load()])
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
  }

  /** A new array after every change. The first one is asked first. */
  approvals = (): Approval[] => this.#approvals
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #showApprovals(list: Open[]) {
    this.#approvals = list
    for (const listener of this.#listeners) listener()
  }

  #approve(by: By, tool: string, question: string): Promise<boolean> {
    if (this.hub.state().allowed.includes(tool)) return Promise.resolve(true)
    return new Promise((answer) => this.#showApprovals([...this.#approvals, { id: ++this.#lastId, tool, question, by, answer }]))
  }

  async decide(id: number, yes: boolean, always = false) {
    const approval = this.#approvals.find((a) => a.id === id)
    if (!approval) return
    this.#showApprovals(this.#approvals.filter((a) => a !== approval))
    approval.answer(yes)
    if (yes && always) await this.hub.allow(approval.tool)
  }

  #refuse(by: By) {
    for (const { id } of this.#approvals.filter((a) => a.by === by)) void this.decide(id, false)
  }

  /** Every skill has its own storage and its own secrets. */
  hostFor = (skill: string): SkillHost => {
    const host = this.#host
    const own = (key: string) => {
      if (!key.startsWith(`${skill}.`)) throw new Error(`${skill} asked for a key that isn't its own.`)
      return key
    }
    return {
      fetch: (url, init) => host.fetch(url, init),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      agents: { start: (goal) => this.agents.start({ goal }) },
      lan: { tcp: (address, port, data) => host.lanTcp(address, port, data), broadcast: (port, data, ms) => host.lanBroadcast(port, data, ms) },
      secrets: { get: async (key) => (await host.secret(own(key))) ?? undefined, set: async (key, value) => host.setSecret(own(key), value), delete: async (key) => host.setSecret(own(key), null) },
      store: { get: async <T>(key: string) => ((await host.setting(`skill.${skill}`, key)) ?? undefined) as T | undefined, set: (key, value) => host.setSetting(`skill.${skill}`, key, value) },
      files: { list: () => host.files(), read: (path) => host.readFile(path), write: (path, bytes) => host.writeFile(path, bytes), delete: (path) => host.deleteFile(path), pdf: (path) => host.readPdf(path) },
      web: { read: (url) => host.readPage(url) },
      system: { info: () => host.systemInfo() },
      platform: host.platform,
      open: async (address) => {
        if (!/^(https|mailto|sms|tel):/.test(address)) throw new Error('Only pages, e-mails, messages and phone numbers can be opened.')
        await host.openLink(address)
      },
      ...host.device,
    }
  }

  /** The skills that are on, and what the user has taught Stella. */
  async #skills(): Promise<IndexedSkill[]> {
    const skills = this.hub.skills()
    if (!skills.some(({ name }) => name === 'teach')) return skills
    const taught = (await this.#host.setting('skill.teach', 'guides') as Taught[] | null) ?? []
    return [...skills, ...taught.map(({ name, words, steps }): IndexedSkill => ({ name: `taught: ${name}`, description: name, keywords: words, hosts: [], needs: [], uses: [], group: 'agents', platforms: ['desktop', 'mobile'], guide: steps }))]
  }

  /** For screens that belong to a skill, such as connecting a lamp. */
  run(skill: string, operation: string, args: Record<string, unknown> = {}): Promise<SkillResult> {
    return this.hub.all().find((s) => s.name === skill)!.skill!.operations[operation]!(this.hostFor(skill), args)
  }

  /** Runs what is due. The app calls this twice a minute while it is open. */
  async tick(now = Date.now()) {
    if (this.models.current() && !this.models.state().opening) await this.agents.tick(now)
    const all = now - this.#background >= BACKGROUND_EVERY
    if (all) this.#background = now
    for (const { name, skill } of this.hub.skills()) {
      if (skill?.background && (all || skill.often)) await skill.operations[skill.background]!(this.hostFor(name), {})
    }
  }

  ask({ chatId, question, attached, thinkLonger, recent, onBegin, onRound, onEvent, onSteps }: Ask): Promise<Outcome> {
    this.#stopped = false
    const stopped = () => this.#stopped
    return this.#queue.chat(async () => {
      const model = this.models.current()
      if (!model) throw new Error('Choose a model first.')
      const pictures = attached.flatMap(({ picture }) => picture ?? [])
      if (pictures.length > 0 && !model.canSeePictures) throw new Error(`${model.name} can't see pictures. Choose a cloud model that can, or remove the picture.`)
      const begun = await this.#host.begin(chatId, withNames(question, attached))
      onBegin(begun)
      const outcome = await work({
        messages: begun.messages.map((message, i, all) => (i < all.length - 1 || attached.length === 0 ? message
          : { ...message, content: [textsOf(attached, model.context), question].filter(Boolean).join('\n\n'), ...(pictures.length > 0 && { pictures }) })),
        // A guide helps every model, also those that can't use tools.
        // Words like "this file" mean what is attached, not Stella's own folder.
        skills: pickSkills(question, await this.#skills(), recent).filter((skill) => (model.canUseTools || skill.guide) && !(attached.some(({ text }) => text) && skill.name === 'files' && !/\b(save|write|create|make|export)\b/i.test(question))),
        hostFor: this.hostFor, approve: (tool, text) => this.#approve('chat', tool, text), rounds: CHAT_ROUNDS, stopped, onStep: onSteps,
        generate: async (messages, tools) => {
          if (stopped()) return STOPPED
          onRound()
          return this.models.generate(messages, tools, thinkLonger && model.canThinkLonger, onEvent)
        },
      })
      await this.#host.finish(begun.turn, outcome)
      return outcome
    })
  }

  async stop() {
    this.#stopped = true
    this.#refuse('chat')
    await this.#host.stop()
  }

  async #runAgent({ goal, role: name }: AgentData, onStep: (steps: Step[]) => void, stopped: () => boolean): Promise<Outcome> {
    const generate = (messages: Message[], tools: object[]) => this.#queue.agent(async () => (stopped() ? STOPPED : this.models.generate(messages, tools, false, () => {})))
    // An agent that starts agents could go on for ever.
    const skills = (await this.#skills()).filter((skill) => !skill.needs.includes('agents'))
    const all = this.hub.roles()

    const alone = (task: string, role: Role, context: string, onStep: (steps: Step[]) => void) => work({
      messages: [{ role: 'system', content: [AGENT, role.instructions, context].filter(Boolean).join('\n\n') }, { role: 'user', content: task }],
      skills: [...new Set([...skills.filter((skill) => skill.skill && role.skills.includes(skill.name)), ...pickSkills(task, skills)])],
      hostFor: this.hostFor, approve: (tool, text) => this.#approve('agent', tool, text), rounds: AGENT_ROUNDS, onStep, stopped, generate,
    })
    /** The role that knows the skill which fits the task best. */
    const roleFor = (task: string) => {
      const best = pickSkills(task, skills)[0]?.name
      return all.find((role) => best !== undefined && role.skills.includes(best)) ?? roles[0]!
    }

    if (name !== TEAM) return alone(goal, all.find((role) => role.name === name) ?? roles[0]!, '', onStep)
    return teamwork({
      goal, onStep, stopped,
      ask: (question) => generate([{ role: 'system', content: 'You lead a team of agents. Be brief and exact.' }, { role: 'user', content: question }], []),
      part: (task, context, onPart) => alone(task, roleFor(task), context, onPart),
    })
  }
}
