import * as DocumentPicker from 'expo-document-picker'
import { useState, useSyncExternalStore } from 'react'
import { Keyboard, View } from 'react-native'
import type { Hub } from '../../../shared/hub.ts'
import type { FoundServer, ServerAddress } from '../../../shared/mcp/client.ts'
import { More } from '../parts/Steps.tsx'
import { Badge, Busy, Button, Card, Cards, Confirm, Field, Page, Section, styles, wideCard, Words } from '../parts/ui.tsx'

const describe = (server: ServerAddress) => (server.kind === 'web' ? server.url : [server.command, ...server.args].join(' '))

export function HubScreen({ hub, onBack, onProblem }: { hub: Hub; onBack(): void; onProblem(error: unknown): void }) {
  const { servers, plugins } = useSyncExternalStore(hub.subscribe, hub.state)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<FoundServer[] | null>(null)
  const [adding, setAdding] = useState<FoundServer | null>(null)
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [own, setOwn] = useState({ name: '', address: '', key: '' })
  const [busy, setBusy] = useState('')
  const run = (what: string, work: () => Promise<unknown>) => { setBusy(what); work().catch(onProblem).finally(() => setBusy('')) }
  const add = (server: FoundServer, given: Record<string, string>) => run(`Adding ${server.name}`, async () => { if (await hub.addServer(server.name, server.server, given)) setAdding(null) })
  const look = () => { if (search.trim()) { Keyboard.dismiss(); run('Searching', async () => { setFound(await hub.search(search.trim())) }) } }
  const pickPlugin = () => run('', async () => {
    const { assets } = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ['application/json', 'text/*'] })
    if (assets?.[0]) await hub.addPlugin(await (await fetch(assets[0].uri)).text())
  })

  const row = (server: FoundServer) => (
    <Card key={server.name + describe(server.server)} name={server.name} style={wideCard}>
      <Words strong>{server.name}</Words>
      <Words size={14} color="soft">{server.description}</Words>
      <Words size={13} code color="soft">{describe(server.server)}</Words>
      {servers.some((s) => describe(s.server) === describe(server.server)) ? <Badge kind="good">Added</Badge> : adding !== server ? <Button label="Add" name={`Add ${server.name}`} disabled={busy !== ''} onPress={() => { setKeys({}); if (server.keys.length) setAdding(server); else add(server, {}) }} /> : (
        <>
          {server.keys.map((key) => <Field key={key.name} label={key.required ? key.name : `${key.name} (optional)`} placeholder={key.description} secureTextEntry autoCapitalize="none" autoCorrect={false} value={keys[key.name] ?? ''} onChangeText={(value) => setKeys({ ...keys, [key.name]: value })} />)}
          <Button kind="main" label="Add with these keys" disabled={busy !== '' || server.keys.some(({ name, required }) => required && !keys[name]?.trim())} onPress={() => add(server, Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)))} />
        </>
      )}
    </Card>
  )
  return (
    <Page title="Hub" about="Connect Stella to other services through MCP servers, or add plugins with instructions and agent roles. Stella asks before it uses a tool of a server." onBack={onBack}>
      {!!busy && <Busy>{busy}</Busy>}
      <Section title="Your servers">
        {servers.length === 0 && <Words color="soft">You have no servers yet.</Words>}
        <Cards>{servers.map(({ name, server, tools }) => (
          <Card key={name} name={name} style={wideCard}>
            <Words strong>{name}</Words>
            <Words size={13} code color="soft">{describe(server)}</Words>
            {tools.length > 0 ? <More title={`${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}`}>{tools.map((tool) => <Words key={tool.name} size={14} color="soft">{tool.name}: {tool.description}</Words>)}</More> : <Words size={14} color="soft">Not connected yet.</Words>}
            <View style={styles.actions}><Button kind="quiet" label="Connect" disabled={busy !== ''} onPress={() => run(`Connecting ${name}`, () => hub.check(name))} /><Confirm name={name} action="Remove" yes="Remove server" disabled={busy !== ''} onYes={() => run('', () => hub.removeServer(name))} /></View>
          </Card>
        ))}</Cards>
      </Section>
      <Section title="Find a server">
        <Words size={14} color="soft">Results come from the public MCP registry. Anyone can publish there, so check who made a server.</Words>
        <View style={styles.row}><Field label="Search for servers" hideLabel placeholder="GitHub, Spotify, calendar" value={search} onChangeText={setSearch} onSubmitEditing={look} returnKeyType="search" style={styles.grow} /><Button kind="main" label="Search" disabled={!search.trim() || busy !== ''} onPress={look} /></View>
        {found?.length === 0 && <Words color="soft">No server that phones can use has these words.</Words>}
        <Cards>{found?.map(row)}</Cards>
        <More title="Add a server by hand">
          <Field label="Name" value={own.name} maxLength={60} onChangeText={(name) => setOwn({ ...own, name })} />
          <Field label="Web address" placeholder="https://example.com/mcp" inputMode="url" autoCapitalize="none" autoCorrect={false} value={own.address} onChangeText={(address) => setOwn({ ...own, address })} />
          <Field label="Authorization, if it needs one" secureTextEntry autoCapitalize="none" value={own.key} onChangeText={(key) => setOwn({ ...own, key })} />
          <Button kind="main" label="Add server" disabled={busy !== '' || !own.name.trim() || !/^https?:\/\//.test(own.address.trim())} onPress={() => add({ name: own.name.trim(), description: '', keys: [], server: { kind: 'web', url: own.address.trim() } }, own.key.trim() ? { Authorization: own.key.trim() } : {})} />
        </More>
      </Section>
      <Section title="Plugins" right={<Button icon="plus" label="Add a plugin" onPress={pickPlugin} />}>
        <Words size={14} color="soft">A plugin is one JSON file. It can't run code.</Words>
        <Cards>{plugins.map((plugin) => (
          <Card key={plugin.name} name={plugin.name} style={wideCard}>
            <Words strong>{plugin.name} {plugin.version}</Words><Words size={14} color="soft">{plugin.description}</Words>
            {plugin.servers.map(row)}
            <Confirm name={plugin.name} action="Remove" yes="Remove plugin" onYes={() => run('', () => hub.removePlugin(plugin.name))} />
          </Card>
        ))}</Cards>
      </Section>
    </Page>
  )
}
