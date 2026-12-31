import type { Assistant } from '../assistant.ts'
import { textOf, type Chat } from '../chat.ts'
import type { AppHost, VoiceEvent, VoiceLanguage } from '../host.ts'
import { sentences } from './sentences.ts'

export interface VoiceState {
  phase: 'off' | 'asleep' | 'starting' | 'waiting' | 'hearing' | 'thinking' | 'speaking'
  /** What the user is saying. */
  words: string
  languages: VoiceLanguage[]
  language: string
  /** The user can only talk over Stella if the microphone doesn't hear it. */
  headphones: boolean
  /** Stella always listens for its name while it is open. */
  byName: boolean
  download: { done: number; total: number } | null
  problem: string
}

const SCOPE = 'voice'
/** After this time without a word, Stella only listens for its name again. */
const PATIENCE = 15_000

/** What follows after "Hey Stella", or null if that wasn't said. */
export function afterName(text: string): string | null {
  const said = /^[^\p{L}]*(?:(?:hey|hi|hello|hallo|ok|okay|hola|salut|ciao|a|ay|hej)[^\p{L}]+)?(?:e?ste(?:ll|l)a)(?!\p{L})[^\p{L}\p{N}]*(.*)$/isu.exec(text)
  return said ? said[1]!.trim() : null
}

/** A conversation by voice. The words go through the same chat as typed ones. */
export class Voice {
  #assistant: Assistant
  #chat: Chat
  #host: AppHost
  #state: VoiceState = { phase: 'off', words: '', languages: [], language: 'en', headphones: false, byName: false, download: null, problem: '' }
  #listeners = new Set<() => void>()
  /** Changes when an answer is no longer wanted. */
  #round = 0
  #patience: ReturnType<typeof setTimeout> | undefined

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
  #show(change: Partial<VoiceState>) {
    this.#state = { ...this.#state, ...change }
    if (change.phase) {
      clearTimeout(this.#patience)
      if (change.phase === 'waiting' && this.#state.byName) this.#patience = setTimeout(() => this.#show({ phase: 'asleep', words: '' }), PATIENCE)
    }
    for (const listener of this.#listeners) listener()
  }

  async load() {
    const [languages, language, headphones, byName] = await Promise.all([this.#host.voiceLanguages(), this.#host.setting(SCOPE, 'language'), this.#host.setting(SCOPE, 'headphones'), this.#host.setting(SCOPE, 'byName')])
    const known = (code: unknown) => languages.some((one) => one.code === code)
    // The language of the device, until the user picks another one.
    const own = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0]
    this.#show({ languages, headphones: headphones === true, byName: byName === true, language: known(language) ? language as string : known(own) ? own! : 'en' })
    this.#stayReady()
  }

  /** Whether all files for the language are here. */
  ready = () => this.#state.languages.some(({ code, size }) => code === this.#state.language && size === 0)
  dismiss = () => this.#show({ problem: '' })

  async choose(language: string) {
    this.#show({ language })
    await this.#host.setSetting(SCOPE, 'language', language)
    await this.#again()
  }

  async setHeadphones(headphones: boolean) {
    this.#show({ headphones })
    await this.#host.setSetting(SCOPE, 'headphones', headphones)
    await this.#again()
  }

  async setByName(byName: boolean) {
    this.#show({ byName, problem: '' })
    await this.#host.setSetting(SCOPE, 'byName', byName)
    if (byName) this.#stayReady()
    else await this.#end()
  }

  /** Listens for the name, if the user wants that. */
  #stayReady() {
    if (this.#state.byName && this.ready() && this.#state.phase === 'off') void this.#listen('asleep')
  }

  /** The listener only takes new settings when it starts. */
  async #again() {
    const off = () => this.#state.phase === 'off'
    if (off()) return
    await this.#end()
    while (!off()) await new Promise((resolve) => setTimeout(resolve, 50))
    this.#stayReady()
  }

  async download() {
    if (this.#state.download) return
    this.#show({ problem: '', download: { done: 0, total: this.#state.languages.find(({ code }) => code === this.#state.language)?.size ?? 0 } })
    try {
      await this.#host.downloadVoice(this.#state.language, (download) => this.#show({ download }))
    } catch (error) {
      this.#show({ problem: textOf(error) })
    } finally {
      this.#show({ download: null, languages: await this.#host.voiceLanguages() })
      this.#stayReady()
    }
  }

  stopDownload = () => this.#host.stopDownload('voice')

  async remove() {
    await this.setByName(false)
    await this.#end()
    await this.#host.deleteVoice()
    this.#show({ languages: await this.#host.voiceLanguages() })
  }

  /** Starts a conversation. */
  async start() {
    if (this.#state.phase === 'asleep') return this.#show({ phase: 'waiting', words: '' })
    if (this.#state.phase === 'off') await this.#listen('waiting')
  }

  async #listen(first: 'waiting' | 'asleep') {
    this.#show({ phase: first === 'asleep' ? 'asleep' : 'starting', words: '', problem: '' })
    try {
      await this.#host.listen(this.#state.language, this.#state.headphones, (event) => (event.kind === 'ready' ? this.#show({ phase: first }) : this.#hear(event)))
    } catch (error) {
      this.#show({ problem: textOf(error) })
    } finally {
      this.#drop()
      this.#show({ phase: 'off', words: '' })
    }
  }

  /** Ends the conversation. */
  async stop() {
    if (!this.#state.byName) return this.#end()
    if (this.#state.phase === 'off') return
    this.#drop()
    await this.#host.speaking(false)
    this.#show({ phase: 'asleep', words: '' })
  }

  /** Turns the microphone off. */
  async #end() {
    if (this.#state.phase === 'off') return
    this.#drop()
    await this.#host.stopListening()
  }

  /** Lets the user speak, without waiting for the end of the answer. */
  skip = () => {
    this.#drop()
    void this.#host.speaking(false)
    this.#show({ phase: 'waiting', words: '' })
  }

  /** Forgets the answer that is being written or spoken. */
  #drop() {
    this.#round++
    void this.#host.hush()
    if (this.#chat.state().busy) void this.#assistant.stop()
  }

  #hear(event: VoiceEvent) {
    if (this.#state.phase === 'asleep') {
      const rest = event.kind === 'heard' ? afterName(event.text) : null
      if (rest === null) return
      this.#show({ phase: rest ? 'thinking' : 'waiting', words: rest })
      if (rest) void this.#answer(rest)
      return
    }
    switch (event.kind) {
      case 'ready': return
      case 'more':
      case 'interrupted':
        this.#drop()
        return this.#show({ phase: 'hearing', words: '' })
      case 'listening': return this.#show({ phase: 'hearing', words: '' })
      case 'words': return this.#show({ words: event.text })
      case 'heard': {
        if (!event.text) return this.#show({ phase: 'waiting', words: '' })
        // The user may say the name again, or go on right after it.
        const text = this.#state.byName ? afterName(event.text) ?? event.text : event.text
        if (!text) return this.#show({ phase: 'waiting', words: '' })
        this.#show({ phase: 'thinking', words: text })
        void this.#answer(text)
      }
    }
  }

  async #answer(question: string) {
    const round = ++this.#round
    const wanted = () => round === this.#round
    // An answer that was interrupted may need a moment to end.
    while (this.#chat.state().busy && wanted()) await new Promise((resolve) => setTimeout(resolve, 50))
    if (!wanted()) return

    let [spoken, at, started] = ['', 0, false]
    const waiting: string[] = []
    let last: Promise<void> = Promise.resolve()
    let speaking: Promise<void> | null = null
    const speak = async () => {
      for (let text = waiting.shift(); text !== undefined && wanted(); text = waiting.shift()) {
        if (!started) {
          started = true
          await this.#host.speaking(true)
          this.#show({ phase: 'speaking' })
        }
        // The next sentence is made while this one is heard.
        await new Promise<void>((ready, fail) => {
          last = this.#host.say(text!, this.#state.language, ready).then(ready, (error: unknown) => { fail(error as Error) })
        })
      }
      speaking = null
    }
    const problem = (error: unknown) => { waiting.length = 0; speaking = null; this.#show({ problem: textOf(error) }) }
    const take = (whole: boolean) => {
      const answer = this.#chat.state().turns.at(-1)?.answer ?? ''
      // What was written before a tool was used is no longer part of the answer.
      if (!answer.startsWith(spoken)) at = 0
      const { say, to } = sentences(answer, at, whole)
      at = to
      spoken = answer.slice(0, to)
      waiting.push(...say)
      if (waiting.length > 0 && !speaking) speaking = speak().catch(problem)
    }
    const stopTaking = this.#chat.subscribe(() => { if (wanted() && this.#chat.state().busy) take(false) })
    await this.#chat.send(question, false)
    stopTaking()
    if (!wanted()) return
    take(true)
    while (speaking) await speaking
    await last
    if (!wanted()) return
    await this.#host.speaking(false)
    this.#show({ phase: 'waiting', words: '' })
  }
}
