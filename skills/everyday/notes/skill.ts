import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Note { text: string; date: string }
const all = async (host: SkillHost) => (await host.store.get<Note[]>('notes')) ?? []

export const skill: Skill = {
  name: 'notes',
  tools: {
    add: { description: 'Saves a note.', parameters: { text: { type: 'string', description: 'The whole note' } } },
    find: { description: 'Finds saved notes.', parameters: { words: { type: 'string', description: 'Words in the note. Leave out for the newest notes.', optional: true } } },
    delete: { description: 'Deletes a note.', parameters: { number: { type: 'number', description: 'Its number, from find' } }, asks: ({ number }) => `Delete note ${number}?` },
  },
  operations: {
    async add(host, { text }) {
      await host.store.set('notes', [...await all(host), { text: String(text), date: new Date().toISOString().slice(0, 10) }])
      return { ok: true, say: 'Saved.' }
    },
    async find(host, { words }) {
      const wanted = String(words ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const found = (await all(host)).map((note, i) => ({ ...note, number: i + 1 })).filter((note) => wanted.every((word) => note.text.toLowerCase().includes(word)))
      if (found.length === 0) return { ok: true, say: words ? `No note has "${words}".` : 'There are no notes.' }
      return { ok: true, say: found.slice(-10).reverse().map((note) => `${note.number}. ${note.text} (${note.date})`).join('\n') }
    },
    async delete(host, { number }) {
      const notes = await all(host)
      if (!notes[Number(number) - 1]) return { ok: false, say: `There is no note ${number}.` }
      await host.store.set('notes', notes.toSpliced(Number(number) - 1, 1))
      return { ok: true, say: 'Deleted.' }
    },
  },
}
