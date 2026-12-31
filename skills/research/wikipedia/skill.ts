import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Answer { query?: { pages: { index: number; title: string; extract?: string }[] } }

export const skill: Skill = {
  name: 'wikipedia',
  tools: { search: { description: 'Looks up a subject in Wikipedia.', parameters: { subject: { type: 'string', description: 'What to look up, in a few words' } } } },
  operations: {
    async search(host, { subject }) {
      const { query } = await getJson<Answer>(host, 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrlimit=3'
        + `&prop=extracts&exintro=1&explaintext=1&exlimit=3&gsrsearch=${encodeURIComponent(String(subject))}`)
      const pages = (query?.pages ?? []).sort((a, b) => a.index - b.index)
      const best = pages.find((page) => page.extract)
      if (!best) return { ok: false, say: `Wikipedia has nothing about "${subject}".` }
      const others = pages.filter((page) => page !== best).map((page) => page.title)
      const text = best.extract!.trim()
      return { ok: true, say: `Wikipedia, "${best.title}": ${text.length > 1000 ? `${text.slice(0, 1000)}…` : text}${others.length ? `\nOther articles: ${others.join(', ')}` : ''}` }
    },
  },
}
