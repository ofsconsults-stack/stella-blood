import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Contact { name: string; email?: string; phone?: string; company?: string; state: string; notes: string[] }
const STATES = ['new', 'contacted', 'interested', 'customer', 'lost']
const all = async (host: SkillHost) => (await host.store.get<Contact[]>('contacts')) ?? []
const optional = (description: string) => ({ type: 'string' as const, description, optional: true })

export const skill: Skill = {
  name: 'contacts',
  tools: {
    save: { description: 'Adds a contact, or changes the one with this name.', parameters: {
      name: { type: 'string', description: 'Full name' }, email: optional('Email address'), phone: optional('Phone number'), company: optional('Company'),
      state: { ...optional('Where the deal stands'), enum: STATES }, note: optional('Something to add to the notes'),
    } },
    find: { description: 'Finds contacts by any word, such as a name, company or state.', parameters: { words: optional('Leave out for all') } },
    delete: { description: 'Deletes a contact.', parameters: { name: { type: 'string', description: 'Full name' } }, asks: ({ name }) => `Delete the contact ${name}?` },
  },
  operations: {
    async save(host, { name, note, ...changes }) {
      const contacts = await all(host)
      const known = contacts.find((c) => c.name.toLowerCase() === String(name).toLowerCase())
      const contact: Contact = { state: 'new', ...known, ...changes, name: known?.name ?? String(name), notes: [...(known?.notes ?? []), ...(note ? [`${new Date().toLocaleDateString('sv')}: ${note}`] : [])] }
      await host.store.set('contacts', known ? contacts.map((c) => (c === known ? contact : c)) : [...contacts, contact])
      return { ok: true, say: `${known ? 'Changed' : 'Added'} ${contact.name}.` }
    },
    async find(host, { words }) {
      const wanted = String(words ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const found = (await all(host)).filter((c) => wanted.every((word) => Object.values(c).flat().join(' ').toLowerCase().includes(word)))
      const lines = found.slice(0, 15).map(({ notes, ...c }) => `${Object.values(c).join(', ')}${notes.length ? `. Notes: ${notes.slice(-3).join('; ')}` : ''}`)
      return { ok: true, say: found.length ? `${found.length} found.\n${lines.join('\n')}` : 'No contact fits.' }
    },
    async delete(host, { name }) {
      const contacts = await all(host)
      const rest = contacts.filter((c) => c.name.toLowerCase() !== String(name).toLowerCase())
      if (rest.length === contacts.length) return { ok: false, say: `There is no contact ${name}.` }
      await host.store.set('contacts', rest)
      return { ok: true, say: 'Deleted.' }
    },
  },
}
