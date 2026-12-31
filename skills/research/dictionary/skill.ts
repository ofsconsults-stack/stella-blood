import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

type Entries = { word: string; meanings: { partOfSpeech: string; synonyms: string[]; definitions: { definition: string; example?: string }[] }[] }[]

export const skill: Skill = {
  name: 'dictionary',
  tools: { define: { description: 'Looks up what an English word means, and its synonyms.', parameters: { word: { type: 'string', description: 'One English word' } } } },
  operations: {
    async define(host, { word }) {
      const entries = await getJson<Entries>(host, `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(String(word).toLowerCase())}`, { 404: `The dictionary doesn't have "${word}".` })
      const lines = entries.flatMap((entry) => entry.meanings).slice(0, 4).map((meaning) => {
        const { definition, example } = meaning.definitions[0]!
        return `- ${meaning.partOfSpeech}: ${definition}${example ? ` Example: "${example}"` : ''}${meaning.synonyms.length ? ` Synonyms: ${meaning.synonyms.slice(0, 5).join(', ')}.` : ''}`
      })
      return { ok: true, say: `${entries[0]!.word}\n${lines.join('\n')}` }
    },
  },
}
