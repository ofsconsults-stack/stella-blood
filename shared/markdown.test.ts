import assert from 'node:assert/strict'
import test from 'node:test'
import { blocksOf, spansOf } from './markdown.ts'

test('styles, links and pictures inside a line', () => {
  assert.deepEqual(spansOf('a **b *c*** `d*e*` [f](https://x.y "t") [g](javascript:1) ![h](https://spy.example/p) 2*3*4 snake_case_name'), [
    { text: 'a ' }, { text: 'b ', bold: true }, { text: 'c', bold: true, italic: true }, { text: ' ' }, { text: 'd*e*', code: true }, { text: ' ' }, { text: 'f', link: 'https://x.y' }, { text: ' ' },
    { text: 'g' }, { text: ' ' }, { text: '[Picture: h]', italic: true }, { text: ' 2*3*4 snake_case_name' },
  ])
  assert.deepEqual(spansOf('**open'), [{ text: '**open' }])
})

test('blocks, also while the end is missing', () => {
  const kinds = (text: string) => blocksOf(text).map((block) => block.kind)
  assert.deepEqual(kinds('# T\none\ntwo\n\n- a\n  - b\n2) c\n> q\n---\n```js\nx = 1\n'), ['heading', 'text', 'item', 'item', 'item', 'quote', 'line', 'code'])
  assert.deepEqual(blocksOf('one\ntwo'), [{ kind: 'text', spans: [{ text: 'one two' }] }])
  assert.deepEqual(blocksOf('- a\n  - b\n2) c').map((block) => block.kind === 'item' && [block.depth, block.mark]), [[0, ''], [1, ''], [0, '2.']])
  assert.deepEqual(blocksOf('```\na\n\nb'), [{ kind: 'code', text: 'a\n\nb' }])
  assert.deepEqual(blocksOf('|a|b|\n|-|-|\n|1|**2**|\nend').map((block) => (block.kind === 'table' ? block.rows : block.kind)), [[[[{ text: 'a' }], [{ text: 'b' }]], [[{ text: '1' }], [{ text: '2', bold: true }]]], 'text'])
})
