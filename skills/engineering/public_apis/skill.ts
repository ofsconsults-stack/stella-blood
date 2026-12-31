import type { Skill } from '../../../contracts/skill.ts'

export const skill: Skill = {
  name: 'public_apis',
  tools: { find: { description: 'Finds public APIs about a subject.', parameters: { subject: { type: 'string', description: 'One or two words, such as weather' } } } },
  operations: {
    async find(host, { subject }) {
      const { text } = await host.web.read('https://raw.githubusercontent.com/public-apis/public-apis/master/README.md')
      const words = String(subject).toLowerCase().split(/\s+/)
      let group = ''
      const found = text.split('\n').flatMap((line) => {
        if (line.startsWith('### ')) group = line.slice(4).trim()
        const [, name, url, about, auth] = /^\| *\[([^\]]+)\]\(([^)]+)\) *\| *([^|]*?) *\| *`?([^|`]*)`? *\|/.exec(line) ?? []
        return name && words.every((word) => `${group} ${name} ${about}`.toLowerCase().includes(word)) ? [`- [${name}](${url}): ${about}. Key: ${auth?.trim() || 'No'}`] : []
      })
      return { ok: true, say: found.length ? `${found.length} found.\n${found.slice(0, 8).join('\n')}` : `The list has nothing about "${subject}".` }
    },
  },
}
