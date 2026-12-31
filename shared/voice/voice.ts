import type { Assistant } from '../assistant.ts'
import { textOf, type Chat } from '../chat.ts'
import type { AppHost, VoiceEvent, VoiceLanguage } from '../host.ts'
import { sentences } from './sentences.ts'

export interface VoiceState {
  phase: 'off' | 'starting' | 'waiting' | 'hearing' | 'thinking' | 'speaking'
  /** What the user is saying. */
  words: string
  languages: VoiceLanguage[]
  language: string
  /** The user can only talk over Stella if the microphone doesn't hear it. */
  headphones: boolean
  download: { done: number; total: number } | null
  problem: string
}

const SCOPE = 'voice'

/** A conversation by voice. The words go through the same chat as typed ones. */
export class Voice {
  #assistant: Assistant
  #chat: Chat
  #host: AppHost
  #state: VoiceState = { phase: 'off', words: '', languages: [], language: 'en', headphones: false, download: null, problem: '' }
  #listeners = new Set<() => void>()
  /** Changes when an answer is no longer wanted. */
  #round = 0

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
    for (const listener of this.#listeners) listener()
  }

  async load() {
    const [languages, language, headphones] = await Promise.all([this.#host.voiceLanguages(), this.#host.setting(SCOPE, 'language'), this.#host.setting(SCOPE, 'headphones')])
    const known = (code: unknown) => languages.some((one) => one.code === code)
    // The language of the device, until the user picks another one.
    const own = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0]
    this.#show({ languages, headphones: headphones === true, language: known(language) ? language as string : known(own) ? own! : 'en' })
  }

  /** Whether all files for the language are here. */
  ready = () => this.#state.languages.some(({ code, size }) => code === this.#state.language && size === 0)
  dismiss = () => this.#show({ problem: '' })

  async choose(language: string) {
    this.#show({ language })
    await this.#host.setSetting(SCOPE, 'language', language)
  }

  async setHeadphones(headphones: boolean) {
    this.#show({ headphones })
    await this.#host.setSetting(SCOPE, 'headphones', headphones)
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
    }
  }

  stopDownload = () => this.#host.stopDownload('voice')

  async remove() {
    await this.stop()
    await this.#host.deleteVoice()
    this.#show({ languages: await this.#host.voiceLanguages() })
  }

  async start() {
    if (this.#state.phase !== 'off') return
    this.#show({ phase: 'starting', words: '', problem: '' })
    try {
      await this.#host.listen(this.#state.language, this.#state.headphones, (event) => this.#hear(event))
    } catch (error) {
      this.#show({ problem: textOf(error) })
    } finally {
      this.#drop()
      this.#show({ phase: 'off', words: '' })
    }
  }

  async stop() {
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
    switch (event.kind) {
      case 'ready': return this.#show({ phase: 'waiting' })
      case 'more':
      case 'interrupted':
        this.#drop()
        return this.#show({ phase: 'hearing', words: '' })
      case 'listening': return this.#show({ phase: 'hearing', words: '' })
      case 'words': return this.#show({ words: event.text })
      case 'heard':
        if (!event.text) return this.#show({ phase: 'waiting', words: '' })
        this.#show({ phase: 'thinking', words: event.text })
        void this.#answer(event.text)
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
