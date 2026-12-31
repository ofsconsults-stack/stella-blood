import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppHost } from './host.ts'
import { bringOver, readOld } from './old.ts'

test('the memory of the old Stella is read', () => {
  const old = JSON.stringify({ identity: { name: { value: 'Ada', updated: '2026-01-01' }, age: { value: 36 } }, preferences: { favorite_color: { value: 'violet' } }, notes: {}, sessions: [{ date: 'x', summary: 'y' }] })
  assert.deepEqual(readOld(old), { memories: ['Name: Ada', 'Age: 36', 'I prefer, favorite color: violet'] })
  for (const wrong of ['no JSON', '{}', '[]', 'null', '7', '{"a":{"b":null}}', '[null]']) assert.throws(() => readOld(wrong), /not a file of the old Stella/)
})

test('old chats are saved once, and teach nothing', async () => {
  const seen: unknown[] = []
  let brought: unknown = null
  const host = {
    setting: async () => brought, setSetting: async (_scope: string, _key: string, value: unknown) => { brought = value },
    begin: async (chat: number | null, question: string) => { seen.push([chat, question]); return { chat: 5, turn: seen.length, learned: question.includes('Ada') ? [{ memory: { id: 1, text: 'Ada' }, replaced: 'Eve' }] : [], messages: [] } },
    finish: async (_turn: number, { answer }: { answer: string }) => { seen.push(answer) },
    editMemory: async (id: number, text: string) => { seen.push([id, text]) },
  } as unknown as AppHost
  const file = JSON.stringify([{ role: 'assistant', content: 'Hello' }, { role: 'user', content: 'I am Ada' }, { role: 'assistant', content: 'Hi' }, { role: 'user', content: 'Lost' }, { role: 'user', content: 'Two' }, { role: 'assistant', content: '2' }])
  assert.match(await bringOver(host, file), /^2 questions/)
  assert.deepEqual(seen, [[null, 'I am Ada'], [1, 'Eve'], 'Hi', [5, 'Two'], '2'])
  await assert.rejects(bringOver(host, file), /already/)
})
