import { useState, useSyncExternalStore, type FormEvent } from 'react'
import type { Hub } from '../../shared/hub.ts'
import type { FoundServer, ServerAddress } from '../../shared/mcp/client.ts'

const describe = (server: ServerAddress) => (server.kind === 'web' ? server.url : [server.command, ...server.args].join(' '))
/** Splits like a terminal does, so that a path in quotes stays whole. */
const split = (line: string) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!)

export function HubPage({ hub, onProblem }: { hub: Hub; onProblem(error: unknown): void }) {
  const { servers, plugins } = useSyncExternalStore(hub.subscribe, hub.state)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<FoundServer[] | null>(null)
  const [adding, setAdding] = useState<FoundServer | null>(null)
  const [busy, setBusy] = useState('')
  const run = (what: string, work: () => Promise<unknown>) => { setBusy(what); work().catch(onProblem).finally(() => setBusy('')) }

  function add(server: FoundServer, keys: Record<string, string>) {
    run(`Adding ${server.name}. The first start can take a minute.`, async () => { if (await hub.addServer(server.name, server.server, keys)) setAdding(null) })
  }
  function addOwn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const [name, address] = [String(form.get('name')).trim(), String(form.get('address')).trim()]
    const [command = '', ...args] = split(address)
    const keys = Object.fromEntries(String(form.get('keys')).split('\n').filter((line) => line.includes('=')).map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]))
    add({ name, description: '', keys: [], server: /^https?:\/\//.test(address) ? { kind: 'web', url: address } : { kind: 'program', command, args } }, keys)
  }
  const row = (server: FoundServer) => (
    <li key={server.name + describe(server.server)} aria-label={server.name}>
      <div>
        <strong>{server.name}</strong>
        <p>{server.description}</p>
        <p>{describe(server.server)}</p>
        {adding === server && (
          <form className="stack" onSubmit={(event) => { event.preventDefault(); add(server, Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value))) }}>
            {server.keys.map((key) => <label key={key.name}>{key.name}{!key.required && ' (optional)'}<input name={key.name} type="password" autoComplete="off" required={key.required} />{key.description}</label>)}
            <button type="submit" className="main-action" disabled={busy !== ''}>Add with these keys</button>
          </form>
        )}
      </div>
      {servers.some((s) => describe(s.server) === describe(server.server)) ? <span className="done">Added</span>
        : adding !== server && <button type="button" className="quiet" disabled={busy !== ''} onClick={() => (server.keys.length ? setAdding(server) : add(server, {}))}>Add</button>}
    </li>
  )

  return (
    <div className="page">
      <h2>Hub</h2>
      <p>Connect Stella to other services through MCP servers, or add plugins with instructions and agent roles. Stella asks before it uses a tool of a server.</p>
      {busy && <p role="status">{busy}</p>}

      <section aria-label="Your servers">
        <h3>Your servers</h3>
        {servers.length === 0 && <p>You have no servers yet.</p>}
        <ul>
          {servers.map(({ name, server, tools }) => (
            <li key={name} aria-label={name}>
              <div>
                <strong>{name}</strong>
                <p>{describe(server)}</p>
                {tools.length > 0 ? <details><summary>{tools.length} {tools.length === 1 ? 'tool' : 'tools'}</summary>{tools.map((tool) => <p key={tool.name}>{tool.name}: {tool.description}</p>)}</details> : <p>Not connected yet.</p>}
              </div>
              <button type="button" className="quiet" disabled={busy !== ''} onClick={() => run(`Connecting ${name}`, () => hub.check(name))}>Connect</button>
              <button type="button" className="quiet" disabled={busy !== ''} onClick={() => run('', () => hub.removeServer(name))}>Remove</button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Find a server">
        <h3>Find a server</h3>
        <form onSubmit={(event) => { event.preventDefault(); run('Searching', async () => { setFound(await hub.search(search.trim())) }) }}>
          <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search for servers" placeholder="GitHub, Spotify, calendar" />
          <button type="submit" className="main-action" disabled={!search.trim() || busy !== ''}>Search</button>
        </form>
        <p>Results come from the public MCP registry. Anyone can publish there, so check who made a server.</p>
        {found && (found.length ? <ul>{found.map(row)}</ul> : <p>No server that Stella can start has these words.</p>)}
        <details>
          <summary>Add a server by hand</summary>
          <form className="stack" onSubmit={addOwn}>
            <label>Name<input name="name" required maxLength={60} /></label>
            <label>Web address, or command<input name="address" required placeholder="https://example.com/mcp" /></label>
            <label>Keys, one per line, as NAME=value<textarea name="keys" rows={2} /></label>
            <button type="submit" className="main-action" disabled={busy !== ''}>Add server</button>
          </form>
        </details>
      </section>

      <section aria-label="Plugins">
        <h3>Plugins</h3>
        <p>A plugin is one JSON file. It can't run code.</p>
        <label>Add a plugin <input type="file" accept=".json,application/json" onChange={(event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          if (file) run('', async () => { try { await hub.addPlugin(await file.text()) } finally { input.value = '' } })
        }} /></label>
        <ul>
          {plugins.map((plugin) => (
            <li key={plugin.name} aria-label={plugin.name}>
              <div>
                <strong>{plugin.name}</strong> {plugin.version}
                <p>{plugin.description}</p>
                <p>{[[plugin.guides.length, 'guide'], [plugin.roles.length, 'agent role'], [plugin.servers.length, 'server']].filter(([n]) => n).map(([n, what]) => `${n} ${what}${n === 1 ? '' : 's'}`).join(', ')}</p>
                {plugin.servers.length > 0 && <ul>{plugin.servers.map(row)}</ul>}
              </div>
              <button type="button" className="quiet" onClick={() => run('', () => hub.removePlugin(plugin.name))}>Remove</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
