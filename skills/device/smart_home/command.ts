import type { Change, Device } from './drivers.ts'

export type Command =
  | { kind: 'change'; change: Change; devices: Device[] }
  | { kind: 'cycle'; times: number; devices: Device[] }
  | { kind: 'restart'; devices: Device[] }
  | { kind: 'unclear'; question: string }

const MAX_CYCLES = 5
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const TYPES: [Device['type'], RegExp][] = [
  ['fan', /\bfans?\b/],
  ['light', /\b(lights?|lamps?|bulbs?)\b/],
  ['plug', /\b(plugs?|sockets?|outlets?)\b/],
]

const clean = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()

/** Whole words only, so that a device called "Den" is not found in "garden". */
const mentions = (text: string, name: string) => name !== '' && ` ${text} `.includes(` ${clean(name)} `)

const unclear = (question: string): Command => ({ kind: 'unclear', question })

function findDevices(text: string, devices: Device[]): Device[] {
  if (/\b(everything|all devices|whole house|entire house)\b/.test(text)) return devices
  const named = devices.filter((d) => mentions(text, d.name))
  if (named.length > 0) {
    // "Desk lamp left" also contains "Desk lamp": keep only the most exact names.
    return named.filter((d) => !named.some((o) => o !== d && clean(o.name) !== clean(d.name) && mentions(clean(o.name), d.name)))
  }
  const type = TYPES.find(([, words]) => words.test(text))?.[0]
  const inRoom = devices.filter((d) => mentions(text, d.room))
  if (inRoom.length > 0) return type ? inRoom.filter((d) => d.type === type) : inRoom
  const ofType = devices.filter((d) => d.type === type)
  const plural = /\b(all|fans|lights|lamps|bulbs|plugs|sockets|outlets)\b/.test(text)
  return ofType.length === 1 || plural ? ofType : []
}

export function parseCommand(input: string, devices: Device[]): Command {
  if (devices.length === 0) return unclear('No smart home devices are connected yet. Which brand should I connect?')
  const text = clean(input)
  const found = findDevices(text, devices)
  if (found.length === 0) return unclear(`Which device do you mean? I know ${devices.map((d) => d.name).join(', ')}.`)

  // Numbers and words in a device's own name are not part of the request.
  let rest = ` ${text} `
  for (const d of found) for (const name of [d.name, d.room]) if (name) rest = rest.replaceAll(` ${clean(name)} `, ' ')
  const digits = /\b\d+\b/.exec(rest)?.[0]
  const word = NUMBER_WORDS.findIndex((w) => rest.includes(` ${w} `))
  const number = digits !== undefined ? Number(digits) : word >= 0 ? word : undefined

  if (/\b(restart|reboot)\b/.test(rest)) return { kind: 'restart', devices: found }
  if (/\b(off and (back )?on|on and off)\b/.test(rest)) {
    const times = /\btimes\b/.test(rest) ? (number ?? 1) : / twice /.test(rest) ? 2 : 1
    if (times < 1 || times > MAX_CYCLES) return unclear(`I can switch something off and on at most ${MAX_CYCLES} times. How many times should I?`)
    return { kind: 'cycle', times, devices: found }
  }
  const change = (c: Change): Command => ({ kind: 'change', change: c, devices: found })
  const needsNumber = (what: string, low: number, high: number, make: (n: number) => Change) =>
    number !== undefined && number >= low && number <= high ? change(make(number)) : unclear(`What ${what}, from ${low} to ${high}?`)

  if (/\b(bright|brightness|brighten|dim)\b|%/.test(rest)) {
    return /\b(max|maximum|full)\b/.test(rest) ? change({ brightness: 100 }) : needsNumber('brightness', 1, 100, (brightness) => ({ brightness }))
  }
  if (/\b(warm|warmth|cool|kelvin)\b|\bcolou?r temperature\b/.test(rest)) {
    if (number === undefined && /\bwarm\b/.test(rest)) return change({ kelvin: 2700 })
    if (number === undefined && /\bcool\b/.test(rest)) return change({ kelvin: 5000 })
    return needsNumber('color temperature in kelvin', 2000, 6500, (kelvin) => ({ kelvin }))
  }
  if (/\b(on|open|start|activate|enable)\b/.test(rest) && number === undefined) return change({ on: true })
  if (/\b(off|close|stop|deactivate|disable)\b/.test(rest)) return change({ on: false })
  if (found.every((d) => d.type === 'fan')) {
    if (/\b(max|maximum|full|highest)\b/.test(rest)) return change({ speed: 6 })
    if (/\b(min|minimum|lowest)\b/.test(rest)) return change({ speed: 1 })
    if (/\bspeed\b/.test(rest) || number !== undefined) return needsNumber('speed', 1, 6, (speed) => ({ speed }))
  }
  return unclear(`What should I do with ${found.map((d) => d.name).join(', ')}?`)
}
