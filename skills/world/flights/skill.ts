import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Places { results?: { name: string; country?: string; latitude: number; longitude: number }[] }
type State = [id: string, callsign: string, country: string, time: number, contact: number, lon: number, lat: number, altitude: number | null, ground: boolean, speed: number | null, heading: number | null]
const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

export const skill: Skill = {
  name: 'flights',
  tools: { near: { description: 'Lists aircraft in the air near a city.', parameters: { city: { type: 'string', description: 'The city, without the country' } } } },
  operations: {
    async near(host, { city }) {
      const place = (await getJson<Places>(host, `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(String(city).split(',')[0]!.trim())}`)).results?.[0]
      if (!place) return { ok: false, say: `I found no place called "${city}".` }
      const { latitude: lat, longitude: lon } = place
      const wide = 1 / Math.max(0.2, Math.cos(lat * Math.PI / 180))
      const { states } = await getJson<{ states: State[] | null }>(host, `https://opensky-network.org/api/states/all?lamin=${lat - 1}&lamax=${lat + 1}&lomin=${(lon - wide).toFixed(3)}&lomax=${(lon + wide).toFixed(3)}`)
      const flying = (states ?? []).filter((s) => !s[8])
      if (flying.length === 0) return { ok: true, say: `No aircraft are seen within about 110 km of ${place.name}. There may be no receiver there.` }
      const lines = flying.slice(0, 10).map((s) => `- ${s[1].trim() || s[0]} from ${s[2]}, ${s[7] === null ? 'unknown height' : `${Math.round(s[7])} m up`}, ${Math.round((s[9] ?? 0) * 3.6)} km/h towards ${s[10] === null ? '?' : WAYS[Math.round(s[10] / 45) % 8]}`)
      return { ok: true, say: `${flying.length} aircraft are within about 110 km of ${place.name}:\n${lines.join('\n')}` }
    },
  },
}
