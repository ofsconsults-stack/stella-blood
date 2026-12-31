import assert from 'node:assert/strict'
import test from 'node:test'
import type { Assistant } from './assistant.ts'
import { Chat, footnote } from './chat.ts'
import type { AppHost } from './host.ts'

const done = { tokens: 41, seconds: 2, stopped: false, cutShort: false }

test('a chat shows a reply while it is written, and what the message taught', async () => {
  const forgotten: number[] = []
  const seen: string[] = []
  const learned = [{ memory: { id: 5, text: 'I like tea' }, replaced: null }]
  const assistant = { ask: async (ask: Parameters<Assistant['ask']>[0]) => {
    ask.onBegin({ chat: 3, turn: 1, learned, messages: [] })
    ask.onRound()
    for (const text of ['Let me ', 'look.']) ask.onEvent({ kind: 'answer', text })
    ask.onRound()
    ask.onEvent({ kind: 'answer', text: 'Hi' })
    return { thought: '', answer: 'Hi.', steps: [], forgot: 0, done }
  } } as unknown as Assistant
  const chat = new Chat(assistant, { forget: async (id: number) => { forgotten.push(id) } } as unknown as AppHost)
  chat.subscribe(() => seen.push(chat.state().turns[0]?.answer ?? ''))
  const sending = chat.send('Hello', false)
  assert.equal(chat.state().busy, true)
  chat.clear()
  assert.equal(chat.state().turns.length, 1)
  await sending
  const { id, turns, busy, version } = chat.state()
  assert.deepEqual([id, busy, version, turns[0]!.answer, footnote(turns[0]!)], [3, false, 1, 'Hi.', '20.0 tokens per second'])
  assert.ok(seen.includes('Let me look.'))
  await chat.undo(turns[0]!.id, learned[0]!)
  assert.deepEqual([forgotten, chat.state().turns[0]!.learned], [[5], []])
})

test('a failure belongs to its message, and the chat goes on', async () => {
  const chat = new Chat({ ask: async () => { throw 'error -10' } } as unknown as Assistant, {
    turns: async () => [{ id: 1, question: 'Q', thought: '', answer: '', steps: [], done: null }],
  } as unknown as AppHost)
  await chat.open(9)
  assert.equal(footnote(chat.state().turns[0]!), 'This question was never answered.')
  await chat.send('Again', false)
  assert.deepEqual([chat.state().turns[1]!.error, chat.state().busy], ['error -10', false])
})
