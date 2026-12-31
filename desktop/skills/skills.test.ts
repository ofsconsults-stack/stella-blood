import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { SkillHost } from '../../contracts/skill.ts'
import { pickSkills } from '../../shared/agent/pick.ts'
import { generate } from '../../tools/skills.ts'
import { calculate } from './calculator/skill.ts'
import { skills } from './index.ts'

/** Answers with `routes` by the start of the address, and refuses addresses that the skill has not declared. */
function run(name: string, operation: string, args: Record<string, unknown>, routes: Record<string, unknown> = {}) {
  const { skill, hosts } = skills.find((s) => s.name === name)!
  const host = {
    async fetch(url: string) {
      assert.ok(hosts.includes(new URL(url).hostname), `${name} did not declare ${url}`)
      const route = Object.keys(routes).find((start) => url.startsWith(start))
      assert.ok(route, `unexpected address ${url}`)
      const answer = routes[route]
      return typeof answer === 'number' ? new Response('', { status: answer }) : Response.json(answer)
    },
  } as unknown as SkillHost
  return skill.operations[operation]!(host, args)
}

test('the index is up to date, and every tool exists', () => {
  for (const [file, text] of Object.entries(generate())) {
    assert.equal(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r', ''), text, `run "npm run skills" to renew ${file}`)
  }
  for (const { name, skill, keywords } of skills) {
    assert.equal(skill.name, name)
    assert.ok(keywords.length > 0, `${name} has no keywords`)
    assert.ok(Object.keys(skill.tools).length > 0, `${name} has no tools`)
    for (const tool of Object.keys(skill.tools)) assert.ok(skill.operations[tool], `${name} has no operation ${tool}`)
  }
})

test('requests find the right skill', () => {
  const first = (request: string) => pickSkills(request, skills)[0]?.name
  assert.equal(first('Will it rain in Lagos tomorrow?'), 'weather')
  assert.equal(first('what is 15% of 80'), 'calculator')
  assert.equal(first('Convert 50 dollars to naira'), 'currency')
  assert.equal(first('What time is it in Tokyo?'), 'time')
  assert.equal(first('How much is bitcoin today?'), 'crypto_price')
  assert.equal(first('Who was Chinua Achebe?'), 'wikipedia')
  assert.equal(first('What is the meaning of lucid?'), 'dictionary')
  assert.equal(first('Is CVE-2021-44228 bad?'), 'vulnerabilities')
  assert.equal(first('Any earthquakes in Japan?'), 'earthquakes')
  assert.equal(first('Find the weather in Lagos and Accra in the background'), 'background_agent')
  for (const request of ['Hello', 'Write a poem about my cat', 'My name is Ada', 'Thank you!']) assert.equal(first(request), undefined, request)
})

test('sums', () => {
  const sums: Record<string, number> = {
    '2 + 3 * 4': 14, '(2+3)*4': 20, '15% of 80': 12, '15% * 80': 12, '200 + 10%': 200.1, '2^3^2': 512, '-2^2': -4, '2 ** 3': 8,
    'sqrt(16) + 1': 5, '1,234,567 + 1': 1234568, '10 ÷ 4 × 2': 5, '0.1 + 0.2': 0.3, '2 * -3': -6, '1e3 / 8': 125, '7 - 2 - 1': 4,
  }
  for (const [sum, result] of Object.entries(sums)) assert.equal(calculate(sum), result, sum)
  for (const sum of ['', '1 +', '(1 + 2', '1 / 0', 'process.exit()', 'sqrt 4', '1 2', '1.2.3', 'constructor(1)', 'sqrt(-1)']) assert.throws(() => calculate(sum), Error, sum)
})

test('time', async () => {
  assert.match((await run('time', 'now', {})).say, /^It is \w+day,? /)
  for (const place of ['Lagos', 'new york', 'São Paulo', 'Europe/Paris', 'India', 'utc']) assert.equal((await run('time', 'now', { place })).ok, true, place)
  assert.equal((await run('time', 'now', { place: 'Atlantis' })).ok, false)
  assert.equal((await run('time', 'days_between', { from: '2026-12-31', to: '2027-03-01' })).say, '60 days.')
  assert.equal((await run('time', 'days_between', { from: '2027-02-30', to: 'today' })).ok, false)
})

test('weather', async () => {
  const forecast = {
    current: { temperature_2m: 31.2, apparent_temperature: 36, relative_humidity_2m: 70, wind_speed_10m: 9, weather_code: 2 },
    daily: { time: ['2027-01-01', '2027-01-02', '2027-01-03'], weather_code: [2, 61, 95], temperature_2m_max: [32.4, 30, 29], temperature_2m_min: [24.6, 24, 23], precipitation_probability_max: [5, 80, null] },
  }
  const place = { results: [{ name: 'Lagos', country: 'Nigeria', latitude: 6.45, longitude: 3.39 }] }
  const { say } = await run('weather', 'forecast', { city: 'Lagos, Nigeria', days: 3 }, { 'https://geocoding-api.open-meteo.com/v1/search?count=1&name=Lagos': place, 'https://api.open-meteo.com/v1/forecast?latitude=6.45&longitude=3.39': forecast })
  assert.match(say, /^Lagos, Nigeria now: partly cloudy, 31\.2°C/)
  assert.match(say, /Tomorrow: rain, 24 to 30°C, 80% chance of rain\.\nSunday: thunderstorms, 23 to 29°C\.$/)
  assert.equal((await run('weather', 'forecast', { city: 'Nowhere' }, { 'https://geocoding-api': {} })).ok, false)
  await assert.rejects(run('weather', 'forecast', { city: 'x' }, { 'https://geocoding-api': 429 }), /busy/)
})

test('money', async () => {
  const rates = { result: 'success', time_last_update_utc: 'Thu, 31 Dec 2026 00:02:31 +0000', rates: { NGN: 1450.5, USD: 1 } }
  assert.equal((await run('currency', 'convert', { amount: 50, from: 'usd', to: 'ngn' }, { 'https://open.er-api.com/v6/latest/USD': rates })).say, '50 USD = 72,525 NGN, at the rate of 31 Dec 2026. Rates by Exchange Rate API.')
  assert.equal((await run('currency', 'convert', { from: 'USD', to: 'XXX' }, { 'https://open': rates })).ok, false)
  assert.equal((await run('currency', 'convert', { from: 'dollars', to: 'NGN' })).ok, false)
  const coin = { 'https://api.coingecko.com/api/v3/search': { coins: [{ id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' }] }, 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd': { bitcoin: { usd: 98765.4, usd_24h_change: -1.25 } } }
  assert.equal((await run('crypto_price', 'get', { coin: 'btc' }, coin)).say, 'Bitcoin (BTC) is 98,765.4 USD, down 1.3% in 24 hours. Source: CoinGecko.')
})

test('facts', async () => {
  const quakes = { features: [{ properties: { mag: 4.6, place: 'near Honshu, Japan', time: 0, tsunami: 0 } }, { properties: { mag: 6.1, place: 'Chile', time: 0, tsunami: 1 } }] }
  assert.match((await run('earthquakes', 'recent', {}, { 'https://earthquake': quakes })).say, /^2 earthquakes .*\n- 6\.1, Chile, 1970-01-01 00:00 UTC, check for tsunami/)
  assert.match((await run('earthquakes', 'recent', { place: 'Peru' }, { 'https://earthquake': quakes })).say, /^There were no earthquakes .* near "Peru"/)
  const pages = { query: { pages: [{ index: 2, title: 'B', extract: 'b' }, { index: 1, title: 'A', extract: 'First.' }] } }
  assert.equal((await run('wikipedia', 'search', { subject: 'a' }, { 'https://en.wikipedia.org/w/api.php': pages })).say, 'Wikipedia, "A": First.\nOther articles: B')
  assert.equal((await run('wikipedia', 'search', { subject: 'zzz' }, { 'https://en.wikipedia.org': {} })).ok, false)
  await assert.rejects(run('dictionary', 'define', { word: 'zzz' }, { 'https://api.dictionaryapi.dev': 404 }), /doesn't have "zzz"/)
  const none = await run('vulnerabilities', 'search', { query: 'x' }, { 'https://services.nvd.nist.gov': { totalResults: 0, vulnerabilities: [] } })
  assert.match(none.say, /does not prove/)
})
