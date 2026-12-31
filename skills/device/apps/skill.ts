import type { Skill } from '../../../contracts/skill.ts'

export const skill: Skill = {
  name: 'apps',
  tools: {
    open: { description: 'Opens a program or app that is installed here.', parameters: { name: { type: 'string', description: 'Its name, such as "Calculator"' } } },
    list: { description: 'Lists installed programs or apps.', parameters: { words: { type: 'string', description: 'Part of the name', optional: true } } },
  },
  operations: {
    async open(host, { name }) {
      return { ok: true, say: `Opened ${await host.apps.open(String(name))}.` }
    },
    async list(host, { words }) {
      const wanted = String(words ?? '').toLowerCase()
      const found = (await host.apps.list()).filter((name) => name.toLowerCase().includes(wanted))
      if (found.length === 0) return { ok: true, say: 'Nothing like that is installed.' }
      return { ok: true, say: `${found.length} are installed: ${found.slice(0, 60).join(', ')}${found.length > 60 ? ' and more' : ''}.` }
    },
  },
}
