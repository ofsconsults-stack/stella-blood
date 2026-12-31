import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asked, readAttached, textsOf, withNames } from './attach.ts'

const host = { pdfText: async () => 'From the PDF' }
const bytes = (text: string) => new TextEncoder().encode(text)

test('texts and PDF files are read, others are refused', async () => {
  assert.deepEqual(await readAttached(host, 'a.txt', bytes(' Héllo ')), { name: 'a.txt', text: 'Héllo' })
  assert.equal((await readAttached(host, 'a.pdf', bytes('%PDF-1.7 …'))).text, 'From the PDF')
  await assert.rejects(readAttached(host, 'a.exe', new Uint8Array([77, 90, 0, 1])), /not a\.exe/)
  await assert.rejects(readAttached(host, 'a.txt', bytes('  ')), /empty/)
  await assert.rejects(readAttached(host, 'a.txt', new Uint8Array(21e6)), /20 MB/)
})

test('long files leave room for the chat', () => {
  const files = [{ name: 'a', text: 'x'.repeat(9000) }, { name: 'b', text: 'short' }, { name: 'c', picture: 'data:' }]
  const texts = textsOf(files, 4096)
  assert.ok(texts.length < 4600 && texts.includes('did not fit') && texts.includes('short'))
  assert.ok(!textsOf(files, 0).includes('did not fit'))
  assert.match(asked('Hi (You also remember: tea)', files, 4096), /short[^]*Hi \(You also remember: tea\)$/)
  assert.equal(asked('Hi', [], 4096), 'Hi')
  assert.equal(withNames('Hi', files), 'Hi\n[With a, b, c]')
  assert.equal(withNames('Hi', []), 'Hi')
})
