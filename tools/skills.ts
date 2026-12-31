/**
 * Collects every skills/<group>/<name>/SKILL.md into an index for each platform, and into the list of addresses that the
 * desktop app may reach. Run it after adding or changing a skill: npm run skills
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { SkillInfo } from '../contracts/skill.ts'

const root = new URL('../', import.meta.url)
const NEEDS = ['lan', 'secrets', 'store', 'agents', 'files', 'web', 'system', 'open', 'apps', 'terminal', 'folders', 'phone', 'notify', 'control']
const PLATFORMS = ['desktop', 'mobile'] as const
/** A guide goes to a small model together with the chat. */
const LONGEST_GUIDE = 1500

export interface Source { info: SkillInfo; body: string; folder: string; code: boolean }

export function readInfo(text: string, group: string): { info: SkillInfo; body: string } {
  const [, header, body] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text) ?? []
  if (!header) throw new Error('SKILL.md must start with a header between two lines of ---')
  const fields = new Map([...header.matchAll(/^(\w+): *(.*)$/gm)].map((match) => [match[1]!, match[2]!.trim()]))
  const list = (key: string) => (fields.get(key) ?? '').replace(/^\[|\]$/g, '').split(',').map((item) => item.trim()).filter(Boolean)
  const [name, description] = [fields.get('name'), fields.get('description')]
  if (!name || !description) throw new Error('SKILL.md needs a name and a description')
  const unknown = [...list('needs').filter((need) => !NEEDS.includes(need)), ...list('platforms').filter((p) => !PLATFORMS.includes(p as never))]
  if (unknown.length > 0) throw new Error(`${name} has unknown words in its header: ${unknown.join(', ')}`)
  const info: SkillInfo = { name, description, keywords: list('keywords'), hosts: list('hosts'), needs: list('needs') as SkillInfo['needs'], uses: list('uses'), group, platforms: list('platforms') as SkillInfo['platforms'] }
  return { info: { ...info, ...(fields.has('key') && { key: fields.get('key')! }) }, body: body!.replaceAll('\r', '').trim() }
}

export function readSkills(): Source[] {
  const folders = (path: string) => readdirSync(new URL(path, root), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  return folders('skills/').filter((group) => group !== 'lib').flatMap((group) => folders(`skills/${group}/`).map((name) => {
    const folder = `${group}/${name}`
    const { info, body } = readInfo(readFileSync(new URL(`skills/${folder}/SKILL.md`, root), 'utf8'), group)
    if (info.name !== name) throw new Error(`The skill in ${folder} calls itself ${info.name}`)
    const code = existsSync(new URL(`skills/${folder}/skill.ts`, root))
    if (!code && body.length > LONGEST_GUIDE) throw new Error(`The guide ${name} has ${body.length} characters. ${LONGEST_GUIDE} are allowed.`)
    return { info, body, folder, code }
  }))
}

export function generate(): Record<string, string> {
  const all = readSkills()
  const note = 'Made by tools/skills.ts. Don\'t edit.'
  const index = (platform: 'desktop' | 'mobile') => {
    const skills = all.filter(({ info }) => info.platforms.includes(platform))
    return [
      `// ${note}`,
      'import type { IndexedSkill } from \'../contracts/skill.ts\'',
      ...skills.filter(({ code }) => code).map(({ info, folder }) => `import { skill as ${info.name} } from './${folder}/skill.ts'`),
      '',
      'export const skills: IndexedSkill[] = [',
      ...skills.map(({ info, body, code }) => `  { ...${JSON.stringify(info)}, ${code ? `skill: ${info.name}` : `guide: ${JSON.stringify(body)}`} },`),
      ']',
      '',
    ].join('\n')
  }
  // The lists of MCP servers on the Hub page and of models on the Models page.
  const hosts = (platform: 'desktop' | 'mobile') => [...new Set([...all.filter(({ info }) => info.platforms.includes(platform)).flatMap(({ info }) => info.hosts), 'registry.modelcontextprotocol.io', 'huggingface.co'])].sort()
  return {
    'skills/index.desktop.ts': index('desktop'),
    'skills/index.mobile.ts': index('mobile'),
    'rust/mobile/src/hosts.json': `${JSON.stringify(hosts('mobile'), null, 2)}\n`,
    'desktop/src-tauri/capabilities/skills.json': `${JSON.stringify({
      $schema: '../gen/schemas/desktop-schema.json',
      identifier: 'skills',
      description: `The only internet addresses that skills can reach. ${note}`,
      windows: ['main'],
      permissions: [{ identifier: 'http:default', allow: hosts('desktop').map((host) => ({ url: `https://${host}/*` })) }],
    }, null, 2)}\n`,
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  for (const [file, text] of Object.entries(generate())) writeFileSync(new URL(file, root), text)
}
