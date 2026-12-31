import type { Host, Memory, SavedTurn } from './host.ts'

/** For working on the screen in a browser. Add ?fail, ?empty or ?slow to the address to see those cases. */
const flags = new URLSearchParams(location.search)
const model = { name: 'Pretend model', context: 4096, canThinkLonger: true }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let stopped = false
let lastId = 100
const DAY = 86_400_000
const saved: { id: number; title: string; updated: number; turns: SavedTurn[] }[] = flags.has('empty') ? [] : [
  { id: 1, title: 'Names for a grey cat', updated: Date.now() - DAY, turns: [{ id: 1, question: 'Names for a grey cat', thought: '', answer: 'Ash, Misty or Pebble.', done: { tokens: 9, seconds: 1, stopped: false, cutShort: false } }] },
  { id: 2, title: 'A very long title that does not fit in the list of chats', updated: Date.now() - 9 * DAY, turns: [{ id: 2, question: 'Lost question', thought: '', answer: '', done: null }] },
]
let known: Memory[] = flags.has('empty') ? [] : [{ id: 50, text: 'My name is Ada' }]

const REPLY = `Here is a **pretend** reply, so the screen can be tested without a model.

1. It has a list
2. With two items

\`\`\`js
const long = 'A line of code that is much too long to fit in a narrow window, so it has to scroll by itself'
\`\`\`

And a [link](https://example.com).`

export const pretendHost: Host = {
  async start() {
    await wait(flags.has('slow') ? 3000 : 50)
    return flags.has('empty') ? null : model
  },
  async chooseModel() {
    await wait(300)
    if (flags.has('fail')) throw 'This file is not a complete GGUF model.'
    return model
  },
  async send(chatId, question, thinkLonger, onEvent) {
    stopped = false
    const start = performance.now()
    let chat = saved.find((c) => c.id === chatId)
    if (!chat) {
      chat = { id: ++lastId, title: question.slice(0, 60), updated: Date.now(), turns: [] }
      saved.push(chat)
      onEvent({ kind: 'chat', id: chat.id, title: chat.title })
    }
    const turn: SavedTurn = { id: ++lastId, question, thought: '', answer: '', done: null }
    chat.turns.push(turn)
    chat.updated = Date.now()
    if (question.startsWith('Remember that ')) onEvent({ kind: 'learned', learned: (await pretendHost.addMemory(question.slice(14)))! })
    if (question === 'fail') throw 'The model stopped with error -10.'
    await wait(150)
    let tokens = 0
    for (const word of (thinkLonger ? 'The user wants a longer thought about this. ' : 'A short thought. ').split(/(?<= )/)) {
      onEvent({ kind: 'thought', text: word })
      turn.thought += word
      await wait(20)
    }
    for (const word of REPLY.split(/(?<= )/)) {
      if (stopped) break
      onEvent({ kind: 'answer', text: word })
      turn.answer += word
      tokens++
      await wait(25)
    }
    turn.done = { tokens, seconds: (performance.now() - start) / 1000, stopped, cutShort: false }
    return turn.done
  },
  async stop() { stopped = true },
  async openLink(url) { console.info('would open', url) },
  async chats(search) {
    const has = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase())
    return saved.filter((c) => has(c.title) || c.turns.some((t) => has(t.question + ' ' + t.answer))).sort((a, b) => b.updated - a.updated)
  },
  async turns(id) { return saved.find((c) => c.id === id)!.turns.map((t) => ({ ...t })) },
  async renameChat(id, title) { saved.find((c) => c.id === id)!.title = title },
  async deleteChat(id) { saved.splice(saved.findIndex((c) => c.id === id), 1) },
  async memories() { return known.map((m) => ({ ...m })) },
  async addMemory(text) {
    if (known.some((m) => m.text === text)) return null
    const memory = { id: ++lastId, text }
    known.unshift(memory)
    return { memory, replaced: null }
  },
  async editMemory(id, text) { known.find((m) => m.id === id)!.text = text },
  async forget(id) { known = known.filter((m) => m.id !== id) },
}
