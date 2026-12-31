import type { Skill } from '../../../contracts/skill.ts'

const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '')

/** Places that people name, but that have no time zone of their own name. */
const PLACES: Record<string, string> = {
  utc: 'UTC', gmt: 'UTC', abuja: 'Africa/Lagos', nigeria: 'Africa/Lagos', kenya: 'Africa/Nairobi', ghana: 'Africa/Accra', southafrica: 'Africa/Johannesburg', capetown: 'Africa/Johannesburg',
  uk: 'Europe/London', england: 'Europe/London', france: 'Europe/Paris', germany: 'Europe/Berlin', spain: 'Europe/Madrid', italy: 'Europe/Rome',
  india: 'Asia/Kolkata', delhi: 'Asia/Kolkata', newdelhi: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', bangalore: 'Asia/Kolkata', japan: 'Asia/Tokyo', china: 'Asia/Shanghai', beijing: 'Asia/Shanghai',
  sanfrancisco: 'America/Los_Angeles', california: 'America/Los_Angeles', seattle: 'America/Los_Angeles', washington: 'America/New_York', boston: 'America/New_York', miami: 'America/New_York', texas: 'America/Chicago',
}

export function findZone(place: string): string | undefined {
  const wanted = plain(place)
  if (Object.hasOwn(PLACES, wanted)) return PLACES[wanted]
  const zones = Intl.supportedValuesOf('timeZone')
  return zones.find((zone) => plain(zone) === wanted) ?? zones.find((zone) => plain(zone.split('/').at(-1)!) === wanted)
}

const day = (text: unknown) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text))
  const time = match ? Date.UTC(+match[1]!, +match[2]! - 1, +match[3]!) : NaN
  // Date.UTC would turn 30 February into 1 March.
  return new Date(time).toJSON()?.slice(0, 10) === text ? time : NaN
}

export const skill: Skill = {
  name: 'time',
  tools: {
    now: { description: 'Gets the current date and time, here or in another place.', parameters: { place: { type: 'string', description: 'A city, a country or a time zone. Leave out for the user\'s own time.', optional: true } } },
    days_between: { description: 'Counts the days between two dates.', parameters: { from: { type: 'string', description: 'A date as YYYY-MM-DD, or "today"' }, to: { type: 'string', description: 'A date as YYYY-MM-DD, or "today"' } } },
  },
  operations: {
    async now(_, { place }) {
      const timeZone = place === undefined ? undefined : findZone(String(place))
      if (place !== undefined && !timeZone) return { ok: false, say: `I don't know the time zone of "${place}". Try the largest city nearby.` }
      const say = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone }).format()
      return { ok: true, say: `${place ? `In ${place} it is` : 'It is'} ${say}.` }
    },
    async days_between(_, args) {
      const now = new Date()
      const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
      const [from, to] = [args.from, args.to].map((value) => (String(value).toLowerCase() === 'today' ? today : day(value)))
      if (Number.isNaN(from) || Number.isNaN(to)) return { ok: false, say: 'Dates must look like 2027-01-31.' }
      return { ok: true, say: `${Math.round((to! - from!) / 86_400_000)} days.` }
    },
  },
}
