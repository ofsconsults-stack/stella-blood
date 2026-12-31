/** Asks the real services, to notice when one of them changes: npm run live:skills */
import type { SkillHost } from '../contracts/skill.ts'
import { skills } from '../desktop/skills/index.ts'

const cases: [string, string, Record<string, unknown>][] = [
  ['time', 'now', { place: 'Tokyo' }], ['weather', 'forecast', { city: 'Lagos', days: 2 }], ['currency', 'convert', { amount: 50, from: 'USD', to: 'NGN' }],
  ['crypto_price', 'get', { coin: 'ETH' }], ['earthquakes', 'recent', { period: 'week' }], ['wikipedia', 'search', { subject: 'Chinua Achebe' }],
  ['dictionary', 'define', { word: 'lucid' }], ['vulnerabilities', 'search', { query: 'CVE-2021-44228' }], ['vulnerabilities', 'search', { query: 'nginx' }], ['space_station', 'where', {}],
]
const host = { fetch: (url: string, init?: object) => fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(25_000) }) } as unknown as SkillHost
const results = await Promise.all(cases.map(async ([name, operation, args]) => {
  try {
    return { name, ...await skills.find((s) => s.name === name)!.skill.operations[operation]!(host, args) }
  } catch (error) {
    return { name, ok: false, say: String(error) }
  }
}))
for (const { name, ok, say } of results) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${say.slice(0, 260)}\n`)
process.exitCode = results.every((result) => result.ok) ? 0 : 1
