import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Idea { activity: string; type: string; participants: number; duration: string; accessibility: string }
const KINDS = ['education', 'recreational', 'social', 'charity', 'cooking', 'relaxation', 'busywork']

export const skill: Skill = {
  name: 'ideas',
  tools: { suggest: { description: 'Suggests activities.', parameters: { kind: { type: 'string', enum: KINDS, description: 'What kind of activity', optional: true } } } },
  operations: {
    async suggest(host, { kind }) {
      const ideas = kind ? await getJson<Idea[]>(host, `https://bored-api.appbrewery.com/filter?type=${kind}`) : [await getJson<Idea>(host, 'https://bored-api.appbrewery.com/random')]
      const some = ideas.map((idea) => ({ idea, order: Math.random() })).sort((a, b) => a.order - b.order).slice(0, 3)
      return { ok: true, say: some.map(({ idea }) => `- ${idea.activity} (${idea.type}, for ${idea.participants}, takes ${idea.duration})`).join('\n') }
    },
  },
}
