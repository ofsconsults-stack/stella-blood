import type { Skill } from '../../../contracts/skill.ts'
import { pageText } from '../../lib/text.ts'

const PART = 1300
const full = (address: unknown) => (/^https?:\/\//i.test(String(address)) ? String(address) : `https://${address}`)

export const skill: Skill = {
  name: 'web',
  tools: {
    open: {
      description: 'Reads a web page.',
      parameters: {
        address: { type: 'string', description: 'The whole address' },
        part: { type: 'number', description: 'Which part of a long page. 1 is the start.', optional: true },
      },
      asks: ({ address }) => `Open ${full(address)}?`,
    },
  },
  operations: {
    async open(host, { address, part }) {
      const page = await host.web.read(full(address))
      const { title, text } = page.kind.includes('html') ? pageText(page.text) : { title: '', text: page.text }
      if (!text) return { ok: false, say: 'The page has no text. It may need a browser.' }
      const parts = Math.ceil(text.length / PART)
      const number = Math.min(parts, Math.max(1, Math.round(Number(part ?? 1))))
      return { ok: true, say: `${title || page.url} (part ${number} of ${parts})\n${text.slice((number - 1) * PART, number * PART)}` }
    },
  },
}
