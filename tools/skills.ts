/**
 * Collects every desktop/skills/<name>/SKILL.md into an index, and into the list of addresses that the app may reach.
 * Run it after adding or changing a skill: npm run skills
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { SkillInfo } from '../contracts/skill.ts'

const root = new URL('../desktop/', import.meta.url)

export function readInfo(text: string): SkillInfo {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]
  if (!header) throw new Error('SKILL.md must start with a header between two lines of ---')
  const fields = new Map([...header.matchAll(/^(\w+): *(.*)$/gm)].map((match) => [match[1]!, match[2]!.trim()]))
  const list = (key: string) => (fields.get(key) ?? '').replace(/^\[|\]$/g, '').split(',').map((item) => item.trim()).filter(Boolean)
  const [name, description] = [fields.get('name'), fields.get('description')]
  if (!name || !description) throw new Error('SKILL.md needs a name and a description')
  return { name, description, keywords: list('keywords'), hosts: list('hosts'), needs: list('needs') as SkillInfo['needs'] }
}

export function generate(): Record<string, string> {
  const folders = readdirSync(new URL('skills/', root), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const infos = folders.map((folder) => {
    const info = readInfo(readFileSync(new URL(`skills/${folder}/SKILL.md`, root), 'utf8'))
    if (info.name !== folder) throw new Error(`The skill in ${folder} calls itself ${info.name}`)
    return info
  })
  const note = 'Made by tools/skills.ts. Don\'t edit.'
  return {
    'skills/index.ts': [
      `// ${note}`,
      'import type { IndexedSkill } from \'../../shared/agent/pick.ts\'',
      ...infos.map(({ name }) => `import { skill as ${name} } from './${name}/skill.ts'`),
      '',
      'export const skills: IndexedSkill[] = [',
      ...infos.map((info) => `  { ...${JSON.stringify(info)}, skill: ${info.name} },`),
      ']',
      '',
    ].join('\n'),
    'src-tauri/capabilities/skills.json': `${JSON.stringify({
      $schema: '../gen/schemas/desktop-schema.json',
      identifier: 'skills',
      description: `The only internet addresses that skills can reach. ${note}`,
      windows: ['main'],
      permissions: [{ identifier: 'http:default', allow: [...new Set(infos.flatMap((info) => info.hosts))].sort().map((host) => ({ url: `https://${host}/*` })) }],
    }, null, 2)}\n`,
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  for (const [file, text] of Object.entries(generate())) writeFileSync(new URL(file, root), text)
}
