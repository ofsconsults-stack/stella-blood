import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Feed { features: { properties: { mag: number; place: string; time: number; tsunami: number } }[] }

export const skill: Skill = {
  name: 'earthquakes',
  tools: {
    recent: { description: 'Lists the strongest earthquakes of the last day or week.', parameters: {
      period: { type: 'string', enum: ['day', 'week'], description: 'How far back to look', optional: true },
      place: { type: 'string', description: 'Only list places with this word, such as Japan', optional: true },
    } },
  },
  operations: {
    async recent(host, args) {
      const period = args.period === 'week' ? 'week' : 'day'
      const { features } = await getJson<Feed>(host, `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_${period}.geojson`)
      const place = String(args.place ?? '').toLowerCase()
      const found = features.map((f) => f.properties).filter((q) => (q.place ?? '').toLowerCase().includes(place)).sort((a, b) => b.mag - a.mag)
      const range = `of magnitude 4.5 or more in the last ${period}${place && ` near "${args.place}"`}`
      if (found.length === 0) return { ok: true, say: `There were no earthquakes ${range}.` }
      const list = found.slice(0, 5).map((q) => `- ${q.mag.toFixed(1)}, ${q.place}, ${new Date(q.time).toISOString().slice(0, 16).replace('T', ' ')} UTC${q.tsunami ? ', check for tsunami warnings' : ''}`)
      return { ok: true, say: `${found.length} earthquakes ${range}. The strongest:\n${list.join('\n')}` }
    },
  },
}
