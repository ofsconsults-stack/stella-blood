import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { IndexedSkill, SkillHost } from '../../contracts/skill.ts'
import { Agents, type AgentData } from './agents.ts'
import { pickSkills } from './pick.ts'
import { ModelQueue } from './queue.ts'
import { readPlan, teamwork } from './team.ts'
import { checkArguments, fitSchema, work, type Call, type Message, type Reply, type Outcome } from './work.ts'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const host = {} as SkillHost
const reply = (answer: string, calls: Call[] = [], stopped = false): Reply => ({ thought: '', answer, calls, forgot: 0, done: { tokens: 10, seconds: 1, stopped, cutShort: false } })

let runs = 0
const weather: IndexedSkill = {
  name: 'weather', description: '', keywords: ['weather', 'how hot'], hosts: [], needs: [], uses: [], group: 'x', platforms: ['desktop'],
  skill: {
    name: 'weather',
    tools: { today: { description: 'Gets the weather', parameters: { city: { type: 'string', description: 'City' }, days: { type: 'number', description: 'Days', optional: true } } } },
    operations: { async today(_, { city, days }) { runs++; if (city === 'Atlantis') throw new Error('no such city'); return { ok: true, say: `Sunny in ${city} for ${days ?? 1}` } } },
  },
}
const sums: IndexedSkill = { ...weather, name: 'sums', keywords: ['%', 'plus'] }

test('only skills that fit the request are picked', () => {
  const names = (request: string, recent?: string[]) => pickSkills(request, [weather, sums], recent).map((skill) => skill.name)
  assert.deepEqual(names('What is the WEATHER in Lagos?'), ['weather'])
  assert.deepEqual(names('How hot is it?'), ['weather'])
  assert.deepEqual(names('15% of 80'), ['sums'])
  assert.deepEqual(names('Tell me about weathering steel'), [])
  assert.deepEqual(names('And in Abuja?', ['weather']), ['weather'])
})

test('arguments are converted and checked', () => {
  const { parameters } = weather.skill!.tools.today!
  assert.deepEqual(checkArguments({ city: ' Lagos ', days: '1,000', extra: 1 }, parameters), { ok: { city: 'Lagos', days: 1000 } })
  assert.match((checkArguments({ days: 3 }, parameters) as { wrong: string }).wrong, /"city" must be a string/)
  assert.match((checkArguments({ city: 'x', days: 'many' }, parameters) as { wrong: string }).wrong, /"days" must be a number/)
})

async function play(replies: Reply[], rounds = 5, skills = [weather], approve = async (_tool: string, _question: string) => true) {
  const seen: { messages: Message[]; tools: number }[] = []
  runs = 0
  const outcome = await work({
    messages: [{ role: 'user', content: 'q' }], skills, hostFor: () => host, approve, rounds, stopped: () => false,
    async generate(messages, tools) { seen.push({ messages: [...messages], tools: tools.length }); return replies.shift()! },
  })
  return { outcome, seen }
}
const call = (city: string): Call => ({ name: 'weather_today', arguments: { city } })

test('a tool result goes back to the model, which then answers', async () => {
  const { outcome, seen } = await play([reply('', [call('Lagos')]), reply('It is sunny.')])
  assert.equal(outcome.answer, 'It is sunny.')
  assert.deepEqual(outcome.steps.map((step) => [step.skill, step.ok, step.say]), [['weather', true, 'Sunny in Lagos for 1']])
  assert.deepEqual(seen[1]!.messages.at(-1), { role: 'tool', content: 'Sunny in Lagos for 1' })
  assert.equal(outcome.done.tokens, 20)
})

test('mistakes and failures are told to the model, and repeats are not run again', async () => {
  const { outcome, seen } = await play([
    reply('', [{ name: 'nonsense', arguments: {} }]), reply('', [call('Atlantis')]), reply('', [call('Atlantis')]), reply('I could not find it.'),
  ])
  assert.equal(runs, 1)
  assert.equal(outcome.steps.length, 2)
  assert.match(seen[1]!.messages.at(-1)!.content, /^Error: There is no tool "nonsense"\. You can use: weather_today/)
  assert.match(seen[2]!.messages.at(-1)!.content, /no such city/)
  assert.match(seen[3]!.messages.at(-1)!.content, /You already did this/)
})

test('a model that only promises to act is told to go ahead, twice at most', async () => {
  const { outcome, seen } = await play([reply("I'll get the current weather in Lagos for you."), reply('', [call('Lagos')]), reply('It is hot.')])
  assert.equal(outcome.answer, 'It is hot.')
  assert.equal(outcome.steps.length, 1)
  assert.equal(seen[1]!.messages.at(-1)!.content, 'Go ahead and use the tool now.')
  const again = await play([reply('Let me check.'), reply('Let me check.'), reply('Let me check.')])
  assert.equal(again.outcome.answer, 'Let me check.')
  assert.equal(again.seen[2]!.messages.at(-1)!.content, 'Don\'t write about it. Call weather_today now.')
  assert.equal((await play([reply('Let me know what you need.')])).seen.length, 1)
})

test('it ends even if the model never stops calling', async () => {
  const { outcome, seen } = await play([reply('', [call('A')]), reply('', [call('B')]), reply('Enough.', [call('C')])], 2)
  assert.equal(outcome.answer, 'Enough.')
  assert.deepEqual(seen.map((s) => s.tools), [1, 1, 0])
  assert.match(seen[2]!.messages.at(-1)!.content, /last tool you could use/)
})

test('a chat interrupts an agent, whose reply is written again afterwards', async () => {
  const log: string[] = []
  let stop = () => {}
  const queue = new ModelQueue(async () => stop())
  let tries = 0
  const agent = queue.agent(async () => {
    log.push(`agent ${++tries}`)
    await Promise.race([wait(tries === 1 ? 5000 : 5), new Promise<void>((resolve) => { stop = resolve })])
    return tries
  })
  await wait(5)
  await queue.chat(async () => { log.push('chat'); await wait(20) })
  assert.equal(await agent, 2)
  assert.deepEqual(log, ['agent 1', 'chat', 'agent 2'])
})

test('agents run one by one, can be stopped, and survive a restart', async () => {
  const saved = new Map<number, AgentData>()
  let last = 0
  const store = {
    async agents() { return [...saved].map(([id, data]) => ({ id, data })).reverse() },
    async saveAgent(id: number | null, data: AgentData) { id ??= ++last; saved.set(id, structuredClone(data)); return id },
    async deleteAgent(id: number) { saved.delete(id) },
  }
  let together = 0
  const agents = new Agents(store, async ({ goal }, onStep, stopped) => {
    assert.equal(++together, 1)
    for (let i = 0; i < (goal === 'long' ? 100 : 2) && !stopped(); i++) await wait(5)
    together--
    if (goal === 'bad') throw new Error('broken')
    onStep([])
    return { thought: '', answer: `did ${goal}`, steps: [], forgot: 0, done: reply('').done }
  }, async () => {})
  for (const goal of ['a', 'bad', 'long']) await agents.start({ goal })
  await wait(80)
  assert.deepEqual(agents.list().map((a) => a.status), ['working', 'failed', 'done'])
  await agents.stop(3)
  await wait(20)
  assert.deepEqual(agents.list().map((a) => a.result), ['You stopped this.', 'broken', 'did a'])

  saved.get(1)!.status = 'working'
  const later = new Agents(store, async () => { throw new Error('must not run') }, async () => {})
  await later.load()
  assert.equal(later.list().at(-1)!.status, 'stopped')
  await later.remove(1)
  assert.equal(saved.has(1), false)
  await assert.rejects(later.start({ goal: '  ' }), /needs a goal/)
})

test('a task goes to another device and its answer comes back once', async () => {
  const make = (run: () => Promise<Outcome>) => {
    const saved = new Map<number, AgentData>()
    let last = 0
    return new Agents({
      async agents() { return [] },
      async saveAgent(id, data) { id ??= ++last; saved.set(id, structuredClone(data)); return id },
      async deleteAgent(id) { saved.delete(id) },
    }, run, async () => {})
  }
  const never = async () => { throw new Error('must not run here') }
  const pc = make(async () => ({ thought: '', answer: '3', steps: [], forgot: 0, done: reply('').done }))
  const phone = make(never)
  let online = false
  phone.connect({
    async give(task, { goal, held }) {
      if (!online || held) return null
      await pc.start({ goal, from: { device: 'phone', name: 'Phone', task, attempt: 1, told: false } })
      return { device: 'pc', name: 'PC', held: { device: 'pc', until: 0, attempt: 1, state: 1 } }
    },
    accepts: async (_held, _device, attempt) => attempt === 1,
    tell: never,
  })
  let tries = 0
  pc.connect({
    give: never, accepts: never,
    async tell(_device, task, attempt, ok, text) {
      if (++tries === 1) throw new Error('not reachable')
      await phone.answered('pc', task, 9, true, 'an old answer')
      await phone.answered('pc', task, attempt, ok, text)
    },
  })
  await phone.start({ goal: 'count', device: 'any' })
  await wait(10)
  assert.equal(phone.list()[0]!.status, 'waiting')
  online = true
  await phone.tick()
  await wait(10)
  assert.deepEqual([phone.list()[0]!.status, phone.list()[0]!.deviceName, pc.list()[0]!.from!.told], ['working', 'PC', false])
  await pc.tick()
  await wait(10)
  assert.deepEqual([phone.list()[0]!.status, phone.list()[0]!.result, pc.list()[0]!.from!.told, tries], ['done', '3', true, 2])
})

test('a guide goes with the request and brings its tools', async () => {
  const guide: IndexedSkill = { name: 'packing', description: '', keywords: ['pack for'], hosts: [], needs: [], uses: ['weather'], group: 'x', platforms: ['desktop'], guide: 'Check the weather first.' }
  const picked = pickSkills('What should I pack for Lagos?', [weather, sums, guide])
  assert.deepEqual(picked.map((skill) => skill.name), ['weather', 'packing'])
  const { seen } = await play([reply('A hat.')], 5, picked)
  assert.equal(seen[0]!.messages[0]!.content, 'q\n\nHow to do this well:\nCheck the weather first.')
  assert.equal(seen[0]!.tools, 1)
})

test('nothing that asks first runs without a yes', async () => {
  const asking: IndexedSkill = { ...weather, skill: { ...weather.skill!, tools: { today: { ...weather.skill!.tools.today!, asks: ({ city }) => (city === 'Lagos' ? 'Sure?' : undefined) } } } }
  const asked: string[] = []
  const no = async (tool: string, question: string) => { asked.push(`${tool} ${question}`); return false }
  const { outcome } = await play([reply('', [call('Lagos')]), reply('', [call('Accra')]), reply('ok')], 5, [asking], no)
  assert.deepEqual(asked, ['weather_today Sure?'])
  assert.deepEqual(outcome.steps.map((step) => step.ok), [false, true])
  assert.equal(runs, 1)
})

test('an agent repeats, but catches up only once, and not after it was stopped', async () => {
  const saved = new Map<number, AgentData>()
  let count = 0
  const store = { async agents() { return [] }, async saveAgent(id: number | null, data: AgentData) { saved.set(id ??= 1, structuredClone(data)); return id }, async deleteAgent() {} }
  const agents = new Agents(store, async () => ({ thought: '', answer: `run ${++count}`, steps: [], forgot: 0, done: reply('').done }), async () => {})
  await agents.start({ goal: 'watch', every: 60, role: 'Researcher' })
  await wait(5)
  const start = Date.now()
  await agents.tick(start + 10 * 60_000)
  await agents.tick(start + 5.5 * 3_600_000)
  await wait(5)
  await agents.tick(start + 5.6 * 3_600_000)
  await wait(5)
  assert.equal(count, 2)
  assert.ok(Math.abs(saved.get(1)!.due! - start - 6 * 3_600_000) < 1000)
  await agents.stop(1)
  assert.equal(saved.get(1)!.result, 'run 2')
  await agents.tick(start + 100 * 3_600_000)
  await wait(5)
  assert.equal(count, 2)
})

test('a team plans, passes results on, and puts them together', async () => {
  assert.deepEqual(readPlan('Here is the plan:\n1. **Find** prices\n2) Compare\n- Report'), ['Find prices', 'Compare', 'Report'])
  const contexts: string[] = []
  const outcome = await teamwork({
    goal: 'g', stopped: () => false, onStep: () => {},
    async ask(question) { return reply(question.startsWith('Split') ? '1. a\n2. b' : `all: ${question.includes('did a') && question.includes('did b')}`) },
    async part(goal, context) { contexts.push(context); return { thought: '', answer: `did ${goal}`, steps: [], forgot: 0, done: reply('').done } },
  })
  assert.equal(outcome.answer, 'all: true')
  assert.ok(contexts[1]!.includes('did a') && !contexts[0]!.includes('did'))
  assert.equal(outcome.done.tokens, 40)
})

test('values for servers get the kind that their schema asks for', () => {
  const schema = { properties: { n: { type: 'integer' }, on: { type: 'boolean' }, list: { type: ['array', 'null'] }, name: { type: 'string' }, either: { type: ['number', 'string'] } } }
  assert.deepEqual(fitSchema({ n: '3', on: 'True', list: '["a"]', name: '42', either: '7', extra: '1', constructor: '1' }, schema), { n: 3, on: true, list: ['a'], name: '42', either: '7', extra: '1', constructor: '1' })
  assert.deepEqual(fitSchema({ n: 'three', on: '1', list: '{}' }, schema), { n: 'three', on: '1', list: '{}' })
  assert.deepEqual(fitSchema({ n: '3' }, undefined), { n: '3' })
})
