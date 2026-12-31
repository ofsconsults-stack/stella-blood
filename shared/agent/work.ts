import type { Parameter, SkillHost, Tool } from '../../contracts/skill.ts'
import type { IndexedSkill } from './pick.ts'

export interface Message { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; reasoning_content?: string; tool_calls?: unknown[] }
export interface Call { name: string; arguments: Record<string, unknown> }
export interface Done { tokens: number; seconds: number; stopped: boolean; cutShort: boolean }
export interface Reply { thought: string; answer: string; calls: Call[]; forgot: number; done: Done }
export interface Step { skill: string; operation: string; arguments: Record<string, unknown>; ok: boolean; say: string }

export interface Outcome { thought: string; answer: string; steps: Step[]; forgot: number; done: Done }

interface Offered { skill: IndexedSkill; operation: string; tool: Tool }

interface Work {
  messages: Message[]
  skills: IndexedSkill[]
  host: SkillHost
  /** How often the model may use tools before it must answer. */
  rounds: number
  generate(messages: Message[], tools: object[]): Promise<Reply>
  onStep?(steps: Step[]): void
  stopped(): boolean
}

/** Tool results must fit in a small model's context, together with the chat. */
const MAX_RESULT = 1500

const nameOf = ({ skill, operation }: Offered) => `${skill.name}_${operation}`

function describe(offered: Offered): object {
  const { description, parameters } = offered.tool
  const properties = Object.fromEntries(Object.entries(parameters).map(([key, { optional: _, ...schema }]) => [key, schema]))
  const required = Object.keys(parameters).filter((key) => !parameters[key]!.optional)
  return { type: 'function', function: { name: nameOf(offered), description, parameters: { type: 'object', properties, required } } }
}

function convert(value: unknown, { type, enum: options }: Parameter): string | number | boolean | undefined {
  if (type === 'number') {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value.replaceAll(',', '')) : value
    return typeof number === 'number' && Number.isFinite(number) ? number : undefined
  }
  if (type === 'boolean') return value === true || value === 'true' ? true : value === false || value === 'false' ? false : undefined
  const text = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
  if (options) return options.find((option) => option.toLowerCase() === text.toLowerCase())
  return text || undefined
}

/** Models write numbers as text and leave things out. Returns what is wrong, in words for the model. */
export function checkArguments(given: Record<string, unknown>, parameters: Record<string, Parameter>): { ok: Record<string, unknown> } | { wrong: string } {
  const ok: Record<string, unknown> = {}
  for (const [key, parameter] of Object.entries(parameters)) {
    const missing = given[key] === undefined || given[key] === null || given[key] === ''
    if (missing && parameter.optional) continue
    const value = missing ? undefined : convert(given[key], parameter)
    if (value === undefined) {
      const kind = parameter.enum ? `one of: ${parameter.enum.join(', ')}` : `a ${parameter.type}`
      return { wrong: `"${key}" must be ${kind}. ${parameter.description}` }
    }
    ok[key] = value
  }
  return { ok }
}

async function carryOut(call: Call, offered: Offered[], host: SkillHost): Promise<Step> {
  const found = offered.find((tool) => nameOf(tool) === call.name)
  const step = { skill: found?.skill.name ?? '', operation: found?.operation ?? call.name, arguments: call.arguments }
  if (!found) return { ...step, ok: false, say: `There is no tool "${call.name}". You can use: ${offered.map(nameOf).join(', ')}.` }
  const checked = checkArguments(call.arguments, found.tool.parameters)
  if ('wrong' in checked) return { ...step, ok: false, say: checked.wrong }
  try {
    const { ok, say } = await found.skill.skill.operations[found.operation]!(host, checked.ok)
    return { ...step, arguments: checked.ok, ok, say: say.length > MAX_RESULT ? `${say.slice(0, MAX_RESULT)}…` : say }
  } catch (error) {
    return { ...step, arguments: checked.ok, ok: false, say: `It didn't work: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Lets the model use tools until it answers. It always ends, and never hides that a tool failed. */
export async function work({ messages, skills, host, rounds, generate, onStep, stopped }: Work): Promise<Outcome> {
  const offered = skills.flatMap((skill) => Object.entries(skill.skill.tools).map(([operation, tool]) => ({ skill, operation, tool })))
  const all = [...messages]
  const steps: Step[] = []
  const thoughts: string[] = []
  const before = new Map<string, Step>()
  let [tokens, seconds, forgot] = [0, 0, 0]

  for (let round = 0; ; round++) {
    const last = round >= rounds
    const reply = await generate(all, last ? [] : offered.map(describe))
    tokens += reply.done.tokens
    seconds += reply.done.seconds
    forgot = Math.max(forgot, reply.forgot)
    if (reply.thought.trim()) thoughts.push(reply.thought.trim())
    const calls = last || offered.length === 0 ? [] : reply.calls
    if (calls.length === 0 || reply.done.stopped || stopped()) {
      const done = { ...reply.done, tokens, seconds, stopped: reply.done.stopped || stopped() }
      return { thought: thoughts.join('\n\n'), answer: reply.answer, steps, forgot, done }
    }
    all.push({ role: 'assistant', content: reply.answer.trim(), tool_calls: calls.map((call) => ({ type: 'function', function: call })) })
    for (const [i, call] of calls.entries()) {
      // Small models repeat themselves. The same call would only give the same result.
      const key = JSON.stringify([call.name, call.arguments])
      const known = before.get(key)
      const step = known ?? await carryOut(call, offered, host)
      if (!known) {
        before.set(key, step)
        steps.push(step)
        onStep?.([...steps])
      }
      let content = `${step.ok ? '' : 'Error: '}${known ? 'You already did this. The result was: ' : ''}${step.say}`
      if (round + 1 >= rounds && i === calls.length - 1) content += '\n\nThat was the last tool you could use. Answer now with what you found, and say what is missing.'
      all.push({ role: 'tool', content })
      if (stopped()) break
    }
  }
}
