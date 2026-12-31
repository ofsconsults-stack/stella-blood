import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SkillHost } from '../../contracts/skill.ts'
import { Agents, type AgentData } from './agents.ts'
import { pickSkills, type IndexedSkill } from './pick.ts'
import { ModelQueue } from './queue.ts'
import { checkArguments, work, type Call, type Message, type Reply } from './work.ts'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const host = {} as SkillHost
const reply = (answer: string, calls: Call[] = [], stopped = false): Reply => ({ thought: '', answer, calls, forgot: 0, done: { tokens: 10, seconds: 1, stopped, cutShort: false } })

let runs = 0
const weather: IndexedSkill = {
  name: 'weather', description: '', keywords: ['weather', 'how hot'], hosts: [], needs: [],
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
  const { parameters } = weather.skill.tools.today!
  assert.deepEqual(checkArguments({ city: ' Lagos ', days: '1,000', extra: 1 }, parameters), { ok: { city: 'Lagos', days: 1000 } })
  assert.match((checkArguments({ days: 3 }, parameters) as { wrong: string }).wrong, /"city" must be a string/)
  assert.match((checkArguments({ city: 'x', days: 'many' }, parameters) as { wrong: string }).wrong, /"days" must be a number/)
})

async function play(replies: Reply[], rounds = 5) {
  const seen: { messages: Message[]; tools: number }[] = []
  runs = 0
  const outcome = await work({
    messages: [{ role: 'user', content: 'q' }], skills: [weather], host, rounds, stopped: () => false,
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
  const agents = new Agents(store, async (goal, onStep, stopped) => {
    assert.equal(++together, 1)
    for (let i = 0; i < (goal === 'long' ? 100 : 2) && !stopped(); i++) await wait(5)
    together--
    if (goal === 'bad') throw new Error('broken')
    onStep([])
    return { thought: '', answer: `did ${goal}`, steps: [], forgot: 0, done: reply('').done }
  }, async () => {})
  for (const goal of ['a', 'bad', 'long']) await agents.start(goal)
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
  await assert.rejects(later.start('  '), /needs a goal/)
})
