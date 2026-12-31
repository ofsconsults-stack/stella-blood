import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SkillHost } from '../contracts/skill.ts'
import { skill } from '../skills/money/trading_lab/skill.ts'
import { COST, convincing, judge, learn, returns } from './backtest.ts'
import { step, trade, worth, type PaperAccount } from './paper.ts'
import { decide, FAMILIES, train, type Candle, type Strategy } from './strategies.ts'

/** The same numbers on every run. */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
function market(count: number, seed: number, drift: (i: number) => number): Candle[] {
  const random = dice(seed)
  let price = 100
  return Array.from({ length: count }, (_, i) => {
    const open = price
    price *= 1 + drift(i) + (random() + random() + random() - 1.5) * 0.008
    return { time: i * 3_600_000, open, close: price, high: Math.max(open, price), low: Math.min(open, price), volume: 100 + random() * 50 }
  })
}

const pause = async () => {}

test('no strategy can see the future', async () => {
  const candles = market(1200, 1, () => 0)
  const model = (await train(candles.slice(0, 1000), pause))!
  const strategies: Strategy[] = [...Object.values(FAMILIES).flat(), { kind: 'model', ...model, enter: 0.53 }]
  const changed = candles.map((candle, i) => (i < 1000 ? candle : { ...candle, close: candle.close * 3, volume: 9e9 }))
  for (const strategy of strategies) assert.deepEqual(decide(strategy, changed).slice(0, 1000), decide(strategy, candles).slice(0, 1000), strategy.kind)
})

test('a decision is carried out in the next hour, and every trade costs', () => {
  const flat = (open: number, close: number): Candle => ({ time: 0, open, close, high: 0, low: 0, volume: 1 })
  // The jump in the hour of the decision itself must not count.
  const candles = [flat(100, 100), flat(100, 200), flat(200, 220), flat(220, 220)]
  const { hours, trades } = returns(candles, [false, true, false, false], 0, 4)
  assert.equal(trades, 2)
  assert.ok(Math.abs(judge(hours, trades, 0).profit - (1.1 * (1 - COST) ** 2 - 1)) < 1e-12)
})

test('luck is not taken for skill, and a real pattern is found', async () => {
  const lucky = []
  for (let seed = 0; seed < 12; seed++) if ((await learn(market(3000, seed + 10, () => 0), pause)).some(convincing)) lucky.push(seed)
  assert.ok(lucky.length <= 1, `${lucky.length} of 12 random markets looked good`)
  const waves = await learn(market(3000, 5, (i) => (Math.floor(i / 200) % 2 === 0 ? 0.0022 : -0.0022)), pause)
  assert.ok(waves.some(convincing))
  assert.equal((await learn(market(500, 1, () => 0), pause)).length, 0)
})

const account = (change: Partial<PaperAccount> = {}): PaperAccount => ({
  coin: 'BTC', started: 0, money: 1000, firstPrice: 100, cash: 1000, units: 0, strategy: { kind: 'trend', fast: 6, slow: 72 }, version: 1, learned: 0, decided: 0,
  day: { date: '1970-01-01', worth: 1000, stopped: false }, trades: [], ...change,
})
const offers = (price: number, quantity = 1000) => ({ time: 0, asks: [{ price: price * 1.001, quantity }], bids: [{ price: price * 0.999, quantity }] })

test('simulated trades take real offers, pay fees, and can not spend more than there is', () => {
  const bought = trade(account(), true, { time: 0, asks: [{ price: 100, quantity: 5 }, { price: 110, quantity: 50 }], bids: [] }, 1)
  assert.equal(bought.cash, 0)
  assert.ok(bought.units > 9 && bought.units < 5 + 500 / 110)
  assert.equal(trade(bought, true, offers(100), 2), bought)
  const sold = trade(bought, false, offers(100), 2)
  assert.ok(sold.units === 0 && sold.cash < 1000 && sold.trades.length === 2)
  assert.throws(() => trade(account(), true, offers(100, 1), 1), /not enough offers/)
})

test('a large loss in a day stops trading until the next day', () => {
  const holding = account({ cash: 0, units: 10 })
  const stopped = step(holding, true, offers(90), 1000)
  assert.ok(stopped.day.stopped && stopped.units === 0)
  assert.equal(step(stopped, true, offers(90), 2000).units, 0)
  assert.ok(step(stopped, true, offers(90), 86_400_000 + 5).units > 0)
})

test('the skill starts once, checks once an hour, survives a failure and stops', async () => {
  const saved = new Map<string, unknown>()
  let asked = 0
  let broken = false
  const now = Date.now()
  const prices = market(2000, 3, () => 0.001)
  const host = {
    sleep: async () => {},
    store: { get: async (key: string) => structuredClone(saved.get(key)), set: async (key: string, value: unknown) => { saved.set(key, structuredClone(value)) } },
    fetch: async (_: string, { body }: { body: string }) => {
      asked++
      const { type } = JSON.parse(body) as { type: string }
      if (broken && type !== 'meta') return new Response('', { status: 500 })
      if (type === 'meta') return Response.json({ universe: [{ name: 'BTC' }] })
      if (type === 'allMids') return Response.json({ BTC: '101' })
      if (type === 'l2Book') return Response.json({ time: Date.now(), levels: [[{ px: '99', sz: '1000' }], [{ px: '100', sz: '1000' }]] })
      return Response.json(prices.map(({ open, high, low, close, volume }, i) => ({ t: now - (2001 - i) * 3_600_000, T: now - (2000 - i) * 3_600_000 - 1, o: `${open}`, h: `${high}`, l: `${low}`, c: `${close}`, v: `${volume}` })))
    },
  } as unknown as SkillHost
  const run = (name: string, args = {}) => skill.operations[name]!(host, args)
  const accounts = () => saved.get('accounts') as PaperAccount[]
  assert.match((await run('start', { coin: 'nothing' })).say, /no coin called/)
  const [first, second] = await Promise.all([run('start', { coin: 'bitcoin', money: 5000 }), run('start', { coin: 'BTC' })])
  assert.ok(first.ok && !second.ok)
  assert.match((await run('status')).say, /BTC: .* Strategy 1/)
  asked = 0
  await run('check')
  assert.equal(asked, 0)
  saved.set('accounts', accounts().map((one) => ({ ...one, decided: 0 })))
  broken = true
  await run('check')
  assert.match(accounts()[0]!.problem!, /error 500/)
  broken = false
  await run('check')
  assert.ok(accounts()[0]!.problem === undefined && accounts()[0]!.decided > 0)
  assert.ok(worth(accounts()[0]!, 100) > 4900)
  assert.match((await run('stop', { coin: 'BTC' })).say, /^Stopped/)
  assert.equal(accounts().length, 0)
})
