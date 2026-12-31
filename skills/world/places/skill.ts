import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Place { display_name: string; lat: string; lon: string; type: string }
interface Route { code: string; routes?: { distance: number; duration: number }[] }
type Host = Parameters<Skill['operations'][string]>[0]
const search = (host: Host, name: unknown, limit = 1) => getJson<Place[]>(host, `https://nominatim.openstreetmap.org/search?format=json&limit=${limit}&accept-language=en&q=${encodeURIComponent(String(name))}`)
const link = (place: Place) => `https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lon}#map=15/${place.lat}/${place.lon}`

export const skill: Skill = {
  name: 'places',
  tools: {
    find: { description: 'Finds a place or an address on the map.', parameters: { place: { type: 'string', description: 'Name or address, with the city' } } },
    route: { description: 'Gets the distance and driving time between two places.', parameters: { from: { type: 'string', description: 'Start, with the city or country' }, to: { type: 'string', description: 'End, with the city or country' } } },
  },
  operations: {
    async find(host, { place }) {
      const found = await search(host, place, 3)
      return found.length ? { ok: true, say: found.map((p) => `- ${p.display_name} (${p.type}): ${Number(p.lat).toFixed(4)}, ${Number(p.lon).toFixed(4)} ${link(p)}`).join('\n') } : { ok: false, say: `I found no place called "${place}".` }
    },
    async route(host, args) {
      const from = (await search(host, args.from))[0]
      // Nominatim asks for no more than one request a second.
      await host.sleep(1000)
      const to = (await search(host, args.to))[0]
      if (!from || !to) return { ok: false, say: `I found no place called "${from ? args.to : args.from}".` }
      const { routes } = await getJson<Route>(host, `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`, { 400: 'No road connects these places.' })
      const route = routes?.[0]
      if (!route) return { ok: false, say: 'No road connects these places.' }
      const minutes = Math.round(route.duration / 60)
      return { ok: true, say: `${from.display_name.split(',')[0]} to ${to.display_name.split(',')[0]}: ${(route.distance / 1000).toFixed(route.distance < 10_000 ? 1 : 0)} km by road, about ${minutes >= 60 ? `${Math.floor(minutes / 60)} h ` : ''}${minutes % 60} min without traffic.` }
    },
  },
}
