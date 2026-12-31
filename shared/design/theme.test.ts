import assert from 'node:assert/strict'
import test from 'node:test'
import { dark, light, type Theme } from './theme.ts'

function brightness(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => { const [x, y] = [brightness(a), brightness(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05) }

const TEXT: [keyof Theme, (keyof Theme)[]][] = [
  ['ink', ['ground', 'raised', 'sunken', 'tint', 'greenTint', 'problemTint', 'warningTint']], ['soft', ['ground', 'raised', 'sunken', 'tint']],
  ['violet', ['ground', 'raised', 'tint']], ['green', ['ground', 'raised', 'greenTint']], ['problem', ['ground', 'raised', 'problemTint']],
  ['warning', ['ground', 'raised', 'warningTint']], ['onViolet', ['violet']],
]

for (const [name, theme] of Object.entries({ light, dark })) {
  test(`text and controls can be read in the ${name} theme`, () => {
    for (const [text, grounds] of TEXT) for (const ground of grounds) assert.ok(contrast(theme[text], theme[ground]) >= 4.5, `${text} on ${ground}: ${contrast(theme[text], theme[ground]).toFixed(2)}`)
    for (const ground of ['ground', 'raised', 'sunken'] as const) assert.ok(contrast(theme.edge, theme[ground]) >= 3, `edge on ${ground}: ${contrast(theme.edge, theme[ground]).toFixed(2)}`)
  })
}
