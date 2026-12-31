import type { IndexedSkill } from '../contracts/skill.ts'
import { roles, type Role } from './agent/roles.ts'
import type { AddedServer, AppHost } from './host.ts'
import { McpClient, readRegistry, serverSkill, type FoundServer, type ServerAddress, type ServerTool } from './mcp/client.ts'
import { readPlugin, type Plugin } from './plugins.ts'

const REGISTRY = 'https://registry.modelcontextprotocol.io/v0.1/servers'

/** A server that starts with its first use. Until then, its tools are known from the last time. */
class Link {
  tools: ServerTool[]
  #client: Promise<McpClient> | null = null
  #host: AppHost
  #name: string

  constructor(host: AppHost, name: string, tools: ServerTool[]) {
    this.#host = host
    this.#name = name
    this.tools = tools
  }

  connect(): Promise<McpClient> {
    return this.#client ??= (async () => {
      const client = new McpClient((message) => this.#host.askServer(this.#name, message))
      await client.connect()
      this.tools = client.tools
      await this.#host.setSetting('tools', this.#name, client.tools)
      return client
    })().catch((error) => { this.#client = null; throw error })
  }

  async call(name: string, args: Record<string, unknown>) {
    const client = await this.connect()
    try {
      return await client.call(name, args)
    } catch (error) {
      // The next use connects again. This one isn't repeated, because it may have done its work.
      this.#client = null
      throw error
    }
  }
}

export interface HubState { servers: (AddedServer & { tools: ServerTool[] })[]; plugins: Plugin[]; off: string[]; allowed: string[] }

/** Which skills there are: the built-in ones, plugins and MCP servers, without those that the user turned off. */
export class Hub {
  #host: AppHost
  #builtIn: IndexedSkill[]
  #links = new Map<string, Link>()
  #pluginTexts: string[] = []
  #state: HubState = { servers: [], plugins: [], off: [], allowed: [] }
  #listeners = new Set<() => void>()

  constructor(host: AppHost, builtIn: IndexedSkill[]) {
    this.#host = host
    this.#builtIn = builtIn
  }

  state = () => this.#state
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  #show(change: Partial<HubState>) {
    this.#state = { ...this.#state, ...change }
    for (const listener of this.#listeners) listener()
  }

  async load() {
    const read = async (key: string) => (await this.#host.setting('app', key) as string[] | null) ?? []
    const [off, allowed, texts, servers] = await Promise.all([read('off'), read('allowed'), read('plugins'), this.#host.servers()])
    this.#pluginTexts = texts
    this.#show({ off, allowed, plugins: texts.map(readPlugin) })
    await this.#showServers(servers)
  }

  async #showServers(servers: AddedServer[]) {
    for (const { name } of servers) {
      if (!this.#links.has(name)) this.#links.set(name, new Link(this.#host, name, (await this.#host.setting('tools', name) as ServerTool[] | null) ?? []))
    }
    this.#show({ servers: servers.map((server) => ({ ...server, tools: this.#links.get(server.name)!.tools })) })
  }

  /** Built in and from plugins, also those that are off. */
  all = (): IndexedSkill[] => [...this.#builtIn, ...this.#state.plugins.flatMap((plugin) => plugin.guides)]
  skills = (): IndexedSkill[] => [...this.all(), ...this.#state.servers.map(({ name }) => serverSkill(name, this.#links.get(name)!))].filter((skill) => !this.#state.off.includes(skill.name))
  roles = (): Role[] => [...roles, ...this.#state.plugins.flatMap((plugin) => plugin.roles)]

  async #save(key: 'off' | 'allowed', value: string[]) {
    await this.#host.setSetting('app', key, value)
    this.#show({ [key]: value })
  }
  turn = (skill: string, on: boolean) => this.#save('off', on ? this.#state.off.filter((name) => name !== skill) : [...this.#state.off, skill])
  allow = (tool: string) => this.#save('allowed', [...new Set([...this.#state.allowed, tool])])
  disallow = (tool: string) => this.#save('allowed', this.#state.allowed.filter((name) => name !== tool))

  async #savePlugins(texts: string[]) {
    const plugins = texts.map(readPlugin)
    await this.#host.setSetting('app', 'plugins', texts)
    this.#pluginTexts = texts
    this.#show({ plugins })
  }

  /** A plugin with the same name is replaced, which is how it is updated. */
  async addPlugin(text: string): Promise<Plugin> {
    const plugin = readPlugin(text)
    const others = this.#pluginTexts.filter((old) => readPlugin(old).name !== plugin.name)
    const taken = new Set([...this.#builtIn, ...others.flatMap((old) => readPlugin(old).guides)].map((skill) => skill.name))
    const twice = plugin.guides.find((guide, i) => taken.has(guide.name) || plugin.guides.findIndex((g) => g.name === guide.name) !== i)
    if (twice) throw new Error(`There is already a skill called ${twice.name}.`)
    const roleNames = new Set([...roles, ...others.flatMap((old) => readPlugin(old).roles)].map((role) => role.name))
    const role = plugin.roles.find(({ name }) => roleNames.has(name))
    if (role) throw new Error(`There is already an agent role called ${role.name}.`)
    await this.#savePlugins([...others, text])
    return plugin
  }
  removePlugin = (name: string) => this.#savePlugins(this.#pluginTexts.filter((text) => readPlugin(text).name !== name))

  async search(words: string): Promise<FoundServer[]> {
    const response = await this.#host.fetch(`${REGISTRY}?limit=30&version=latest&search=${encodeURIComponent(words)}`)
    if (!response.ok) throw new Error(`The list of servers answered with error ${response.status}.`)
    return readRegistry(await response.json(), this.#host.platform === 'desktop')
  }

  /** False if the user changed their mind. The server stays added even if it can't be reached now. */
  async addServer(name: string, server: ServerAddress, keys: Record<string, string>): Promise<boolean> {
    // Two servers with the same skill name would share what the user allowed.
    const skill = serverSkill(name, { tools: [], call: async () => ({ ok: false, say: '' }) }).name
    if (this.#state.servers.some((other) => serverSkill(other.name, this.#links.get(other.name)!).name === skill)) throw new Error('There is already a server with this name.')
    if (!await this.#host.addServer(name, server, keys)) return false
    await this.#forget(name, skill)
    await this.#showServers(await this.#host.servers())
    await this.check(name)
    return true
  }

  /** Starts the server and reads its tools. */
  async check(name: string) {
    await this.#links.get(name)!.connect()
    await this.#showServers(await this.#host.servers())
  }

  async #forget(name: string, skill: string) {
    this.#links.delete(name)
    await this.#host.setSetting('tools', name, null)
    await this.#save('allowed', this.#state.allowed.filter((tool) => !tool.startsWith(`${skill}_`)))
    await this.#save('off', this.#state.off.filter((other) => other !== skill))
  }

  async removeServer(name: string) {
    await this.#host.removeServer(name)
    await this.#forget(name, serverSkill(name, this.#links.get(name)!).name)
    await this.#showServers(await this.#host.servers())
  }
}
