import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterName } from './voice.ts'
import { readable, sentences } from './sentences.ts'

test('an answer is spoken sentence by sentence while it is written', () => {
  assert.deepEqual(sentences('Hello there. How', 0, false), { say: ['Hello there.'], to: 12 })
  // More digits may follow the point.
  assert.deepEqual(sentences('It costs 3.', 0, false).say, [])
  assert.deepEqual(sentences('It costs 3.5 euros. ', 0, false).say, ['It costs 3.5 euros.'])
  assert.deepEqual(sentences('Ask Dr. Smith. Now', 0, true).say, ['Ask Dr. Smith.', 'Now'])
  assert.deepEqual(sentences('1. First\n2. Second\n', 0, false).say, ['First', 'Second'])
  let [at, all] = [0, [] as string[]]
  const answer = 'Here it is:\n\n```js\nlet a = 1. \n```\n\nThat was **all**. 🎉'
  for (let end = 1; end <= answer.length; end++) {
    const { say, to } = sentences(answer.slice(0, end), at, end === answer.length)
    at = to
    all = all.concat(say)
  }
  assert.deepEqual(all, ['Here it is:', 'The code is on the screen.', 'That was all.'])
})

test('long sentences are cut where a speaker would breathe', () => {
  const { say } = sentences(`${'word '.repeat(40)}end, ${'more '.repeat(40)}. `, 0, false)
  assert.equal(say.length, 2)
  assert.match(say[0]!, /end,$/)
  assert.ok(sentences('x'.repeat(1000), 0, true).say.every((part) => part.length <= 240))
})

test('marks of Markdown are not read out', () => {
  assert.equal(readable('## A [link](https://x.y) and `code_name` at https://a.b'), 'A link and code_name at a link')
  assert.equal(readable('| City | Rain |\n|---|---|\n| Lagos | 5 |'), 'City, Rain Lagos, 5')
})

test('Stella only wakes when it is called', () => {
  assert.equal(afterName('Hey Stella, what is 2 plus 2?'), 'what is 2 plus 2?')
  assert.equal(afterName('hey, Stela.'), '')
  assert.equal(afterName('Stella! Stop'), 'Stop')
  assert.equal(afterName('OK Stella 5 minutes'), '5 minutes')
  for (const other of ['We met Stella yesterday', 'Stellar work', 'Hey Bella', '']) assert.equal(afterName(other), null, other)
})
