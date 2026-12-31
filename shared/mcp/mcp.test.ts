import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SkillHost } from '../../contracts/skill.ts'
import { readPlugin } from '../plugins.ts'
import { McpClient, readRegistry, serverSkill } from './client.ts'

test('a server becomes a skill whose tools always ask', async () => {
  const seen: any[] = []
  const client = new McpClient(async (message: any) => {
    seen.push(message)
    const result = (value: object) => ({ jsonrpc: '2.0', id: message.id, result: value })
    if (message.method === 'initialize') return result({ protocolVersion: '2025-06-18', capabilities: {} })
    if (message.method === 'tools/list') return message.params.cursor ? result({ tools: [{ name: 'close/issue' }] }) : result({ tools: [{ name: 'searchIssues', description: 'Finds issues', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }], nextCursor: '2' })
    if (message.method === 'tools/call') return message.params.name === 'searchIssues' ? result({ content: [{ type: 'text', text: 'One' }, { type: 'image', data: 'x' }] }) : { id: message.id, error: { message: 'No rights' } }
    return null
  })
  await client.connect()
  assert.deepEqual(seen.map((m) => m.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/list'])
  const { name, keywords, skill } = serverSkill('Linear App', client)
  assert.equal(name, 'mcp_linear_app')
  assert.deepEqual(keywords, ['Linear App', 'linear', 'app', 'issues', 'close', 'issue'])
  assert.equal(skill!.tools.searchIssues!.asks!({ q: 'x' }), 'Let Linear App run "searchIssues" with {"q":"x"}?')
  const host = {} as SkillHost
  assert.deepEqual(await skill!.operations.searchIssues!(host, { q: 'x' }), { ok: true, say: 'One\n(image)' })
  await assert.rejects(skill!.operations.close_issue!(host, {}), /No rights/)
})

test('the registry is read, without servers that could not start', () => {
  const page = { servers: [
    { server: { name: 'a/web', description: 'd', remotes: [{ type: 'streamable-http', url: 'https://x.y/mcp', headers: [{ name: 'Authorization', isRequired: true }] }] } },
    { server: { name: 'b/npm', title: 'B', packages: [{ registryType: 'npm', identifier: '@b/c', version: '1.2.0', transport: { type: 'stdio' }, environmentVariables: [{ name: 'KEY', description: 'k' }] }] } },
    { server: { name: 'c/odd', packages: [{ registryType: 'oci', identifier: 'x' }] } },
    { server: { name: 'd/template', remotes: [{ type: 'streamable-http', url: 'https://{tenant}.y/mcp' }] } },
  ] }
  assert.deepEqual(readRegistry(page, true).map((s) => [s.name, s.server, s.keys.map((k) => k.name)]), [
    ['web', { kind: 'web', url: 'https://x.y/mcp' }, ['Authorization']], ['B', { kind: 'program', command: 'npx', args: ['-y', '@b/c@1.2.0'] }, ['KEY']],
  ])
  assert.equal(readRegistry(page, false).length, 1)
})

test('plugins are checked', () => {
  const plugin = { name: 'Law', description: 'd', version: '1', guides: [{ name: 'Contracts', description: 'd', keywords: ['contract'], guide: 'Read it all.' }], roles: [{ name: 'Clerk', description: 'd', instructions: 'i', skills: ['files'] }], servers: [{ name: 'S', description: 'd', server: { kind: 'web', url: 'https://a.b' } }] }
  const { guides, roles, servers } = readPlugin(JSON.stringify(plugin))
  assert.deepEqual([guides[0]!.name, guides[0]!.group, roles[0]!.name, servers[0]!.server], ['law_contracts', 'Law', 'Clerk', { kind: 'web', url: 'https://a.b' }])
  for (const [change, problem] of [[{ name: '' }, /no name/], [{ guides: [{ name: 'x', description: 'd', guide: 'g' }] }, /no keywords/], [{ guides: 5 }, /can't read/], [{ servers: [{ name: 's', description: 'd', server: { kind: 'odd' } }] }, /can't read/], [{ description: 'x'.repeat(501) }, /too long/]] as const) {
    assert.throws(() => readPlugin(JSON.stringify({ ...plugin, ...change })), problem)
  }
  assert.throws(() => readPlugin('nonsense'), /not a Stella plugin/)
  assert.throws(() => readPlugin('null'), /no name/)
})
