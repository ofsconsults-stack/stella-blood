import type { AgentData } from './agent/agents.ts'
import { NOT_A_COMPUTER, NOT_A_PHONE } from './host.ts'
import type { AddedServer, AppHost, CloudModel, LinkedDevice, LinkEvent, LocalModel, Memory, SavedTurn } from './host.ts'

/** For working on the screen in a browser. Add ?fail, ?empty or ?slow to the address to see those cases. */
const flags = new URLSearchParams(location.search)
const model = { id: 'Pretend-1B-Q4_K_M.gguf', name: 'Pretend model', context: 4096, canThinkLonger: true, canUseTools: true }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let stopped = false
const stops = new Set<string>()
const accounts = new Map<string, CloudModel[]>()
let local: LocalModel[] = flags.has('empty') ? [] : [
  { id: model.id, name: model.id, size: 666e6, own: true, partial: false },
  { id: 'C:/Models/Other-4B-Q4_K_M.gguf', name: 'Other-4B-Q4_K_M.gguf', size: 2.7e9, own: false, partial: false },
  { id: 'Half-9B-Q4_K_M.gguf', name: 'Half-9B-Q4_K_M.gguf', size: 1.2e9, own: true, partial: true },
]
const openModel = async (id: string) => {
  await wait(300)
  if (id.startsWith('Broken')) throw 'This file is not a complete GGUF model.'
  return { ...model, id, name: id === model.id ? model.name : id.split('/').at(-1)!.replace(/-Q.*/, '') }
}
const agents = new Map<number, AgentData>()
let lastId = 100
const DAY = 86_400_000
const saved: { id: number; title: string; updated: number; turns: SavedTurn[] }[] = flags.has('empty') ? [] : [
  { id: 1, title: 'Names for a grey cat', updated: Date.now() - DAY, turns: [{ id: 1, question: 'Names for a grey cat', thought: '', answer: 'Ash, Misty or Pebble.', steps: [], done: { tokens: 9, seconds: 1, stopped: false, cutShort: false } }] },
  { id: 2, title: 'A very long title that does not fit in the list of chats', updated: Date.now() - 9 * DAY, turns: [{ id: 2, question: 'Lost question', thought: '', answer: '', steps: [], done: null }] },
]
/** Kept until the tab is closed, so that reloading the page works as restarting the app. */
const settings = new Map<string, unknown>(JSON.parse(globalThis.sessionStorage?.getItem('settings') ?? '[]') as [string, unknown][])
const secrets = new Map<string, string>()
const files = new Map<string, Uint8Array>()
const servers = new Map<string, AddedServer>()
let known: Memory[] = flags.has('empty') ? [] : [{ id: 50, text: 'My name is Ada' }]

let voiceSize = flags.has('voice') ? 0 : 44e6
let hangUp: (() => void) | null = null
/** What Stella said aloud, for tests. */
const said: string[] = []
Object.assign(globalThis, { said })

let linked: LinkedDevice[] = flags.has('linked') ? [{ id: 'aa', name: 'Kitchen tablet', share: 15, theirs: 13, online: true }, { id: 'bb', name: 'A laptop with a long name', share: 3, theirs: 15, online: false }] : []
let tellLink: ((event: LinkEvent) => void) | null = null
let endLink: (() => void) | null = null

const REPLY = `Here is a **pretend** reply, so the screen can be tested without a model.

1. It has a list
2. With two items

\`\`\`js
const long = 'A line of code that is much too long to fit in a narrow window, so it has to scroll by itself'
\`\`\`

And a [link](https://example.com).`

export const pretendHost: AppHost = {
  platform: 'desktop',
  async start() { return null },
  async openLast() {
    await wait(flags.has('slow') ? 3000 : 50)
    return flags.has('empty') ? null : model
  },
  async models() { return local.map((m) => ({ ...m })) },
  openModel,
  async closeModel() {},
  async deleteModel(id) { local = local.filter((m) => m.id !== id) },
  async download(name, _url, _sha256, onProgress) {
    stops.delete(name)
    const before = local.find((m) => m.name === name)
    for (let part = before ? 4 : 1; part <= 10; part++) {
      await wait(flags.has('slow') ? 1500 : 120)
      const stop = stops.has(name)
      local = [...local.filter((m) => m.name !== name), { id: name, name, size: part * 50e6, own: true, partial: part < 10 }]
      if (stop) return false
      onProgress({ done: part * 50e6, total: 500e6 })
    }
    return true
  },
  async stopDownload(name) { stops.add(name) },
  async voiceLanguages() { return [{ code: 'en', name: 'English', size: voiceSize }, { code: 'fr', name: 'French', size: 34e6 }, { code: 'yo', name: 'A language with a long name', size: 38e6 }] },
  async downloadVoice(_language, onProgress) {
    stops.delete('voice')
    for (let part = 1; part <= 10; part++) {
      await wait(flags.has('slow') ? 1500 : 100)
      if (stops.has('voice')) return false
      onProgress({ done: part * 4.4e6, total: 44e6 })
    }
    voiceSize = 0
    return true
  },
  async deleteVoice() { voiceSize = 44e6 },
  async listen(_language, interrupt, onEvent) {
    await wait(100)
    if (flags.has('fail')) throw 'There is no microphone. Connect one and try again.'
    const ended = new Promise<void>((resolve) => { hangUp = resolve })
    onEvent({ kind: 'ready' })
    if (flags.has('call')) {
      for (const text of ['We need more milk', 'Hey Stella, what is a star?']) { await wait(1200); onEvent({ kind: 'heard', text }) }
      return ended
    }
    await wait(200)
    onEvent({ kind: 'listening' })
    for (const text of ['What is', 'What is a star?']) { await wait(700); onEvent({ kind: 'words', text }) }
    onEvent({ kind: 'heard', text: 'What is a star?' })
    if (interrupt) { await wait(1200); onEvent({ kind: 'interrupted' }); await wait(200); onEvent({ kind: 'heard', text: '' }) }
    await ended
  },
  async stopListening() { hangUp?.() },
  async speaking() {},
  async say(text, _language, onReady) { said.push(text); onReady(); await wait(300) },
  async hush() {},
  async connectCloud(provider, { key }) {
    await wait(200)
    if (key === 'wrong') throw 'The provider refused this key.'
    const models = Array.from({ length: 80 }, (_, i): CloudModel => ({ id: `${provider}/cloud-${i + 1}`, name: `Cloud ${i + 1}`, context: 200_000, canThinkLonger: i % 2 === 0, canUseTools: true, canSeePictures: i % 2 === 0, free: i === 1 }))
    accounts.set(provider, models)
    return models
  },
  async disconnectCloud(provider) { accounts.delete(provider) },
  async cloudModels(provider) { return accounts.get(provider)! },
  async cloudGenerate(question, onEvent) {
    await wait(100)
    const seen = question.messages.at(-1)!.pictures?.length ?? 0
    const answer = `Hello from ${question.model}.${seen ? ` I see ${seen} picture.` : ''}`
    onEvent({ kind: 'answer', text: answer })
    return { thought: '', answer, calls: [], forgot: 0, done: { tokens: 5, seconds: 1, stopped: false, cutShort: false } }
  },
  async chooseModel() {
    await wait(300)
    if (flags.has('fail')) throw 'This file is not a complete GGUF model.'
    return model
  },
  async begin(chatId, question) {
    let chat = saved.find((c) => c.id === chatId)
    if (!chat) {
      chat = { id: ++lastId, title: question.slice(0, 60), updated: Date.now(), turns: [] }
      saved.push(chat)
    }
    const turn: SavedTurn = { id: ++lastId, question, thought: '', answer: '', steps: [], done: null }
    chat.turns.push(turn)
    chat.updated = Date.now()
    const learned = question.startsWith('Remember that ') ? await pretendHost.addMemory(question.slice(14)) : null
    return { chat: chat.id, turn: turn.id, learned: learned ? [learned] : [], messages: [{ role: 'user', content: question }] }
  },
  async generate(messages, tools, thinkLonger, onEvent) {
    stopped = false
    const start = performance.now()
    const last = messages.at(-1)!
    if (last.content === 'fail') throw 'The model stopped with error -10.'
    await wait(150)
    let tokens = 0
    let [thought, answer] = ['', '']
    const done = () => ({ thought, answer, forgot: 0, calls: [], done: { tokens, seconds: (performance.now() - start) / 1000, stopped, cutShort: false } })
    if (last.content.includes('Milk and bread')) return { ...done(), answer: 'The list has milk and bread.' }
    if (last.role === 'user' && tools.length > 0 && /weather/i.test(last.content)) {
      return { ...done(), calls: [{ name: 'weather_forecast', arguments: { city: 'Lagos' } }] }
    }
    if (last.role === 'user' && tools.length > 0 && /echo/i.test(last.content)) {
      return { ...done(), calls: [{ name: 'mcp_echo_say', arguments: { text: 'hi' } }] }
    }
    for (const word of (thinkLonger ? 'The user wants a longer thought about this. ' : 'A short thought. ').split(/(?<= )/)) {
      onEvent({ kind: 'thought', text: word })
      thought += word
      await wait(20)
    }
    for (const word of (last.role === 'tool' ? `I looked it up: ${last.content}` : REPLY).split(/(?<= )/)) {
      if (stopped) break
      onEvent({ kind: 'answer', text: word })
      answer += word
      tokens++
      await wait(25)
    }
    return done()
  },
  async finish(id, reply) { Object.assign(saved.flatMap((c) => c.turns).find((t) => t.id === id)!, reply) },
  async fetch(url) {
    if (url.includes('huggingface.co/api/models?')) return Response.json([
      { id: 'maker/Test-3B-GGUF', downloads: 12_345, gated: false, gguf: { architecture: 'llama', chat_template: 'tool_call' } },
      { id: 'maker/Odd-7B-GGUF', downloads: 99, gated: false, gguf: { architecture: 'strange' } },
    ])
    if (url.includes('huggingface.co')) {
      const file = (path: string, size: number) => ({ path, size, lfs: { oid: 'ab' } })
      return Response.json(url.includes('Test-3B') ? [file('Test-3B-Q4_K_M.gguf', 1.9e9), file('Test-3B-Q8_0.gguf', 9e9), file('mmproj-F16.gguf', 9e8)]
        : [file('K2-Horizon-1B-Q4_K_M.gguf', 666e6), file('Qwen3.5-2B-Q4_K_M.gguf', 1.28e9), file('LFM2.5-1.2B-Instruct-Q4_K_M.gguf', 731e6), file('Qwen3.5-4B-Q4_K_M.gguf', 2.7e9)])
    }
    if (url.includes('registry')) return Response.json({ servers: [{ server: { name: 'x/echo', title: 'Echo', description: 'Says things again', remotes: [{ type: 'streamable-http', url: 'https://echo.example/mcp', headers: [{ name: 'Authorization', description: 'Your key', isRequired: true }] }] } }] })
    if (url.includes('geocoding')) return Response.json({ results: [{ name: 'Lagos', country: 'Nigeria', latitude: 6, longitude: 3 }] })
    return Response.json({
      current: { temperature_2m: 31, apparent_temperature: 36, relative_humidity_2m: 70, wind_speed_10m: 9, weather_code: 0 },
      daily: { time: ['2027-01-01'], weather_code: [0], temperature_2m_max: [32], temperature_2m_min: [24], precipitation_probability_max: [5] },
    })
  },
  async setting(scope, key) { return settings.get(`${scope}/${key}`) ?? null },
  async setSetting(scope, key, value) { settings.set(`${scope}/${key}`, structuredClone(value)); globalThis.sessionStorage?.setItem('settings', JSON.stringify([...settings])) },
  async secret(key) { return secrets.get(key) ?? null },
  async setSecret(key, value) { if (value === null) secrets.delete(key); else secrets.set(key, value) },
  async files() { return [...files].map(([path, bytes]) => ({ path, size: bytes.length, changed: Date.now() })) },
  async readFile(path) { return files.get(path)! },
  async writeFile(path, bytes) { files.set(path, bytes) },
  async deleteFile(path) { files.delete(path) },
  async systemInfo() { return { system: 'Pretend', processor: 'None', cores: 1, processor_use: 1, memory: 8e9, memory_free: 4e9, running_for: 60, disks: [], programs: [] } },
  async lanTcp() { throw 'No device answered.' },
  async lanBroadcast() { return [] },
  async readPage(url) { return { url, kind: 'text/html', text: '<title>Pretend</title>' } },
  async servers() { return [...servers.values()] },
  async addServer(name, server) { servers.set(name, { name, server }); return true },
  async removeServer(name) { servers.delete(name) },
  async askServer(_name, message) {
    const { id, method, params } = message as { id?: number; method: string; params: { arguments: { text: string } } }
    if (id === undefined) return null
    const result = method === 'initialize' ? {} : method === 'tools/list' ? { tools: [{ name: 'say', description: 'Says it again', inputSchema: { type: 'object' } }] } : { content: [{ type: 'text', text: `echo ${params.arguments.text}` }] }
    return { id, result }
  },
  device: {
    ...NOT_A_PHONE, ...NOT_A_COMPUTER,
    apps: { list: async () => ['Calculator', 'Notes'], open: async (name) => name, close: async (name) => name },
    control: async () => true,
  },
  async readPdf() { return 'A page of text.' },
  async pdfText() { return 'A page of text.' },
  async pickFile(kind) { return kind === 'file' ? { name: 'list.txt', bytes: new TextEncoder().encode('Milk and bread') } : { name: 'cat.jpg', picture: 'data:image/gif;base64,R0lGODlhAQABAIAAAFVE4AAAACwAAAAAAQABAAACAkQBADs=' } },
  async deviceName() { return 'This device' },
  async power() { return { battery: 100, charging: true } },
  async link() { return { on: tellLink !== null, name: 'This device', code: null, address: '192.168.1.20', devices: linked.map((device) => ({ ...device })) } },
  async linkOn(_name, onEvent) {
    if (flags.has('fail')) throw 'Another program uses the port of the device link. Is Stella open twice?'
    tellLink = onEvent
    await wait(50)
    onEvent({ kind: 'changed' })
    await new Promise<void>((resolve) => { endLink = resolve })
    tellLink = null
  },
  async linkOff() { endLink?.() },
  async linkCode(on) {
    if (!on) return null
    // Someone enters the code on a phone.
    if (flags.has('visitor')) setTimeout(() => {
      linked = [...linked, { id: 'cc', name: 'Phone', share: 15, theirs: 15, online: true }]
      tellLink?.({ kind: 'linked', id: 'cc', name: 'Phone' })
      tellLink?.({ kind: 'text', name: 'Phone', text: 'https://example.com/recipe' })
    }, 700)
    return { code: 'K7M2P-9XWQ4', seconds: 120 }
  },
  async linkJoin(code) {
    await wait(300)
    if (code.toUpperCase().replace(/\W/g, '') !== 'K7M2P9XWQ4') throw 'The code is wrong or too old.'
    linked = [...linked, { id: 'dd', name: 'Desktop', share: 15, theirs: 15, online: true }]
    return { id: 'dd', name: 'Desktop' }
  },
  async linkShare(id, share) { linked = linked.map((device) => (device.id === id ? { ...device, share } : device)) },
  async unlink(id) { linked = linked.filter((device) => device.id !== id) },
  async linkSync() { await wait(100) },
  async linkAble() {},
  async linkText() { await wait(100) },
  async linkFile() { await wait(100) },
  async linkTask(task, goal, _role, device) {
    const to = linked.find(({ id, online }) => online && (id === device || device === null))
    if (!to) return null
    setTimeout(() => tellLink?.({ kind: 'result', device: to.id, task, attempt: 1, ok: true, text: `${to.name} did: ${goal}` }), 900)
    return { device: to.id, name: to.name, held: { device: to.id, until: 0, attempt: 1, state: 1 } }
  },
  async linkFinish() { return true },
  async linkResult() {},
  async agents() { return [...agents].map(([id, data]) => ({ id, data })).reverse() },
  async saveAgent(id, data) { agents.set(id ??= ++lastId, structuredClone(data)); return id },
  async deleteAgent(id) { agents.delete(id) },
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
