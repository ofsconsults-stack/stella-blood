/** Asks the real services, to notice when one of them changes: npm run live:skills */
import type { SkillHost } from '../contracts/skill.ts'
import { skills } from '../skills/index.desktop.ts'

const cases: [string, string, Record<string, unknown>][] = [
  ['time', 'now', { place: 'Tokyo' }], ['weather', 'forecast', { city: 'Lagos', days: 2 }], ['currency', 'convert', { amount: 50, from: 'USD', to: 'NGN' }],
  ['crypto', 'price', { coin: 'ETH' }], ['earthquakes', 'recent', { period: 'week' }], ['wikipedia', 'search', { subject: 'Chinua Achebe' }],
  ['dictionary', 'define', { word: 'lucid' }], ['vulnerabilities', 'search', { query: 'CVE-2021-44228' }], ['vulnerabilities', 'search', { query: 'nginx' }], ['space_station', 'where', {}],
  ['crypto', 'pairs', { token: 'PEPE' }], ['stocks', 'find', { name: 'microsoft' }], ['stocks', 'price', { symbol: 'AAPL' }], ['stocks', 'analyse', { symbol: '^GSPC' }],
  ['prediction_markets', 'search', { event: 'bitcoin' }], ['news', 'get', {}], ['news', 'get', { subject: 'Lagos' }], ['papers', 'search', { subject: 'malaria vaccine', reviews: true }], ['web', 'open', { address: 'example.com' }],
  ['seo', 'audit', { address: 'https://www.bbc.com' }], ['github', 'project', { project: 'ggml-org/llama.cpp' }], ['github', 'check_commit', { project: 'ggml-org/llama.cpp' }], ['domain', 'lookup', { domain: 'wikipedia.org' }],
  ['usernames', 'check', { name: 'torvalds' }], ['stations', 'radio', { search: 'jazz' }], ['stations', 'tv', { search: 'news', country: 'NG' }], ['sports', 'scores', { league: 'premier league' }], ['sports', 'scores', { league: 'cricket' }],
  ['pictures', 'find', { subject: 'cat', animated: true }], ['places', 'route', { from: 'Lagos, Nigeria', to: 'Ibadan, Nigeria' }], ['flights', 'near', { city: 'Paris' }], ['speed_test', 'run', {}], ['public_apis', 'find', { subject: 'weather' }], ['ideas', 'suggest', { kind: 'education' }],
  ['market_flow', 'orders', { coin: 'BTC' }], ['market_flow', 'options', { coin: 'ETH' }],
]
const get = (url: string, init?: object) => fetch(url, { ...init, signal: AbortSignal.timeout(40_000), headers: { 'User-Agent': 'Stella/0.1', ...(init as { headers?: object } | undefined)?.headers } })
const host = {
  // As in the app: only declared addresses, and no redirects.
  fetch: (url: string, init?: object) => get(url, { ...init, redirect: 'error' }),
  web: { async read(url: string) { const r = await get(url); if (!r.ok) throw new Error(`error ${r.status}`); return { url: r.url, kind: r.headers.get('content-type') ?? '', text: await r.text() } } },
  sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
} as unknown as SkillHost
const results = await Promise.all(cases.map(async ([name, operation, args]) => {
  try {
    return { name, ...await skills.find((s) => s.name === name)!.skill!.operations[operation]!(host, args) }
  } catch (error) {
    return { name, ok: false, say: String(error) }
  }
}))
for (const { name, ok, say } of results) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${say.slice(0, 260)}\n`)
process.exitCode = results.every((result) => result.ok) ? 0 : 1
