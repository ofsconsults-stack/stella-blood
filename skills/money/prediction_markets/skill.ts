import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Found { events?: { title: string; endDate?: string; closed?: boolean; markets?: { question: string; groupItemTitle?: string; outcomes: string; outcomePrices?: string; volumeNum?: number; closed?: boolean }[] }[] }
const list = (text?: string): string[] => { try { return JSON.parse(text ?? '[]') } catch { return [] } }

export const skill: Skill = {
  name: 'prediction_markets',
  tools: { search: { description: 'Finds what people bet on an event, as chances in percent.', parameters: { event: { type: 'string', description: 'The event, in a few words' } } } },
  operations: {
    async search(host, { event }) {
      const { events = [] } = await getJson<Found>(host, `https://gamma-api.polymarket.com/public-search?events_status=active&limit_per_type=3&q=${encodeURIComponent(String(event))}`)
      const lines = events.filter((e) => !e.closed).slice(0, 3).map((e) => {
        const markets = (e.markets ?? []).filter((m) => !m.closed && m.outcomePrices).sort((a, b) => (b.volumeNum ?? 0) - (a.volumeNum ?? 0)).slice(0, 5)
        const chances = markets.map((m) => `  - ${m.groupItemTitle || m.question}: ${list(m.outcomes)[0]} ${(Number(list(m.outcomePrices)[0]) * 100).toFixed(0)}%`)
        return `${e.title}${e.endDate ? `, until ${e.endDate.slice(0, 10)}` : ''}\n${chances.join('\n')}`
      })
      return { ok: true, say: lines.length ? `${lines.join('\n')}\nThese are prices of bets on Polymarket, not facts.` : `No open market is about "${event}".` }
    },
  },
}
