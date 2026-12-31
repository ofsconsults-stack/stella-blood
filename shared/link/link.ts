import type { Assistant } from '../assistant.ts'
import { textOf, type Chat } from '../chat.ts'
import type { AppHost, LinkedDevice, LinkEvent } from '../host.ts'

export interface Received { from: string; when: number; text?: string; /** In Stella's own folder. */ path?: string }

export interface LinkState {
  /** On, turning on, or off. */
  on: boolean
  name: string
  devices: LinkedDevice[]
  address: string | null
  code: { text: string; until: number } | null
  /** A device is being linked. */
  joining: boolean
  received: Received[]
  /** Changes when memories came from another device. */
  memories: number
  problem: string
  /** Something that went well, for the user to see. */
  news: string
}

const MOST_RECEIVED = 30

/** The user's other devices: linking them, and what they send. */
export class Link {
  #assistant: Assistant
  #chat: Chat
  #host: AppHost
  #state: LinkState = { on: false, name: '', devices: [], address: null, code: null, joining: false, received: [], memories: 0, problem: '', news: '' }
  #listeners = new Set<() => void>()

  constructor(assistant: Assistant, chat: Chat, host: AppHost) {
    this.#assistant = assistant
    this.#chat = chat
    this.#host = host
  }

  state = () => this.#state
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #show(change: Partial<LinkState>) {
    this.#state = { ...this.#state, ...change }
    for (const listener of this.#listeners) listener()
  }
  #save = (key: string, value: unknown) => this.#host.setSetting('devices', key, value)

  async load() {
    const { assistant, host } = { assistant: this.#assistant, host: this.#host }
    const [name, on, received] = await Promise.all([host.setting('devices', 'name'), host.setting('devices', 'on'), host.setting('devices', 'received')])
    this.#show({ name: (name as string | null) ?? await host.deviceName(), received: (received as Received[] | null) ?? [] })
    // Other devices want to know whether this one can work for them.
    const tell = () => { void this.#tellAble() }
    assistant.models.subscribe(tell)
    assistant.agents.subscribe(tell)
    if (on) this.#run()
  }

  #told = ''
  async #tellAble() {
    if (!this.#state.on) return
    const running = this.#assistant.agents.list().filter(({ status, device }) => !device && (status === 'waiting' || status === 'working')).length
    const able = { ready: this.#assistant.models.current() !== null, running, ...await this.#host.power() }
    if (JSON.stringify(able) === this.#told) return
    this.#told = JSON.stringify(able)
    await this.#host.linkAble(able)
  }

  #run() {
    this.#told = ''
    this.#show({ on: true, problem: '' })
    this.#host.linkOn(this.#state.name, (event) => { this.#on(event).catch((error) => this.#show({ problem: textOf(error) })) })
      .catch((error) => this.#show({ problem: textOf(error) }))
      .finally(() => this.#show({ on: false, code: null, devices: this.#state.devices.map((device) => ({ ...device, online: false })) }))
    this.#assistant.agents.connect({
      give: (task, { goal, role, device, held }) => this.#host.linkTask(task, goal, role ?? null, device === 'any' ? null : device!, held ?? null),
      accepts: (held, device, attempt) => this.#host.linkFinish(held, device, attempt),
      tell: (device, task, attempt, ok, text) => this.#host.linkResult(device, task, attempt, ok, text),
    })
  }

  async #refresh() {
    const { devices, address, on } = await this.#host.link()
    if (on) this.#show({ devices, address })
    await this.#tellAble()
  }

  async #on(event: LinkEvent) {
    switch (event.kind) {
      case 'changed':
        return this.#refresh()
      case 'linked':
        this.#show({ code: null, news: `${event.name} is linked.` })
        return this.#refresh()
      case 'records':
        if (event.memories) this.#show({ memories: this.#state.memories + 1 })
        if (event.chats) await this.#chat.refresh()
        return
      case 'task': {
        const { device, name, task, attempt, goal, role } = event
        return this.#assistant.agents.start({ goal, role: role ?? undefined, from: { device, name, task, attempt, told: false } })
      }
      case 'result':
        return this.#assistant.agents.answered(event.device, event.task, event.attempt, event.ok, event.text)
      case 'text':
        return this.#receive({ from: event.name, when: Date.now(), text: event.text })
      case 'file':
        return this.#receive({ from: event.name, when: Date.now(), path: event.path })
    }
  }

  async #receive(one: Received) {
    this.#show({ received: [one, ...this.#state.received].slice(0, MOST_RECEIVED), news: `${one.from} sent ${one.path ? 'a file' : 'a text'}.` })
    await this.#save('received', this.#state.received)
  }

  async #try(work: () => Promise<unknown>) {
    this.#show({ problem: '', news: '' })
    try {
      await work()
      return true
    } catch (error) {
      this.#show({ problem: textOf(error) })
      return false
    }
  }

  turnOn = () => this.#try(async () => {
    if (this.#state.on) return
    this.#run()
    await this.#save('on', true)
  })
  turnOff = () => this.#try(async () => {
    await this.#save('on', false)
    await this.#host.linkOff()
  })
  /** The other devices see it with the next exchange. */
  rename = (name: string) => this.#try(async () => {
    if (!name.trim() || name.trim() === this.#state.name) return
    this.#show({ name: name.trim() })
    await this.#save('name', name.trim())
    if (!this.#state.on) return
    await this.#host.linkOff()
    // Its end shows the link as off, so it starts after that.
    setTimeout(() => this.#run(), 200)
  })
  showCode = () => this.#try(async () => {
    const shown = await this.#host.linkCode(true)
    if (shown) this.#show({ code: { text: shown.code, until: Date.now() + shown.seconds * 1000 } })
    await this.#refresh()
  })
  hideCode = () => this.#try(async () => {
    this.#show({ code: null })
    await this.#host.linkCode(false)
  })
  join = async (code: string, address: string) => {
    this.#show({ joining: true })
    const linked = await this.#try(async () => {
      await this.#host.linkJoin(code, address.trim() || null)
      await this.#refresh()
      void this.#host.linkSync()
    })
    this.#show({ joining: false })
    return linked
  }
  share = (id: string, share: number) => this.#try(async () => {
    this.#show({ devices: this.#state.devices.map((device) => (device.id === id ? { ...device, share } : device)) })
    await this.#host.linkShare(id, share)
  })
  unlink = (id: string) => this.#try(async () => {
    await this.#host.unlink(id)
    await this.#refresh()
  })
  sync = () => this.#try(async () => {
    await this.#host.linkSync()
    await this.#refresh()
  })
  sendText = (id: string, text: string) => this.#try(async () => {
    await this.#host.linkText(id, text)
    this.#show({ news: 'Sent.' })
  })
  sendFile = (id: string, path: string) => this.#try(async () => {
    await this.#host.linkFile(id, path)
    this.#show({ news: 'Sent.' })
  })
  clearReceived = () => this.#try(async () => {
    this.#show({ received: [] })
    await this.#save('received', [])
  })
  dismiss = () => this.#show({ problem: '', news: '' })
}
