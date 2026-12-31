import type { Skill } from '../../../contracts/skill.ts'

const FUNCTIONS: Record<string, (x: number) => number> = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, ln: Math.log, log: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan }

/** Reads a sum from left to right. Nothing in it is ever run as code. */
export function calculate(text: string): number {
  const source = text.toLowerCase().replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').replaceAll('**', '^').replace(/(\d),(?=\d{3}(\D|$))/g, '$1').replace(/% of\b/g, '% *')
  const tokens = source.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+|[-+*/^%()]|\S/g) ?? []
  let at = 0
  const take = (token: string) => (tokens[at] === token ? (at++, true) : false)

  function sum(): number {
    let left = product()
    for (;;) {
      if (take('+')) left += product()
      else if (take('-')) left -= product()
      else return left
    }
  }
  function product(): number {
    let left = signed()
    for (;;) {
      if (take('*')) left *= signed()
      else if (take('/')) {
        const right = signed()
        if (right === 0) throw new Error('A number can\'t be divided by zero.')
        left /= right
      } else return left
    }
  }
  function signed(): number {
    if (take('-')) return -signed()
    if (take('+')) return signed()
    const base = value()
    // 2^3^2 is 2^(3^2), and -2^2 is -(2^2).
    return take('^') ? base ** signed() : base
  }
  function value(): number {
    const token = tokens[at++]
    let result: number
    if (token === '(') {
      result = sum()
      if (!take(')')) throw new Error('A bracket is not closed.')
    } else if (token === 'pi') result = Math.PI
    else if (token !== undefined && Object.hasOwn(FUNCTIONS, token)) {
      if (!take('(')) throw new Error(`"${token}" needs brackets.`)
      result = FUNCTIONS[token]!(sum())
      if (!take(')')) throw new Error('A bracket is not closed.')
    } else if (token !== undefined && /^[\d.]/.test(token)) result = Number(token)
    else throw new Error(token === undefined ? 'The sum is not finished.' : `I can't work with "${token}".`)
    while (take('%')) result /= 100
    return result
  }

  const result = sum()
  if (at < tokens.length) throw new Error(`I can't work with "${tokens[at]}" there.`)
  if (!Number.isFinite(result)) throw new Error('That has no answer that I can write as a number.')
  return Number(result.toPrecision(12))
}

export const skill: Skill = {
  name: 'calculator',
  tools: { solve: { description: 'Works out a sum exactly. Use it for all arithmetic.', parameters: { sum: { type: 'string', description: 'Such as "15% * 80", "(3 + 4) / 2" or "sqrt(2) ^ 3"' } } } },
  operations: { async solve(_, { sum }) { return { ok: true, say: `${sum} = ${calculate(String(sum))}` } } },
}
