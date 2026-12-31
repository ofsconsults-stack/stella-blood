import type { IndexedSkill } from '../contracts/skill.ts'
import type { FoundServer, ServerAddress } from './mcp/client.ts'
import type { Role } from './agent/roles.ts'

/** A plugin has instructions, agent roles and addresses of MCP servers. It never has code that runs inside Stella. */
export interface Plugin { name: string; description: string; version: string; guides: IndexedSkill[]; roles: Role[]; servers: FoundServer[] }

const MAX_GUIDE = 4000

function text(value: unknown, what: string, longest: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`This plugin has no ${what}.`)
  if (value.length > longest) throw new Error(`The ${what} of this plugin is too long.`)
  return value.trim()
}
const list = (value: unknown) => {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 50) throw new Error('This plugin has a list that Stella can\'t read.')
  return value as Record<string, unknown>[]
}
const words = (value: unknown) => list(value).map((word) => text(word, 'keyword', 60))
const id = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_')

function address(value: unknown): ServerAddress {
  const { kind, url, command, args } = value as Record<string, unknown>
  if (kind === 'web') return { kind, url: text(url, 'server address', 500) }
  if (kind === 'program') return { kind, command: text(command, 'command', 300), args: list(args).map(String) }
  throw new Error('This plugin has a server that Stella can\'t read.')
}

export function readPlugin(json: string): Plugin {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error('This file is not a Stella plugin.')
  }
  const name = text(data?.name, 'name', 60)
  return {
    name, description: text(data.description, 'description', 500), version: text(data.version, 'version', 30),
    guides: list(data.guides).map((guide) => {
      const title = text(guide.name, 'guide name', 60)
      const keywords = words(guide.keywords)
      if (keywords.length === 0) throw new Error(`The guide "${title}" has no keywords.`)
      return { name: `${id(name)}_${id(title)}`, description: text(guide.description, 'guide description', 300), guide: text(guide.guide, 'guide', MAX_GUIDE), keywords, hosts: [], needs: [], uses: [], group: name, platforms: ['desktop', 'mobile'] }
    }),
    roles: list(data.roles).map((role) => ({ name: text(role.name, 'role name', 60), description: text(role.description, 'role description', 300), instructions: text(role.instructions, 'role instructions', MAX_GUIDE), skills: words(role.skills) })),
    servers: list(data.servers).map((server) => ({
      name: text(server.name, 'server name', 60), description: text(server.description, 'server description', 300), server: address(server.server),
      keys: list(server.keys).map((key) => ({ name: text(key.name, 'key name', 100), description: String(key.description ?? ''), required: key.required === true })),
    })),
  }
}
