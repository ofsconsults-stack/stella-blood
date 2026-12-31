import type { SkillHost } from '../../../contracts/skill.ts'

export interface Device {
  /** Brand and the brand's own ID. */
  id: string
  brand: string
  name: string
  room: string
  type: 'light' | 'plug' | 'switch' | 'fan'
  on: boolean
  /** Where the device is, for brands that work over the local network. */
  address?: string
}

export interface Change {
  on?: boolean
  brightness?: number
  kelvin?: number
  speed?: number
}

export type Credentials = Record<string, string>

export interface Driver {
  name: string
  fields: { key: string; label: string; secret?: boolean; optional?: boolean }[]
  find(host: SkillHost, credentials: Credentials): Promise<Device[]>
  /** Throws if the device did not accept the change. */
  change(host: SkillHost, credentials: Credentials, device: Device, change: Change): Promise<void>
  restart?(host: SkillHost, credentials: Credentials, device: Device): Promise<void>
}

const externalId = (device: Device) => device.id.slice(device.brand.length + 1)

function only(change: Change, device: Device, allowed: (keyof Change)[]) {
  const other = (Object.keys(change) as (keyof Change)[]).find((key) => !allowed.includes(key))
  if (other) throw new Error(`${device.name} has no ${other === 'kelvin' ? 'color temperature' : other} setting.`)
}

async function json(response: Response): Promise<any> {
  if (!response.ok) throw new Error(`The service answered with error ${response.status}.`)
  return response.json()
}

// --- Atomberg -----------------------------------------------------------------------------------

const ATOMBERG = 'https://api.developer.atomberg-iot.com/v1'

async function atomberg(host: SkillHost, credentials: Credentials) {
  const key = { 'X-API-Key': credentials.api_key ?? '' }
  const read = async (response: Response) => {
    const body = await json(response)
    if (body.status !== 'Success') throw new Error(`Atomberg refused: ${body.message ?? 'no reason given'}`)
    return body.message
  }
  const signedIn = await read(
    await host.fetch(`${ATOMBERG}/get_access_token`, { headers: { ...key, Authorization: `Bearer ${credentials.refresh_token}` } }),
  )
  const headers = { ...key, Authorization: `Bearer ${signedIn.access_token}`, 'Content-Type': 'application/json' }
  return {
    get: async (path: string) => read(await host.fetch(`${ATOMBERG}/${path}`, { headers })),
    post: async (path: string, body: unknown) => read(await host.fetch(`${ATOMBERG}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) })),
  }
}

const atombergDriver: Driver = {
  name: 'Atomberg',
  fields: [
    { key: 'api_key', label: 'API key', secret: true },
    { key: 'refresh_token', label: 'Refresh token', secret: true },
  ],
  async find(host, credentials) {
    const api = await atomberg(host, credentials)
    const [list, state] = await Promise.all([api.get('get_list_of_devices'), api.get('get_device_state?device_id=all')])
    const on = new Map<string, boolean>((state.device_state ?? []).map((s: any) => [s.device_id, s.power === true]))
    return (list.devices_list ?? []).map((d: any): Device => ({
      id: `atomberg:${d.device_id}`,
      brand: 'atomberg',
      name: d.name || 'Fan',
      room: d.room ?? '',
      type: 'fan',
      on: on.get(d.device_id) ?? false,
    }))
  },
  async change(host, credentials, device, change) {
    only(change, device, ['on', 'speed', 'brightness'])
    const command = {
      ...(change.on !== undefined && { power: change.on }),
      ...(change.speed !== undefined && { speed: change.speed }),
      ...(change.brightness !== undefined && { brightness: change.brightness }),
    }
    await (await atomberg(host, credentials)).post('send_command', { device_id: externalId(device), command })
  },
}

// --- Philips Hue --------------------------------------------------------------------------------

/** The bridge reports problems inside a normal answer. */
async function hue(host: SkillHost, credentials: Credentials, path: string, body?: unknown): Promise<any> {
  // The app's web requests can't reach the home network, so this is written out. HTTP/1.0 answers are never cut into chunks.
  const content = body === undefined ? '' : JSON.stringify(body)
  const head = `${content ? 'PUT' : 'GET'} /api/${encodeURIComponent(credentials.username!)}/${path} HTTP/1.0\r\nHost: ${credentials.bridge}\r\nContent-Type: application/json\r\nContent-Length: ${new TextEncoder().encode(content).length}\r\n\r\n`
  const reply = new TextDecoder().decode(await host.lan.tcp(credentials.bridge!, 80, new TextEncoder().encode(head + content)))
  const [start, ...rest] = reply.split('\r\n\r\n')
  if (!/^HTTP\/1\.\d 200/.test(start!)) throw new Error('This is not a Hue bridge, or it is busy.')
  const answer = JSON.parse(rest.join('\r\n\r\n'))
  const error = Array.isArray(answer) && answer.find((item) => item.error)?.error
  if (error) throw new Error(`The Hue bridge refused: ${error.description}`)
  return answer
}

const hueDriver: Driver = {
  name: 'Philips Hue',
  fields: [
    { key: 'bridge', label: 'Bridge IP address' },
    { key: 'username', label: 'Bridge username', secret: true },
  ],
  async find(host, credentials) {
    const [lights, groups] = await Promise.all([hue(host, credentials, 'lights'), hue(host, credentials, 'groups')])
    const rooms = Object.values<any>(groups).filter((g) => g.type === 'Room')
    return Object.entries<any>(lights).map(([id, light]): Device => ({
      id: `hue:${id}`,
      brand: 'hue',
      name: light.name,
      room: rooms.find((room) => room.lights.includes(id))?.name ?? '',
      type: /plug/i.test(light.type) ? 'plug' : 'light',
      on: light.state?.on === true,
    }))
  },
  async change(host, credentials, device, change) {
    only(change, device, device.type === 'plug' ? ['on'] : ['on', 'brightness', 'kelvin'])
    // Hue counts brightness from 1 to 254, and color temperature in mireds. Both need the light on.
    await hue(host, credentials, `lights/${externalId(device)}/state`, {
      on: change.on ?? true,
      ...(change.brightness !== undefined && { bri: Math.max(1, Math.round((change.brightness / 100) * 254)) }),
      ...(change.kelvin !== undefined && { ct: Math.min(500, Math.max(153, Math.round(1_000_000 / change.kelvin))) }),
    })
  },
}

// --- TP-Link Kasa -------------------------------------------------------------------------------

const KASA_PORT = 9999
const LIGHT_SERVICE = 'smartlife.iot.smartbulb.lightingservice'

/** Each byte is combined with the scrambled byte before it. This hides nothing: anyone can undo it. */
export function kasaScramble(text: string): Uint8Array {
  let key = 171
  return new TextEncoder().encode(text).map((byte) => (key ^= byte))
}

export function kasaUnscramble(data: Uint8Array): string {
  let key = 171
  return new TextDecoder().decode(data.map((byte) => {
    const plain = byte ^ key
    key = byte
    return plain
  }))
}

async function kasa(host: SkillHost, address: string, request: object): Promise<any> {
  const body = kasaScramble(JSON.stringify(request))
  const message = new Uint8Array(4 + body.length)
  new DataView(message.buffer).setUint32(0, body.length)
  message.set(body, 4)
  const answer = JSON.parse(kasaUnscramble((await host.lan.tcp(address, KASA_PORT, message)).subarray(4)))
  for (const service of Object.values<any>(answer)) {
    for (const result of Object.values<any>(service)) {
      if (result?.err_code) throw new Error(`The Kasa device refused: ${result.err_msg ?? `error ${result.err_code}`}`)
    }
  }
  return answer
}

function kasaDevice(address: string, info: any): Device {
  const bulb = /bulb/i.test(info.mic_type ?? info.type ?? '')
  return {
    id: `kasa:${info.deviceId}`,
    brand: 'kasa',
    name: info.alias || info.model,
    room: '',
    type: bulb ? 'light' : /^(HS2|KS2)/i.test(info.model) ? 'switch' : 'plug',
    on: bulb ? info.light_state?.on_off === 1 : info.relay_state === 1,
    address,
  }
}

const kasaDriver: Driver = {
  name: 'TP-Link Kasa',
  fields: [{ key: 'address', label: 'IP address (leave empty to search)', optional: true }],
  async find(host, credentials) {
    const question = { system: { get_sysinfo: {} } }
    if (credentials.address) {
      return [kasaDevice(credentials.address, (await kasa(host, credentials.address, question)).system.get_sysinfo)]
    }
    const replies = await host.lan.broadcast(KASA_PORT, kasaScramble(JSON.stringify(question)), 2000)
    const devices = new Map<string, Device>()
    for (const reply of replies) {
      try {
        const device = kasaDevice(reply.host, JSON.parse(kasaUnscramble(reply.data)).system.get_sysinfo)
        devices.set(device.id, device)
      } catch {
        // Something else on the network answered on this port.
      }
    }
    return [...devices.values()]
  },
  async change(host, _credentials, device, change) {
    const light = device.type === 'light'
    only(change, device, light ? ['on', 'brightness', 'kelvin'] : ['on'])
    await kasa(host, device.address!, light
      ? { [LIGHT_SERVICE]: { transition_light_state: {
          ignore_default: 1,
          on_off: change.on === false ? 0 : 1,
          ...(change.brightness !== undefined && { brightness: change.brightness }),
          ...(change.kelvin !== undefined && { color_temp: change.kelvin }),
        } } }
      : { system: { set_relay_state: { state: change.on ? 1 : 0 } } })
  },
  async restart(host, _credentials, device) {
    await kasa(host, device.address!, { [device.type === 'light' ? 'smartlife.iot.common.system' : 'system']: { reboot: { delay: 1 } } })
  },
}

export const drivers: Record<string, Driver> = { atomberg: atombergDriver, hue: hueDriver, kasa: kasaDriver }
