import type { Skill, SkillHost } from '../../../contracts/skill.ts'

/** Something the user has taught. `shared/assistant.ts` uses it like a guide. */
export interface Taught { name: string; words: string[]; steps: string }
const MOST = 30
const all = async (host: SkillHost) => (await host.store.get<Taught[]>('guides')) ?? []

export const skill: Skill = {
  name: 'teach',
  tools: {
    save: { description: 'Saves how the user wants something done, in their words.', parameters: {
      name: { type: 'string', description: 'A short name' },
      phrases: { type: 'string', description: 'Phrases of a request that call for it, with commas between them' },
      steps: { type: 'string', description: 'What to do, step by step' },
    }, asks: ({ name, phrases, steps }) => `Learn "${name}"?\n\nWhen you say: ${phrases}\n${steps}` },
    list: { description: 'Lists what the user has taught.', parameters: {} },
    forget: { description: 'Deletes something the user has taught.', parameters: { name: { type: 'string', description: 'Its name, from list' } }, asks: ({ name }) => `Forget "${name}"?` },
  },
  operations: {
    async save(host, args) {
      const [name, steps] = [String(args.name).trim(), String(args.steps).trim()]
      const words = String(args.phrases).split(',').map((word) => word.trim()).filter((word) => word.length > 2)
      if (!name || !steps || words.length === 0) return { ok: false, say: 'I need a name, a phrase of at least three letters, and the steps.' }
      if (steps.length > 1500) return { ok: false, say: 'The steps are too long. 1500 letters are allowed.' }
      const others = (await all(host)).filter((one) => one.name.toLowerCase() !== name.toLowerCase())
      if (others.length >= MOST) return { ok: false, say: `I can keep ${MOST}. Let me forget one first.` }
      await host.store.set('guides', [...others, { name, words, steps }])
      return { ok: true, say: `Learned. I will do this when you say ${words.map((word) => `"${word}"`).join(' or ')}.` }
    },
    async list(host) {
      const taught = await all(host)
      return { ok: true, say: taught.length ? taught.map(({ name, words, steps }) => `- ${name} (${words.join(', ')}): ${steps}`).join('\n') : 'You have not taught me anything yet.' }
    },
    async forget(host, { name }) {
      const taught = await all(host)
      const left = taught.filter((one) => one.name.toLowerCase() !== String(name).trim().toLowerCase())
      if (left.length === taught.length) return { ok: false, say: `I don't know anything called "${name}".` }
      await host.store.set('guides', left)
      return { ok: true, say: 'Forgotten.' }
    },
  },
}
