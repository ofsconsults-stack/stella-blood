import type { Skill } from '../../../contracts/skill.ts'

const LETTERS = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const SIGNS = '!#%+-=?@_'
const HASHES: [RegExp, string][] = [
  [/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/, 'bcrypt, which is good for passwords'], [/^\$argon2(id|i|d)\$/, 'Argon2, which is good for passwords'], [/^\$6\$/, 'SHA-512 crypt, from a Linux system'], [/^\$5\$/, 'SHA-256 crypt, from a Linux system'], [/^\$1\$/, 'MD5 crypt, which is weak'],
  [/^\$y\$/, 'yescrypt, from a newer Linux system'], [/^[a-f0-9]{32}$/i, 'MD5 or NTLM, both weak for passwords'], [/^[a-f0-9]{40}$/i, 'SHA-1, weak for passwords'], [/^[a-f0-9]{64}$/i, 'SHA-256 or SHA3-256'], [/^[a-f0-9]{128}$/i, 'SHA-512 or SHA3-512'],
]

/** Every character is equally likely. */
export function make(length: number, signs: boolean): string {
  const from = signs ? LETTERS + SIGNS : LETTERS
  const result: string[] = []
  while (result.length < length) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0]!
    if (byte < 256 - (256 % from.length)) result.push(from[byte % from.length]!)
  }
  return result.join('')
}

export const skill: Skill = {
  name: 'passwords',
  tools: {
    make: { description: 'Makes a random password.', parameters: { length: { type: 'number', description: 'From 12 to 64. 20 if left out.', optional: true }, signs: { type: 'boolean', description: 'Whether to use signs such as ! and #', optional: true } } },
    identify: { description: 'Says what kind of hash a text is.', parameters: { hash: { type: 'string', description: 'The hash' } } },
  },
  operations: {
    async make(_, { length, signs }) {
      return { ok: true, say: `${make(Math.min(64, Math.max(12, Math.round(Number(length ?? 20)))), signs !== false)}\nThis chat is saved, so keep it in a password manager and delete the chat.` }
    },
    async identify(_, { hash }) {
      const kind = HASHES.find(([shape]) => shape.test(String(hash).trim()))?.[1]
      return kind ? { ok: true, say: `This looks like ${kind}.` } : { ok: false, say: 'This is no kind of hash that I know.' }
    },
  },
}
