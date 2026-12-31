import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

const LEAGUES: Record<string, string> = { 'premier league': 'soccer/eng.1', 'champions league': 'soccer/uefa.champions', 'la liga': 'soccer/esp.1', 'serie a': 'soccer/ita.1', bundesliga: 'soccer/ger.1', 'ligue 1': 'soccer/fra.1', npfl: 'soccer/nga.1', afcon: 'soccer/caf.nations', nba: 'basketball/nba', nfl: 'football/nfl', mlb: 'baseball/mlb', nhl: 'hockey/nhl' }
interface Board { events?: { name: string; date: string; status: { type: { shortDetail: string; state: string } }; competitions: { competitors: { homeAway: string; score?: string; team: { displayName: string } }[] }[] }[] }
interface Cricket { sports: { leagues: { name: string; events: { name: string; date: string; summary?: string; fullStatus?: { summary?: string }; competitors: { displayName: string; score?: string }[] }[] }[] }[] }

export const skill: Skill = {
  name: 'sports',
  tools: { scores: { description: 'Gets the latest scores of a league.', parameters: { league: { type: 'string', enum: [...Object.keys(LEAGUES), 'cricket'], description: 'Which league' } } } },
  operations: {
    async scores(host, { league }) {
      if (league === 'cricket') {
        const { sports } = await getJson<Cricket>(host, 'https://site.web.api.espn.com/apis/personalized/v2/scoreboard/header?sport=cricket')
        const lines = (sports[0]?.leagues ?? []).flatMap((l) => l.events.map((e) => `- ${l.name}: ${e.competitors.map((c) => `${c.displayName} ${c.score ?? ''}`.trim()).join(' - ')}, ${e.fullStatus?.summary ?? e.summary ?? e.date.slice(0, 10)}`))
        return { ok: true, say: lines.slice(0, 10).join('\n') || 'There are no matches now.' }
      }
      const { events = [] } = await getJson<Board>(host, `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[String(league)]}/scoreboard`)
      const lines = events.slice(0, 15).map((e) => {
        const teams = [...e.competitions[0]!.competitors].sort((a) => (a.homeAway === 'home' ? -1 : 1))
        return e.status.type.state === 'pre' ? `- ${teams.map((t) => t.team.displayName).join(' - ')}: ${new Date(e.date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : `- ${teams.map((t) => `${t.team.displayName} ${t.score}`).join(' - ')} (${e.status.type.shortDetail})`
      })
      return { ok: true, say: lines.join('\n') || 'There are no matches now.' }
    },
  },
}
