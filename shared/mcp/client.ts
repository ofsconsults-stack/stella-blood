import type { IndexedSkill, Tool } from '../../contracts/skill.ts'

/** Carries one message to a server. Resolves with the answer, or with null if the message doesn't ask for one. */
export type Send = (message: object) => Promise<unknown>

interface Answer { result?: Record<string, unknown>; error?: { message?: string } }
export interface ServerTool { name: string; description?: string; inputSchema?: object }
type Content = { type: string; text?: string; resource?: { text?: string; uri?: string }; uri?: string; name?: string }[]

/** The newest version of the protocol that this knows. Servers answer with the one they use. */
const VERSION = '2025-11-25'
const MAX_DESCRIPTION = 400
/** Too common to tell what a server is for. */
const COMMON = new Set('get list set add new all the and for from with create update delete remove read write find search make run use call tool tools server mcp data info item items by id to of in'.split(' '))

const words = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []

export class McpClient {
  #send: Send
  #id = 0
  tools: ServerTool[] = []

  constructor(send: Send) {
    this.#send = send
  }

  async #ask(method: string, params: object): Promise<Record<string, unknown>> {
    const answer = await this.#send({ jsonrpc: '2.0', id: ++this.#id, method, params }) as Answer | null
    if (answer?.error) throw new Error(answer.error.message ?? 'The server reported an error.')
    if (!answer?.result) throw new Error('The server gave no answer.')
    return answer.result
  }

  async connect(): Promise<void> {
    await this.#ask('initialize', { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'Stella', version: '0.1.0' } })
    await this.#send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const tools: ServerTool[] = []
    let cursor: unknown
    // A server could answer with pages for ever.
    for (let page = 0; page < 20; page++) {
      const result = await this.#ask('tools/list', cursor ? { cursor } : {})
      tools.push(...(result.tools as ServerTool[] ?? []))
      cursor = result.nextCursor
      if (!cursor) break
    }
    this.tools = tools
  }

  async call(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; say: string }> {
    const { content = [], structuredContent, isError } = await this.#ask('tools/call', { name, arguments: args }) as { content?: Content; structuredContent?: unknown; isError?: boolean }
    const parts = content.map((part) => part.text ?? part.resource?.text ?? part.resource?.uri ?? part.uri ?? `(${part.type})`)
    const say = parts.join('\n').trim() || (structuredContent ? JSON.stringify(structuredContent) : 'Done.')
    return { ok: !isError, say }
  }
}

/** Makes the tools of a server look like a skill. The user is asked before each use, whatever the server says about its tools. */
export function serverSkill(server: string, client: Pick<McpClient, 'tools' | 'call'>): IndexedSkill {
  const name = `mcp_${words(server).join('_') || 'server'}`
  const operation = (tool: ServerTool) => tool.name.replace(/[^\w-]/g, '_')
  const tools = Object.fromEntries(client.tools.map((tool): [string, Tool] => [operation(tool), {
    description: (tool.description ?? tool.name).slice(0, MAX_DESCRIPTION),
    parameters: {},
    schema: tool.inputSchema ?? { type: 'object', properties: {} },
    asks: (args) => `Let ${server} run "${tool.name}"${Object.keys(args).length ? ` with ${JSON.stringify(args).slice(0, 600)}` : ''}?`,
  }]))
  const keywords = [...new Set([server, ...words(server), ...client.tools.flatMap((tool) => words(tool.name))])].filter((word) => !COMMON.has(word))
  return {
    name, description: `${client.tools.length} tools of the server ${server}`, keywords, hosts: [], needs: [], uses: [], group: 'Servers', platforms: ['desktop', 'mobile'],
    skill: { name, tools, operations: Object.fromEntries(client.tools.map((tool) => [operation(tool), async (_: unknown, args: Record<string, unknown>) => client.call(tool.name, args)])) },
  }
}

export type ServerAddress = { kind: 'program'; command: string; args: string[] } | { kind: 'web'; url: string }
/** `keys` are names of values that the user must give: environment variables of a program, headers of an address. */
export interface FoundServer { name: string; description: string; server: ServerAddress; keys: { name: string; description: string; required: boolean }[] }

interface Input { name: string; description?: string; isRequired?: boolean; value?: string }
interface Listed {
  server: {
    name: string; title?: string; description?: string
    remotes?: { type: string; url: string; headers?: Input[] }[]
    packages?: { registryType: string; identifier: string; version?: string; transport?: { type: string }; environmentVariables?: Input[]; packageArguments?: { type: string; value?: string }[] }[]
  }
}

const RUNNERS: Record<string, (id: string, version?: string) => { command: string; args: string[] }> = {
  npm: (id, version) => ({ command: 'npx', args: ['-y', version ? `${id}@${version}` : id] }),
  pypi: (id, version) => ({ command: 'uvx', args: [version ? `${id}==${version}` : id] }),
}

/** Reads a page of the official registry. Leaves out servers that can't be started from what the registry says. */
export function readRegistry(page: { servers?: Listed[] }, programs: boolean): FoundServer[] {
  return (page.servers ?? []).flatMap(({ server }): FoundServer[] => {
    const about = { name: (server.title ?? server.name.split('/').at(-1)!).trim().slice(0, 60).trim(), description: server.description ?? '' }
    const keys = (inputs: Input[] = []) => inputs.map(({ name, description, isRequired }) => ({ name, description: description ?? '', required: isRequired ?? false }))
    const remote = server.remotes?.find((r) => r.type === 'streamable-http' && r.url.startsWith('https://') && !r.url.includes('{'))
    if (remote) return [{ ...about, server: { kind: 'web', url: remote.url }, keys: keys(remote.headers) }]
    const found = programs ? server.packages?.find((p) => Object.hasOwn(RUNNERS, p.registryType) && (p.transport?.type ?? 'stdio') === 'stdio' && !p.packageArguments?.some((arg) => arg.value === undefined || arg.type !== 'positional')) : undefined
    if (!found) return []
    const { command, args } = RUNNERS[found.registryType]!(found.identifier, found.version)
    return [{ ...about, server: { kind: 'program', command, args: [...args, ...(found.packageArguments ?? []).map((arg) => arg.value!)] }, keys: keys(found.environmentVariables) }]
  })
}
