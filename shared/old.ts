import type { AppHost } from './host.ts'

type Old = { memories: string[] } | { talks: { question: string; answer: string }[] }

const KINDS: Record<string, string> = { preferences: 'I prefer', projects: 'Project', relationships: 'Someone I know', wishes: 'I wish' }
const NOT_OLD = 'This is not a file of the old Stella. Choose long_term.json or chat_history.json from its memory folder.'

/** Reads `long_term.json` or `chat_history.json` of the first Stella, which was written in Python. */
export function readOld(json: string): Old {
  let data: unknown
  try { data = JSON.parse(json) } catch { throw new Error(NOT_OLD) }
  if (Array.isArray(data)) {
    const talks: { question: string; answer: string }[] = []
    for (const part of data as ({ role?: unknown; content?: unknown } | null)[]) {
      const { role, content } = part ?? {}
      if (typeof content !== 'string' || !content.trim()) continue
      if (role === 'user') talks.push({ question: content.trim(), answer: '' })
      else if (role === 'assistant' && talks.length && !talks.at(-1)!.answer) talks.at(-1)!.answer = content.trim()
    }
    const whole = talks.filter(({ answer }) => answer)
    if (whole.length === 0) throw new Error(NOT_OLD)
    return { talks: whole }
  }
  const memories: string[] = []
  for (const [kind, entries] of Object.entries(data ?? {})) {
    if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) continue
    for (const [key, entry] of Object.entries(entries as Record<string, { value?: unknown } | null>)) {
      const value = entry?.value
      if (typeof value !== 'string' && typeof value !== 'number') continue
      const about = key.replace(/[_-]+/g, ' ').trim()
      memories.push(`${KINDS[kind] ? `${KINDS[kind]}, ` : ''}${KINDS[kind] ? about : about.charAt(0).toUpperCase() + about.slice(1)}: ${String(value).trim()}`.slice(0, 300))
    }
  }
  if (memories.length === 0) throw new Error(NOT_OLD)
  return { memories }
}

/** Adds what a file of the old Stella holds, and says what was added. The file stays as it is. */
export async function bringOver(host: AppHost, json: string): Promise<string> {
  const old = readOld(json)
  if ('memories' in old) {
    let added = 0
    for (const memory of old.memories) if (await host.addMemory(memory)) added++
    return `${added} of ${old.memories.length} memories were added.${added < old.memories.length ? ' Stella knew the others already.' : ''}`
  }
  if (await host.setting('app', 'old-chats')) throw new Error('The old chats were brought over already.')
  let chat: number | null = null
  for (const { question, answer } of old.talks) {
    const begun = await host.begin(chat, question)
    chat = begun.chat
    // Old words must not change what Stella knows today.
    for (const { memory, replaced } of begun.learned) await (replaced === null ? host.forget(memory.id) : host.editMemory(memory.id, replaced))
    await host.finish(begun.turn, { thought: '', answer, steps: [], done: { tokens: 0, seconds: 0, stopped: false, cutShort: false } })
  }
  await host.setSetting('app', 'old-chats', true)
  return `${old.talks.length} questions and answers are now in one chat.`
}
