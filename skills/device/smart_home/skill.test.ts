import assert from 'node:assert/strict'
import { createServer, connect, type AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { SkillHost } from '../../../contracts/skill.ts'
import { parseCommand } from './command.ts'
import { kasaScramble, kasaUnscramble, type Device } from './drivers.ts'
import { skill as smartHome } from './skill.ts'

const device = (name: string, room: string, type: Device['type'], brand = 'kasa'): Device =>
  ({ id: `${brand}:${name}`, brand, name, room, type, on: false, address: '10.0.0.1' })
const home = [device('Desk lamp', 'Study', 'light'), device('Ceiling', 'Bedroom', 'light'), device('Fan 2', 'Bedroom', 'fan'), device('Den', 'Den', 'plug')]

const parse = (text: string) => {
  const c = parseCommand(text, home)
  if (c.kind === 'unclear') return 'unclear'
  const what = c.kind === 'change' ? c.change : c.kind === 'cycle' ? c.times : c.kind
  return [what, c.devices.map((d) => d.name).join('+')]
}

test('requests in plain words', () => {
  assert.deepEqual(parse('Turn on the desk lamp'), [{ on: true }, 'Desk lamp'])
  assert.deepEqual(parse('switch off everything'), [{ on: false }, 'Desk lamp+Ceiling+Fan 2+Den'])
  assert.deepEqual(parse('bedroom lights off'), [{ on: false }, 'Ceiling'])
  assert.deepEqual(parse('turn off all the lights'), [{ on: false }, 'Desk lamp+Ceiling'])
  assert.deepEqual(parse('dim the ceiling to 30%'), [{ brightness: 30 }, 'Ceiling'])
  assert.deepEqual(parse('set the fan to five'), [{ speed: 5 }, 'Fan 2'])
  assert.deepEqual(parse('turn the desk lamp off and on 3 times'), [3, 'Desk lamp'])
  assert.deepEqual(parse('make the desk lamp warm'), [{ kelvin: 2700 }, 'Desk lamp'])
  assert.deepEqual(parse('restart the den'), ['restart', 'Den'])
})

test('a number in a name is not a setting, and unclear requests are not guessed', () => {
  assert.deepEqual(parse('turn on fan 2'), [{ on: true }, 'Fan 2'])
  assert.equal(parse('turn on the garden'), 'unclear')
  assert.equal(parse('turn on the light'), 'unclear')
  assert.equal(parse('set the fan to 9'), 'unclear')
  assert.equal(parse('desk lamp off and on 500 times'), 'unclear')
  assert.equal(parse('the desk lamp is nice'), 'unclear')
})

function makeHost(routes: (url: string, init?: { method?: string; body?: string }) => unknown, port = 0): SkillHost & { secretsMap: Map<string, string> } {
  const store = new Map<string, unknown>()
  const secretsMap = new Map<string, string>()
  return {
    ...({} as SkillHost),
    secretsMap,
    fetch: async (url, init) => Response.json(routes(url, init)),
    lan: {
      tcp: (address, _port, data) => new Promise((resolve, reject) => {
        const [, method, path, body] = /^(GET|PUT) (\S+) HTTP[\s\S]*?\r\n\r\n([\s\S]*)$/.exec(new TextDecoder().decode(data)) ?? []
        if (method) return resolve(new TextEncoder().encode(`HTTP/1.0 200 OK\r\nServer: x\r\n\r\n${JSON.stringify(routes(`http://${address}${path}`, { method, ...(body && { body }) }))}`))
        const socket = connect(port, '127.0.0.1', () => socket.write(data))
        const parts: Buffer[] = []
        socket.on('data', (part: Buffer) => {
          parts.push(part)
          const all = Buffer.concat(parts)
          if (all.length >= 4 && all.length >= 4 + all.readUInt32BE()) socket.end(() => resolve(new Uint8Array(all)))
        }).on('error', reject)
      }),
      broadcast: async () => [{ host: '10.0.0.9', data: new Uint8Array([1, 2, 3]) }],
    },
    secrets: { get: async (k) => secretsMap.get(k), set: async (k, v) => void secretsMap.set(k, v), delete: async (k) => void secretsMap.delete(k) },
    store: { get: async <T>(k: string) => structuredClone(store.get(k)) as T | undefined, set: async (k, v) => void store.set(k, v) },
    sleep: async () => {},
    agents: { async start() {} },
  }
}

test('Kasa: known bytes of the protocol', () => {
  // The first bytes of every Kasa request, as seen on the network.
  assert.deepEqual([...kasaScramble('{"system":')], [0xd0, 0xf2, 0x81, 0xf8, 0x8b, 0xff, 0x9a, 0xf7, 0xd5, 0xef])
  assert.equal(kasaUnscramble(kasaScramble('{"a":"ü"}')), '{"a":"ü"}')
})

test('Kasa: connect to a plug, switch it, and report a refusal', async () => {
  let relay = 0
  let refuse = false
  const server = createServer((socket) => socket.on('data', (data: Buffer) => {
    const request = JSON.parse(kasaUnscramble(new Uint8Array(data.subarray(4))))
    let answer: object = { system: { get_sysinfo: { err_code: 0, deviceId: 'P1', alias: 'Heater', model: 'HS100(UK)', relay_state: relay, type: 'IOT.SMARTPLUGSWITCH' } } }
    if (request.system.set_relay_state) {
      if (!refuse) relay = request.system.set_relay_state.state
      answer = { system: { set_relay_state: refuse ? { err_code: -3, err_msg: 'busy' } : { err_code: 0 } } }
    }
    const body = Buffer.from(kasaScramble(JSON.stringify(answer)))
    const size = Buffer.alloc(4)
    size.writeUInt32BE(body.length)
    // In two parts, as a real network may deliver it.
    socket.write(size)
    setTimeout(() => socket.write(body), 5)
  }))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const host = makeHost(() => ({}), (server.address() as AddressInfo).port)
  const { connect: connectOp, command, forget } = smartHome.operations as Required<typeof smartHome.operations>
  try {
    assert.deepEqual((await connectOp!(host, { brand: 'kasa', credentials: { address: '10.0.0.9' } })).ok, true)
    assert.deepEqual(await command!(host, { text: 'turn on the heater' }), { ok: true, say: 'Heater is on.' })
    assert.equal(relay, 1)
    refuse = true
    const refused = await command!(host, { text: 'heater off' })
    assert.equal(refused.ok, false)
    assert.match(refused.say, /busy/)
    assert.equal((await command!(host, { text: 'heater brightness 50' })).ok, false)
    await forget!(host, { id: 'kasa:P1' })
    assert.equal(host.secretsMap.size, 0)
  } finally {
    server.close()
  }
})

test('Kasa: a search that finds nothing says so', async () => {
  const result = await smartHome.operations.connect!(makeHost(() => ({})), { brand: 'kasa' })
  assert.deepEqual(result, { ok: false, say: 'I found no TP-Link Kasa devices.' })
})

test('Hue: rooms, units and refusals', async () => {
  const sent: unknown[] = []
  const host = makeHost((url, init) => {
    if (init?.method === 'PUT') {
      sent.push([url, JSON.parse(init.body!)])
      return sent.length > 1 ? [{ error: { description: 'device is unreachable' } }] : [{ success: {} }]
    }
    return url.endsWith('/lights')
      ? { 4: { name: 'Lamp', type: 'Extended color light', state: { on: false } } }
      : { 1: { type: 'Room', name: 'Hall', lights: ['4'] }, 2: { type: 'Zone', name: 'Zone', lights: ['4'] } }
  })
  await smartHome.operations.connect!(host, { brand: 'hue', credentials: { bridge: '10.0.0.2', username: 'u' } })
  assert.equal((await smartHome.operations.command!(host, { text: 'dim the hall to 50%' })).ok, true)
  assert.deepEqual(sent[0], ['http://10.0.0.2/api/u/lights/4/state', { on: true, bri: 127 }])
  assert.match((await smartHome.operations.command!(host, { text: 'lamp off' })).say, /unreachable/)
})

test('Atomberg: sign in, list and command', async () => {
  const commands: unknown[] = []
  const host = makeHost((url, init) => {
    const ok = (message: unknown) => ({ status: 'Success', message })
    if (url.endsWith('get_access_token')) return ok({ access_token: 't' })
    if (url.endsWith('get_list_of_devices')) return ok({ devices_list: [{ device_id: 'f1', name: 'Fan', room: 'Attic' }] })
    if (url.includes('get_device_state')) return ok({ device_state: [{ device_id: 'f1', power: true }] })
    commands.push(JSON.parse(init!.body!))
    return ok('')
  })
  const found = await smartHome.operations.connect!(host, { brand: 'atomberg', credentials: { api_key: 'k', refresh_token: 'r' } })
  assert.equal(found.ok && (found.data as Device[])[0]!.on, true)
  await smartHome.operations.command!(host, { text: 'attic fan speed 3' })
  assert.deepEqual(commands, [{ device_id: 'f1', command: { speed: 3 } }])
})

test('missing credentials and unknown brands', async () => {
  const host = makeHost(() => ({}))
  assert.match((await smartHome.operations.connect!(host, { brand: 'hue' })).say, /Bridge IP/)
  assert.equal((await smartHome.operations.connect!(host, { brand: 'constructor' })).ok, false)
})
