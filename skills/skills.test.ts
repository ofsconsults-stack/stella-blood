import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { SkillHost } from '../contracts/skill.ts'
import { pickSkills } from '../shared/agent/pick.ts'
import { generate, readSkills } from '../tools/skills.ts'
import { FORMULAS, presentValue } from './business/business_metrics/skill.ts'
import { findSecrets } from './engineering/github/skill.ts'
import { calculate } from './everyday/calculator/skill.ts'
import { streak } from './everyday/habits/skill.ts'
import { moment } from './everyday/reminders/skill.ts'
import { convert } from './everyday/units/skill.ts'
import { skills } from './index.desktop.ts'
import { skills as phoneSkills } from './index.mobile.ts'
import { bands, ema, last, macd, rsi } from './lib/indicators.ts'
import { makeDocument, makeSheet, officeFacts, readCsv, readOffice } from './lib/office.ts'
import { makePdf } from './lib/pdf.ts'
import { feedItems, pageText } from './lib/text.ts'
import { audit } from './marketing/seo/skill.ts'
import { positions } from './money/trade_journal/skill.ts'
import { facts } from './security/file_check/skill.ts'
import { make } from './security/passwords/skill.ts'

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
  return skill!.operations[operation]!(host, args)
}

test('the index is up to date, and every tool exists', () => {
  for (const [file, text] of Object.entries(generate())) {
    assert.equal(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r', ''), text, `run "npm run skills" to renew ${file}`)
  }
  const names = new Set(skills.map((skill) => skill.name))
  for (const { name, skill, guide, keywords, uses } of skills) {
    assert.ok(keywords.length > 0, `${name} has no keywords`)
    for (const other of uses) assert.ok(names.has(other), `${name} uses ${other}, which does not exist`)
    assert.notEqual(skill === undefined, guide === undefined, `${name} must be either code or a guide`)
    if (!skill) continue
    assert.equal(skill.name, name)
    assert.ok(Object.keys(skill.tools).length > 0, `${name} has no tools`)
    for (const tool of Object.keys(skill.tools)) assert.ok(skill.operations[tool], `${name} has no operation ${tool}`)
  }
})

test('no skill exists twice', () => {
  const seen = new Map<string, string>()
  const once = (what: string, name: string) => { assert.equal(seen.get(what), undefined, `${name} and ${seen.get(what)} share "${what}"`); seen.set(what, name) }
  for (const { info, body } of readSkills()) {
    for (const what of [`name ${info.name}`, `description ${info.description.toLowerCase()}`, `text ${body}`, ...info.keywords.map((word) => `keyword ${word.toLowerCase()}`)]) once(what, info.name)
  }
})

test('every skill of the old apps has exactly one home', () => {
  const { old, homes } = JSON.parse(readFileSync(new URL('origins.json', import.meta.url), 'utf8')) as { old: string[]; homes: Record<string, string[]> }
  assert.deepEqual(Object.values(homes).flat().sort(), [...old].sort())
  const names = new Set([...skills, ...phoneSkills].map((skill) => skill.name))
  for (const home of Object.keys(homes)) assert.ok(names.has(home) || /^(app|left out): /.test(home), `${home} is not a skill`)
})

test('requests find the right skill', () => {
  const first = (request: string) => pickSkills(request, skills)[0]?.name
  assert.equal(first('Will it rain in Lagos tomorrow?'), 'weather')
  assert.equal(first('what is 15% of 80'), 'calculator')
  assert.equal(first('Convert 50 dollars to naira'), 'currency')
  assert.equal(first('What time is it in Tokyo?'), 'time')
  assert.equal(first('How much is bitcoin today?'), 'crypto')
  assert.equal(first('Who was Chinua Achebe?'), 'wikipedia')
  assert.equal(first('What is the meaning of lucid?'), 'dictionary')
  assert.equal(first('Is CVE-2021-44228 bad?'), 'vulnerabilities')
  assert.equal(first('Any earthquakes in Japan?'), 'earthquakes')
  assert.equal(first('Find the weather in Lagos and Accra in the background'), 'background_agent')
  assert.equal(first('Convert 5 miles to km'), 'units')
  assert.equal(first('Write a cover letter for a bank'), 'writing')
  assert.equal(first('Review this code for me: x = 1'), 'code_review')
  assert.equal(first('Add milk to my to-do list'), 'tasks')
  assert.equal(first('How far is Ibadan from Lagos?'), 'places')
  assert.equal(first('What is the RSI of AAPL stock?'), 'stocks')
  assert.equal(first('Paper trade solana for me'), 'trading_lab')
  assert.equal(first('Read the file plan.docx'), 'files')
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
  assert.equal((await run('crypto', 'price', { coin: 'btc' }, coin)).say, 'Bitcoin (BTC) is 98,765.4 USD, down 1.3% in 24 hours. Source: CoinGecko.')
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

test('units', () => {
  assert.equal(convert(1, 'mile', 'km'), 1.609344)
  assert.equal(convert(100, '°C', 'fahrenheit'), 212)
  assert.equal(convert(-40, 'f', 'c'), -40)
  assert.equal(convert(5, 'feet', 'inches'), 60)
  assert.equal(convert(1, 'GB', 'MiB'), 953.67432)
  for (const [from, to] of [['kg', 'km'], ['bananas', 'kg'], ['constructor', 'm']] as const) assert.throws(() => convert(1, from, to))
})

test('things that are kept: tasks, budget, trades', async () => {
  const saved = new Map<string, unknown>()
  const host = { store: { get: async (key: string) => structuredClone(saved.get(key)), set: async (key: string, value: unknown) => void saved.set(key, value) } } as unknown as SkillHost
  const go = async (name: string, operation: string, args = {}) => (await skills.find((s) => s.name === name)!.skill!.operations[operation]!(host, args)).say
  await go('tasks', 'add', { text: 'buy milk' })
  await go('tasks', 'add', { text: 'pay rent', due: '2020-01-01', important: true })
  assert.equal(await go('tasks', 'list'), '2. pay rent, important, was due 2020-01-01\n1. buy milk')
  await go('tasks', 'finish', { number: 2 })
  assert.equal(await go('tasks', 'list'), '1. buy milk')
  await go('budget', 'limit', { category: 'Food', amount: 100 })
  await go('budget', 'record', { amount: 130, category: 'food' })
  await go('budget', 'record', { amount: 500, category: 'income' })
  assert.match(await go('budget', 'month'), /income 500, spent 130, left over 370\.\n- food: 130 of 100, 30 over/)
  await go('contacts', 'save', { name: 'Ada Obi', company: 'Acme', note: 'met in Lagos' })
  await go('contacts', 'save', { name: 'ada obi', state: 'customer' })
  assert.match(await go('contacts', 'find', { words: 'acme customer' }), /^1 found\.\n.*Ada Obi.*met in Lagos/)
  assert.match(await go('trade_journal', 'record', { side: 'sell', symbol: 'btc', amount: 1, price: 1 }), /You hold only 0 BTC/)
  assert.deepEqual(positions([{ date: '', side: 'buy', symbol: 'X', amount: 1, price: 10 }, { date: '', side: 'buy', symbol: 'X', amount: 1, price: 20 }, { date: '', side: 'sell', symbol: 'X', amount: 1, price: 25 }]).get('X'), { amount: 1, cost: 15, profit: 10 })
  assert.equal(streak(['2027-01-01', '2027-01-02', '2027-01-03'], new Date(2027, 0, 4, 12)), 3)
  assert.equal(streak(['2027-01-01'], new Date(2027, 0, 4, 12)), 0)
})

test('business figures', async () => {
  assert.equal(Math.round(FORMULAS.loan!.solve(100_000, 6, 360)['monthly payment']! * 100) / 100, 599.55)
  assert.deepEqual(FORMULAS.break_even!.solve(1000, 25, 5), { 'units to sell': 50, revenue: 1250 })
  assert.ok(Math.abs(presentValue([110, 121], 10) - 200) < 1e-9)
  assert.ok(Math.abs(presentValue([100], 10, 0) - 1000) < 1e-9)
  assert.throws(() => presentValue([100], 5, 5))
  assert.match((await run('business_metrics', 'solve', { figure: 'margin', values: '1,200; 900' })).say, /^profit: 300\nmargin %: 25/)
  assert.equal((await run('business_metrics', 'solve', { figure: 'margin', values: '5' })).ok, false)
  assert.equal((await run('business_metrics', 'solve', { figure: 'break_even', values: '100; 5; 5' })).ok, false)
})

test('indicators', () => {
  const rising = Array.from({ length: 60 }, (_, i) => i + 1)
  assert.equal(last(rsi(rising, 14)), 100)
  assert.equal(last(rsi(rising.map(() => 5), 14)), 50)
  assert.equal(last(ema([1, 2, 3], 3)), 2)
  // The prices and the result of the example in Wilder's method as published by StockCharts.
  const known = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282]
  assert.equal(last(rsi(known, 14)).toFixed(1), '70.5')
  assert.ok(Math.abs(macd(rising).line - 7) < 1e-9)
  assert.deepEqual(bands([1, 1, 1], 3), { low: 1, high: 1 })
})

test('Office files can be written and read', () => {
  const text = '# Plan & goals\nHello <b> **bold** end\n- one'
  assert.equal(readOffice('a.docx', makeDocument(text)), 'Plan & goals\nHello <b> bold end\n• one')
  assert.equal(readOffice('a.xlsx', makeSheet('name,amount\n"Obi, Ada",12.5\n,=1+1\n"say ""hi""",007')), 'Sheet 1\nname,amount\n"Obi, Ada",12.5\n,=1+1\n"say ""hi""",007')
  assert.deepEqual(readCsv('a,b\r\n"x\ny",\n'), [['a', 'b'], ['x\ny', '']])
  assert.throws(() => readOffice('a.docx', new Uint8Array([1, 2, 3])), /damaged/)
  assert.equal(readOffice('a.pdf', new Uint8Array()), undefined)
  assert.deepEqual(officeFacts(new Uint8Array([1])), [])
  const pdf = new TextEncoder().encode('%PDF-1.4 /Author (Ada \\(A\\)) /JavaScript')
  assert.deepEqual(facts(pdf), ['Kind by its content: PDF', 'Author: Ada \\(A\\)', 'It has scripts, which is unusual'])
})

test('pages, feeds and leaks', () => {
  assert.deepEqual(pageText('<title>A &amp; B</title><nav>menu</nav><main><h1>Hi</h1><p>One<br>two&nbsp;&#8364;</p><script>x()</script><ul><li>a<li>b</ul></main>'), { title: 'A & B', text: 'Hi\nOne\ntwo €\n- a\n- b' })
  assert.deepEqual(feedItems('<rss><item><title><![CDATA[A < B]]></title><link>l</link></item></rss>')[0], { title: 'A < B', link: 'l', date: '', source: '' })
  assert.deepEqual(findSecrets(`a\nkey = "AKIA${'A'.repeat(16)}"\npassword = "hunter2hunter2"`), [{ kind: 'AWS key', line: 2 }, { kind: 'password in code', line: 3 }])
  const { fix } = audit('<html lang="en"><title>A good title for a page</title><h1>x</h1><img src="a">', 'https://a.b')
  assert.ok(fix.some((line) => line.includes('1 of 1 images')) && !fix.some((line) => line.includes('title has')))
  assert.match(make(40, false), /^[a-zA-Z2-9]{40}$/)
})

/** A host that notes what a skill asks of the device. */
function deviceHost(platform: 'desktop' | 'mobile') {
  const saved = new Map<string, unknown>()
  const asked: unknown[][] = []
  const note = (what: string) => async (...args: unknown[]): Promise<never> => { asked.push([what, ...args]); return undefined as never }
  const host = {
    platform, open: note('open'), notify: note('notify'), phone: { alarm: note('alarm'), timer: note('timer') }, control: async (...args: unknown[]) => { asked.push(args); return platform === 'desktop' },
    store: { get: async (key: string) => saved.get(key), set: async (key: string, value: unknown) => { saved.set(key, value) } },
    files: { write: async (path: string, bytes: Uint8Array) => { asked.push(['write', path, new TextDecoder().decode(bytes)]) } },
  } as unknown as SkillHost
  const run = (name: string, operation: string, args: Record<string, unknown>) => [...skills, ...phoneSkills].find((s) => s.name === name)!.skill!.operations[operation]!(host, args)
  return { run, asked, saved }
}

test('messages, events and songs are prepared, not sent', async () => {
  const { run, asked } = deviceHost('mobile')
  await run('messages', 'email', { to: 'ada@example.com', subject: 'Tea & cake?', text: 'Hi\nAda' })
  await run('messages', 'message', { app: 'whatsapp', number: '+234 803 000', text: 'On my way' })
  await run('messages', 'message', { app: 'sms', number: '0803-000', text: 'ok' })
  await run('play', 'open', { what: 'Water No Get Enemy', on: 'spotify' })
  await run('phone', 'call', { number: '+1 (555) 01-00' })
  assert.deepEqual(asked.splice(0).map(([, address]) => address), [
    'mailto:ada%40example.com?subject=Tea%20%26%20cake%3F&body=Hi%0D%0AAda', 'https://wa.me/234803000?text=On%20my%20way', 'sms:0803000?body=ok',
    'https://open.spotify.com/search/Water%20No%20Get%20Enemy', 'tel:%2B15550100',
  ])
  assert.equal((await run('messages', 'email', { to: 'a@b.c?bcc=x@y.z', subject: '', text: '' })).ok, false)
  await run('calendar', 'event', { title: 'Dentist', date: '2027-01-31', time: '23:30', minutes: 45, place: 'Main St 1, Lagos' })
  assert.equal(asked.pop()![1], 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Dentist&dates=20270131T233000/20270201T001500&location=Main%20St%201%2C%20Lagos')
  await run('calendar', 'event', { title: 'Holiday; at last', date: '2027-02-28', as: 'file' })
  const [, path, text] = asked.pop() as [string, string, string]
  assert.equal(path, 'Events/2027-02-28 Holiday at last.ics')
  assert.ok(text.includes('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301\r\nSUMMARY:Holiday\\; at last\r\n'), text)
})

test('sound and brightness only take sensible values', async () => {
  const { run, asked } = deviceHost('desktop')
  for (const to of ['40', '40%', 'UP', 'mute']) assert.equal((await run('sound', 'volume', { to })).ok, true)
  assert.deepEqual(asked, [['volume', '40'], ['volume', '40'], ['volume', 'up'], ['volume', 'mute']])
  for (const to of ['120', 'loud', '-5']) assert.equal((await run('sound', 'volume', { to })).ok, false)
  assert.equal((await run('sound', 'brightness', { to: 30 })).say, 'The brightness is at 30 percent.')
  assert.match((await deviceHost('mobile').run('sound', 'brightness', { to: 30 })).say, /settings/)
})

test('reminders come once and at their time', async () => {
  const noon = new Date(2027, 0, 31, 12).getTime()
  assert.equal(moment({ minutes: 20 }, noon), noon + 1_200_000)
  assert.equal(moment({ time: '18:00' }, noon), noon + 6 * 3_600_000)
  assert.equal(new Date(moment({ time: '08:00' }, noon)!).getDate(), 1)
  assert.equal(moment({ time: '08:00', date: '2027-01-31' }, noon), undefined)
  assert.equal(moment({}, noon), undefined)

  const { run, asked, saved } = deviceHost('desktop')
  await run('reminders', 'set', { text: 'Tea', minutes: 5 })
  await run('reminders', 'check', {})
  assert.deepEqual(asked, [])
  const [tea] = saved.get('reminders') as { at: number }[]
  tea!.at = Date.now() - 1000
  await run('reminders', 'check', {})
  await run('reminders', 'check', {})
  assert.deepEqual(asked, [['notify', 'Reminder', 'Tea']])
  const phone = deviceHost('mobile')
  assert.equal((await phone.run('reminders', 'set', { text: 'Tea', minutes: 60 * 30 })).ok, false)
  await phone.run('reminders', 'set', { text: 'Tea', minutes: 90 })
  assert.equal(phone.asked[0]![0], 'alarm')
})

test('a PDF has the letters it can have', () => {
  const pdf = new TextDecoder('latin1').decode(makePdf('# Title\n\n- 5 € (net)\n' + 'word '.repeat(2000)))
  assert.match(pdf, /^%PDF-1\.4/)
  assert.ok(pdf.includes('(5 \\200 \\(net\\)) Tj'))
  assert.ok(Number(/\/Count (\d+)/.exec(pdf)![1]) > 2)
  // Every object is where the table says.
  const table = pdf.slice(pdf.lastIndexOf('xref\n0'))
  for (const [i, [, at]] of [...table.matchAll(/^(\d{10}) 00000 n/gm)].entries()) assert.ok(pdf.startsWith(`${i + 1} 0 obj`, Number(at)))
  assert.throws(() => makePdf('你好'), /docx/)
})
