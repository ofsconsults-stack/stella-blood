import type { Skill } from '../../../contracts/skill.ts'

/** Each group is measured in its first unit. */
const GROUPS: Record<string, number>[] = [
  { m: 1, km: 1000, cm: 0.01, mm: 0.001, mile: 1609.344, yard: 0.9144, foot: 0.3048, inch: 0.0254 },
  { kg: 1, g: 0.001, mg: 1e-6, tonne: 1000, pound: 0.45359237, ounce: 0.028349523125, stone: 6.35029318 },
  { l: 1, ml: 0.001, gallon: 3.785411784, 'uk gallon': 4.54609, cup: 0.2365882365, tablespoon: 0.01478676478125, teaspoon: 0.00492892159375 },
  { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 1852 / 3600 },
  { 'm²': 1, 'km²': 1e6, hectare: 1e4, acre: 4046.8564224, 'square foot': 0.09290304, 'square mile': 2589988.110336 },
  { byte: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 },
  { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800 },
]
const NAMES: Record<string, string> = {
  meter: 'm', metre: 'm', kilometer: 'km', kilometre: 'km', centimeter: 'cm', centimetre: 'cm', millimeter: 'mm', millimetre: 'mm', mi: 'mile', yd: 'yard', ft: 'foot', feet: 'foot', in: 'inch', inches: 'inch',
  kilogram: 'kg', kilo: 'kg', gram: 'g', milligram: 'mg', ton: 'tonne', t: 'tonne', lb: 'pound', oz: 'ounce', st: 'stone', liter: 'l', litre: 'l', milliliter: 'ml', millilitre: 'ml', gal: 'gallon', 'us gallon': 'gallon', tbsp: 'tablespoon', tsp: 'teaspoon',
  kmh: 'km/h', kph: 'km/h', kn: 'knot', m2: 'm²', sqm: 'm²', 'square meter': 'm²', 'square metre': 'm²', km2: 'km²', 'square kilometer': 'km²', ha: 'hectare', sqft: 'square foot', 'square feet': 'square foot', b: 'byte',
  s: 'second', sec: 'second', min: 'minute', h: 'hour', hr: 'hour', d: 'day', c: 'celsius', '°c': 'celsius', f: 'fahrenheit', '°f': 'fahrenheit', k: 'kelvin',
}
const own = (map: Record<string, unknown>, key: string) => Object.hasOwn(map, key)
function unit(text: string): string {
  const name = text.trim().toLowerCase()
  const single = name.replace(/s$/, '')
  return [name, single].map((n) => (own(NAMES, n) ? NAMES[n]! : n)).find((n) => ['celsius', 'fahrenheit', 'kelvin'].includes(n) || GROUPS.some((group) => own(group, n))) ?? ''
}
const TO_CELSIUS: Record<string, (x: number) => number> = { celsius: (x) => x, fahrenheit: (x) => (x - 32) / 1.8, kelvin: (x) => x - 273.15 }
const FROM_CELSIUS: Record<string, (x: number) => number> = { celsius: (x) => x, fahrenheit: (x) => x * 1.8 + 32, kelvin: (x) => x + 273.15 }

export function convert(amount: number, from: string, to: string): number {
  const [a, b] = [unit(from), unit(to)]
  if (!a || !b) throw new Error(`I don't know the unit "${a ? to : from}".`)
  const result = own(TO_CELSIUS, a) && own(FROM_CELSIUS, b) ? FROM_CELSIUS[b]!(TO_CELSIUS[a]!(amount)) : (() => {
    const group = GROUPS.find((g) => own(g, a) && own(g, b))
    if (!group) throw new Error(`${from} can't be converted to ${to}.`)
    return amount * group[a]! / group[b]!
  })()
  return Number(result.toPrecision(8))
}

export const skill: Skill = {
  name: 'units',
  tools: { convert: { description: 'Converts a measurement to another unit.', parameters: {
    amount: { type: 'number', description: 'How much' }, from: { type: 'string', description: 'Unit, such as miles' }, to: { type: 'string', description: 'Unit, such as km' },
  } } },
  operations: { async convert(_, { amount, from, to }) { return { ok: true, say: `${amount} ${from} = ${convert(Number(amount), String(from), String(to))} ${to}` } } },
}
