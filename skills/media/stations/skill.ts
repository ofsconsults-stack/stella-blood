import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Radio { name: string; url_resolved: string; country: string; tags: string; bitrate: number }
interface Channel { id: string; name: string; country: string; categories: string[]; is_nsfw: boolean; closed: string | null }
interface Stream { channel: string | null; url: string }

export const skill: Skill = {
  name: 'stations',
  tools: {
    radio: { description: 'Finds radio stations.', parameters: { search: { type: 'string', description: 'A name, or a kind of music such as jazz' }, country: { type: 'string', description: 'Two-letter code, such as NG', optional: true } } },
    tv: { description: 'Finds free TV channels.', parameters: { search: { type: 'string', description: 'Part of the name, or a kind such as news' }, country: { type: 'string', description: 'Two-letter code, such as NG', optional: true } } },
  },
  operations: {
    async radio(host, { search, country }) {
      const ask = (field: string) => getJson<Radio[]>(host, `https://all.api.radio-browser.info/json/stations/search?limit=6&hidebroken=true&order=clickcount&reverse=true&${field}=${encodeURIComponent(String(search))}${country ? `&countrycode=${encodeURIComponent(String(country))}` : ''}`)
      const byName = await ask('name')
      const found = byName.length ? byName : await ask('tag')
      return { ok: true, say: found.map((s) => `- ${s.name.trim()}, ${s.country}: ${s.url_resolved}`).join('\n') || 'No station fits.' }
    },
    async tv(host, { search, country }) {
      const [channels, streams] = await Promise.all([getJson<Channel[]>(host, 'https://iptv-org.github.io/api/channels.json'), getJson<Stream[]>(host, 'https://iptv-org.github.io/api/streams.json')])
      const wanted = String(search).toLowerCase()
      const links = new Map(streams.filter((s) => s.channel && /^https?:/.test(s.url)).map((s) => [s.channel!, s.url]))
      const found = channels.filter((c) => !c.closed && !c.is_nsfw && links.has(c.id) && (!country || c.country === String(country).toUpperCase()) && (c.name.toLowerCase().includes(wanted) || c.categories.includes(wanted)))
      return { ok: true, say: found.slice(0, 6).map((c) => `- ${c.name}, ${c.country}: ${links.get(c.id)}`).join('\n') || 'No channel fits.' }
    },
  },
}
