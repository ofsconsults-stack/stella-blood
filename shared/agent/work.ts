import type { IndexedSkill, Parameter, SkillHost, Tool } from '../../contracts/skill.ts'

export interface Message { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; reasoning_content?: string; tool_calls?: unknown[]; raw?: unknown; /** Data addresses. */ pictures?: string[] }
export interface Call { name: string; arguments: Record<string, unknown> }
export interface Done { tokens: number; seconds: number; stopped: boolean; cutShort: boolean }
/** `raw` is the reply as a cloud provider sent it, which it wants back after a tool was used. */
export interface Reply { thought: string; answer: string; calls: Call[]; raw?: unknown; forgot: number; done: Done }
export interface Step { skill: string; operation: string; arguments: Record<string, unknown>; ok: boolean; say: string }

export interface Outcome { thought: string; answer: string; steps: Step[]; forgot: number; done: Done }

interface Offered { skill: IndexedSkill; operation: string; tool: Tool }

interface Work {
  messages: Message[]
  skills: IndexedSkill[]
  /** Every skill gets its own part of the storage. */
  hostFor(skill: string): SkillHost
  /** Asks the user. `tool` tells apart what they may allow for good. */
  approve(tool: string, question: string): Promise<boolean>
  /** How often the model may use tools before it must answer. */
  rounds: number
  generate(messages: Message[], tools: object[]): Promise<Reply>
  onStep?(steps: Step[]): void
  stopped(): boolean
}

/** Tool results must fit in a small model's context, together with the chat. */
const MAX_RESULT = 1500
/** Some MCP servers have more tools than fit in a small model's context. */
const MAX_TOOLS = 8

/** Small models sometimes say what they are going to do, and then stop. */
const PROMISE = /^\W*(?:(?:sure|okay|ok|of course|certainly|alright)\W+)?(?:I['’]ll|I will|I['’]m going to|I am going to|let me(?! know)|one moment|allow me to)\b[^\n]{0,200}\s*$/i

const nameOf = ({ skill, operation }: Offered) => `${skill.name}_${operation}`

function describe(offered: Offered): object {
  const { description, parameters, schema } = offered.tool
  if (schema) return { type: 'function', function: { name: nameOf(offered), description, parameters: schema } }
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

/** Local models write every value as text, but servers are strict about the kinds in their schema. */
export function fitSchema(given: Record<string, unknown>, schema: unknown): Record<string, unknown> {
  const properties = (schema as { properties?: Record<string, { type?: string | string[] }> } | undefined)?.properties ?? {}
  return Object.fromEntries(Object.entries(given).map(([key, value]) => {
    const types = [(Object.hasOwn(properties, key) ? properties[key]?.type : undefined) ?? []].flat()
    if (typeof value !== 'string' || types.length === 0 || types.includes('string')) return [key, value]
    try {
      const read: unknown = JSON.parse(value.replace(/^(True|False)$/, (word) => word.toLowerCase()))
      const kind = Array.isArray(read) ? 'array' : read === null ? 'null' : typeof read
      return [key, types.includes(kind) || (kind === 'number' && types.includes('integer')) ? read : value]
    } catch {
      return [key, value]
    }
  }))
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

/** The tools whose name and description share the most words with the request. */
function fitting(tools: Offered[], request: string): Offered[] {
  if (tools.length <= MAX_TOOLS) return tools
  const wanted = new Set(request.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
  const score = ({ operation, tool }: Offered) => (`${operation} ${tool.description}`.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => wanted.has(word)).length
  return tools.map((tool) => ({ tool, score: score(tool) })).sort((a, b) => b.score - a.score).slice(0, MAX_TOOLS).map(({ tool }) => tool)
}

async function carryOut(call: Call, offered: Offered[], { hostFor, approve }: Work): Promise<Step> {
  const found = offered.find((tool) => nameOf(tool) === call.name)
  const step = { skill: found?.skill.name ?? '', operation: found?.operation ?? call.name, arguments: call.arguments }
  if (!found) return { ...step, ok: false, say: `There is no tool "${call.name}". You can use: ${offered.map(nameOf).join(', ')}.` }
  const checked = found.tool.schema ? { ok: fitSchema(call.arguments, found.tool.schema) } : checkArguments(call.arguments, found.tool.parameters)
  if ('wrong' in checked) return { ...step, ok: false, say: checked.wrong }
  try {
    const question = found.tool.asks?.(checked.ok)
    if (question && !await approve(nameOf(found), question)) return { ...step, arguments: checked.ok, ok: false, say: 'The user said no. Don\'t try this again.' }
    const { ok, say } = await found.skill.skill!.operations[found.operation]!(hostFor(found.skill.name), checked.ok)
    return { ...step, arguments: checked.ok, ok, say: say.length > MAX_RESULT ? `${say.slice(0, MAX_RESULT)}…` : say }
  } catch (error) {
    return { ...step, arguments: checked.ok, ok: false, say: `It didn't work: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Lets the model use tools until it answers. It always ends, and never hides that a tool failed. */
export async function work(job: Work): Promise<Outcome> {
  const { messages, skills, rounds, generate, onStep, stopped } = job
  const request = messages.at(-1)!
  const offered = skills.flatMap((skill) => fitting(Object.entries(skill.skill?.tools ?? {}).map(([operation, tool]) => ({ skill, operation, tool })), request.content))
  // A guide goes with the request and not to the start, so that the engine can go on from the chat that it has already read.
  const guides = skills.flatMap((skill) => skill.guide ?? [])
  const all = [...messages.slice(0, -1), { ...request, content: [request.content, ...guides.map((guide) => `How to do this well:\n${guide}`)].join('\n\n') }]
  const steps: Step[] = []
  const thoughts: string[] = []
  const before = new Map<string, Step>()
  let [tokens, seconds, forgot] = [0, 0, 0]
  let reminded = 0

  for (let round = 0; ; round++) {
    const last = round >= rounds
    const reply = await generate(all, last ? [] : offered.map(describe))
    tokens += reply.done.tokens
    seconds += reply.done.seconds
    forgot = Math.max(forgot, reply.forgot)
    if (reply.thought.trim()) thoughts.push(reply.thought.trim())
    const calls = last || offered.length === 0 ? [] : reply.calls
    if (calls.length === 0 && offered.length > 0 && !last && reminded < 2 && steps.length === 0 && !reply.done.stopped && !stopped() && PROMISE.test(reply.answer)) {
      // Small models sometimes announce a tool twice before they use it.
      const now = reminded++ === 0 ? 'Go ahead and use the tool now.' : `Don't write about it. Call ${offered.map(nameOf).join(' or ')} now.`
      all.push({ role: 'assistant', content: reply.answer.trim() }, { role: 'user', content: now })
      continue
    }
    if (calls.length === 0 || reply.done.stopped || stopped()) {
      const done = { ...reply.done, tokens, seconds, stopped: reply.done.stopped || stopped() }
      return { thought: thoughts.join('\n\n'), answer: reply.answer, steps, forgot, done }
    }
    all.push({ role: 'assistant', content: reply.answer.trim(), tool_calls: calls.map((call) => ({ type: 'function', function: call })), ...(reply.raw ? { raw: reply.raw } : {}) })
    for (const [i, call] of calls.entries()) {
      // Small models repeat themselves. The same call would only give the same result.
      const key = JSON.stringify([call.name, call.arguments])
      const known = before.get(key)
      const step = known ?? await carryOut(call, offered, job)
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
