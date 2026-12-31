import type { Skill, SkillHost, SkillResult } from '../../../contracts/skill.ts'
import { parseCommand } from './command.ts'
import { drivers, type Change, type Credentials, type Device } from './drivers.ts'

const devicesOf = async (host: SkillHost) => (await host.store.get<Device[]>('devices')) ?? []
const fail = (say: string): SkillResult => ({ ok: false, say })
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function credentialsFor(host: SkillHost, brand: string): Promise<Credentials> {
  return JSON.parse((await host.secrets.get(`smart_home.${brand}`)) ?? '{}')
}

function describe(change: Change): string {
  if (change.on !== undefined) return change.on ? 'on' : 'off'
  if (change.brightness !== undefined) return `at ${change.brightness}% brightness`
  if (change.kelvin !== undefined) return `at ${change.kelvin} kelvin`
  return `at speed ${change.speed}`
}

export const skill: Skill = {
  name: 'smart_home',
  tools: {
    devices: { description: 'Lists the lights, plugs and fans at home.', parameters: {} },
    command: { description: 'Controls lights, plugs and fans at home.', parameters: { text: { type: 'string', description: 'The request in plain words, such as "turn off the bedroom lights"' } } },
  },
  operations: {
    async brands() {
      const data = Object.entries(drivers).map(([key, { name, fields }]) => ({ key, name, fields }))
      return { ok: true, say: `I can connect ${data.map((b) => b.name).join(', ')}.`, data }
    },

    async connect(host, args) {
      const brand = String(args.brand)
      const driver = Object.hasOwn(drivers, brand) ? drivers[brand] : undefined
      if (!driver) return fail(`I can't connect "${brand}". Supported brands: ${Object.keys(drivers).join(', ')}.`)
      const given = (args.credentials ?? {}) as Credentials
      const missing = driver.fields.find((field) => !field.optional && !given[field.key])
      if (missing) return fail(`${driver.name} needs this: ${missing.label}.`)
      try {
        const found = await driver.find(host, given)
        if (found.length === 0) return fail(`I found no ${driver.name} devices.`)
        await host.secrets.set(`smart_home.${brand}`, JSON.stringify(given))
        const saved = await devicesOf(host)
        const old = new Map(saved.map((d) => [d.id, d]))
        // Names and rooms that the user changed here stay.
        const fresh = found.map((d) => ({ ...d, name: old.get(d.id)?.name ?? d.name, room: old.get(d.id)?.room || d.room }))
        const ids = new Set(fresh.map((d) => d.id))
        await host.store.set('devices', [...saved.filter((d) => !ids.has(d.id)), ...fresh])
        return { ok: true, say: `Connected ${fresh.map((d) => d.name).join(', ')}.`, data: fresh }
      } catch (error) {
        return fail(`I couldn't connect ${driver.name}. ${message(error)}`)
      }
    },

    async devices(host) {
      const data = await devicesOf(host)
      return { ok: true, say: data.length ? data.map((d) => `${d.name}: ${d.on ? 'on' : 'off'}`).join(', ') : 'No devices are connected.', data }
    },

    async command(host, args) {
      const devices = await devicesOf(host)
      const command = parseCommand(String(args.text ?? ''), devices)
      if (command.kind === 'unclear') return fail(command.question)
      const done: string[] = []
      const failed: string[] = []
      for (const device of command.devices) {
        const driver = drivers[device.brand]!
        try {
          const credentials = await credentialsFor(host, device.brand)
          if (command.kind === 'restart') {
            if (!driver.restart) throw new Error(`${driver.name} devices can't be restarted from here.`)
            await driver.restart(host, credentials, device)
            done.push(`${device.name} is restarting`)
          } else if (command.kind === 'cycle') {
            for (let i = 0; i < command.times; i++) {
              await driver.change(host, credentials, device, { on: false })
              await host.sleep(1000)
              await driver.change(host, credentials, device, { on: true })
              if (i + 1 < command.times) await host.sleep(1000)
            }
            device.on = true
            done.push(`${device.name} went off and on ${command.times === 1 ? 'once' : `${command.times} times`}`)
          } else {
            await driver.change(host, credentials, device, command.change)
            device.on = command.change.on ?? true
            done.push(`${device.name} is ${describe(command.change)}`)
          }
        } catch (error) {
          failed.push(`${device.name} did not respond as asked: ${message(error)}`)
        }
      }
      await host.store.set('devices', devices)
      const say = [...done.map((line) => `${line}.`), ...failed].join(' ')
      return failed.length > 0 ? fail(say) : { ok: true, say }
    },

    async rename(host, args) {
      const devices = await devicesOf(host)
      const device = devices.find((d) => d.id === args.id)
      if (!device) return fail('I don\'t know that device.')
      if (typeof args.name === 'string' && args.name.trim()) device.name = args.name.trim()
      if (typeof args.room === 'string') device.room = args.room.trim()
      await host.store.set('devices', devices)
      return { ok: true, say: `Saved ${device.name}${device.room && ` in ${device.room}`}.`, data: device }
    },

    async forget(host, args) {
      const devices = await devicesOf(host)
      const device = devices.find((d) => d.id === args.id)
      if (!device) return fail('I don\'t know that device.')
      const rest = devices.filter((d) => d !== device)
      await host.store.set('devices', rest)
      if (!rest.some((d) => d.brand === device.brand)) await host.secrets.delete(`smart_home.${device.brand}`)
      return { ok: true, say: `Removed ${device.name}.` }
    },
  },
}
