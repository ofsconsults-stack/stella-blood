import type { Book } from '../../../contracts/market.ts'
import type { Skill, SkillHost, SkillResult } from '../../../contracts/skill.ts'
import { convincing, learn, type Finding } from '../../../trading/backtest.ts'
import { DAY_LIMIT, middle, step, trade, worth, type PaperAccount } from '../../../trading/paper.ts'
import { decide, describe, type Candle } from '../../../trading/strategies.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const HISTORY = 5000
const MOST_ACCOUNTS = 10
const MONEY = 10_000

async function ask<T>(host: SkillHost, body: object): Promise<T> {
  const response = await host.fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (response.status === 429) throw new Error('Hyperliquid is busy. Try again in a minute.')
  if (!response.ok) throw new Error(`Hyperliquid answered with error ${response.status}.`)
  return await response.json() as T
}

/** Only hours that are over. */
async function candles(host: SkillHost, coin: string, hours: number, now: number): Promise<Candle[]> {
  const found = await ask<{ t: number; T: number; o: string; h: string; l: string; c: string; v: string }[] | null>(host, { type: 'candleSnapshot', req: { coin, interval: '1h', startTime: now - hours * HOUR, endTime: now } })
  return (found ?? []).filter(({ T }) => T < now).map(({ t, o, h, l, c, v }) => ({ time: t, open: Number(o), high: Number(h), low: Number(l), close: Number(c), volume: Number(v) }))
}

async function book(host: SkillHost, coin: string, now: number): Promise<Book> {
  const found = await ask<{ time: number; levels: { px: string; sz: string }[][] } | null>(host, { type: 'l2Book', coin })
  const [bids = [], asks = []] = (found?.levels ?? []).map((side) => side.map(({ px, sz }) => ({ price: px, quantity: sz })))
  if (!found || bids.length === 0 || asks.length === 0) throw new Error(`There are no offers for ${coin} now.`)
  if (Math.abs(now - found.time) > 5 * 60_000) throw new Error('The prices are too old.')
  return { time: found.time, bids, asks }
}

const percent = (part: number) => `${part >= 0 ? '+' : ''}${(part * 100).toFixed(1)}%`
const money = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 7 })
/** At most one screen picture may be late. */
function pause(host: SkillHost) {
  let since = Date.now()
  return async () => {
    if (Date.now() - since < 12) return
    await host.sleep(0)
    since = Date.now()
  }
}
const load = async (host: SkillHost) => (await host.store.get<PaperAccount[]>('accounts')) ?? []
/** The background job and the chat may both change the accounts. One at a time. */
let line: Promise<unknown> = Promise.resolve()
function change<T>(host: SkillHost, work: (accounts: PaperAccount[]) => Promise<[PaperAccount[], T]>): Promise<T> {
  const next = line.then(async () => {
    const [accounts, result] = await work(await load(host))
    await host.store.set('accounts', accounts)
    return result
  })
  line = next.catch(() => {})
  return next
}

/** Takes the exact name on Hyperliquid, whatever the case. */
async function findCoin(host: SkillHost, words: unknown): Promise<string> {
  const known: Record<string, string> = { bitcoin: 'BTC', ethereum: 'ETH', ether: 'ETH', solana: 'SOL', dogecoin: 'DOGE', ripple: 'XRP', cardano: 'ADA' }
  const wanted = String(words).trim().replace(/[-/_]?usd[tc]?$/i, '') || 'BTC'
  const name = known[wanted.toLowerCase()] ?? wanted
  const { universe } = await ask<{ universe: { name: string; isDelisted?: boolean }[] }>(host, { type: 'meta' })
  const coin = universe.find((entry) => !entry.isDelisted && entry.name.toUpperCase() === name.toUpperCase())
  if (!coin) throw new Error(`Hyperliquid has no coin called "${wanted}". Use a symbol such as BTC.`)
  return coin.name
}

const COMPARE = 'Past results say little about the future, and no real money is used.'
function report(coin: string, found: Finding[], prices: Candle[]): string {
  const days = Math.round((prices.at(-1)!.time - prices[Math.floor(prices.length / 2)]!.time) / DAY)
  const lines = found.map(({ strategy, unseen, tried }) => `- ${describe(strategy)}: ${percent(unseen.profit)}, worst fall ${percent(-unseen.worst)}, ${unseen.trades} trades, certainty ${unseen.certainty.toFixed(1)}, best of ${tried} variants`)
  const good = found.filter(convincing).length
  const verdict = good > 0 ? `${good} ${good === 1 ? 'is' : 'are'} better than luck by these numbers. Test with simulated money before believing it.` : 'None is clearly better than luck. A certainty below 2.5 is not convincing.'
  return `Tests for ${coin} on ${days} days that the strategies were not chosen on, after fees. Buying and waiting made ${percent(found[0]!.unseen.holding)}.\n${lines.join('\n')}\n${verdict} ${COMPARE}`
}

function status(account: PaperAccount, price: number): string {
  const { coin, started, money: first, firstPrice, units, strategy, version, trades, day, problem } = account
  const value = worth(account, price)
  return `- ${coin}: ${money(value)} USD, ${percent(value / first - 1)} since ${new Date(started).toISOString().slice(0, 10)}. Buying and waiting: ${percent(price / firstPrice - 1)}. Holds ${units > 0 ? coin : 'cash'}. ${trades.length} trades. Strategy ${version}: ${describe(strategy)}.${day.stopped ? ` Paused until tomorrow after losing ${DAY_LIMIT * 100}% today.` : ''}${problem ? ` Last check failed: ${problem}` : ''}`
}

/** One check of one account. Learns again once a day. */
async function check(host: SkillHost, account: PaperAccount, now: number): Promise<PaperAccount> {
  const hour = Math.floor(now / HOUR) * HOUR
  if (account.decided >= hour) return account
  let next = account
  const old = now - account.learned > DAY
  const prices = await candles(host, account.coin, old ? HISTORY : 700, now)
  if (prices.length < 400) throw new Error('There are too few prices.')
  if (old) {
    const best = (await learn(prices, pause(host)))[0]
    // The same rule with the same numbers is not a new version.
    if (best) next = { ...next, learned: now, ...(JSON.stringify(best.strategy) !== JSON.stringify(next.strategy) && { strategy: best.strategy, version: next.version + 1 }) }
  }
  const { problem: _, ...clean } = next
  return { ...step(clean, decide(next.strategy, prices).at(-1)!, await book(host, account.coin, now), now), decided: hour }
}

const COIN = { coin: { type: 'string', description: 'Symbol, such as BTC' } } as const
async function honest(work: () => Promise<SkillResult>): Promise<SkillResult> {
  try {
    return await work()
  } catch (error) {
    return { ok: false, say: error instanceof Error ? error.message : String(error) }
  }
}

export const skill: Skill = {
  name: 'trading_lab',
  tools: {
    test: { description: 'Tests trading strategies for a coin on real past prices, and says which did best on prices they had not seen.', parameters: COIN },
    start: { description: 'Starts trading a coin with simulated money in the background. It improves its strategy every day.', parameters: { ...COIN, money: { type: 'number', description: 'Simulated US dollars. 10000 if left out.', optional: true } } },
    status: { description: 'Shows how the simulated trading is going.', parameters: {} },
    stop: { description: 'Stops the simulated trading of a coin and reports its result.', parameters: COIN },
  },
  background: 'check',
  operations: {
    test: (host, args) => honest(async () => {
      const coin = await findCoin(host, args.coin)
      const prices = await candles(host, coin, HISTORY, Date.now())
      const found = await learn(prices, pause(host))
      return found.length === 0 ? { ok: false, say: `There are too few prices of ${coin} for a fair test.` } : { ok: true, say: report(coin, found, prices), data: found }
    }),
    start: (host, args) => honest(async () => {
      const coin = await findCoin(host, args.coin)
      const amount = Number(args.money ?? MONEY)
      if (!(amount >= 100 && amount <= 1_000_000)) return { ok: false, say: 'Use between 100 and 1000000 simulated dollars.' }
      return change<SkillResult>(host, async (accounts) => {
        if (accounts.some((account) => account.coin === coin)) return [accounts, { ok: false, say: `${coin} is already being traded with simulated money.` }]
        if (accounts.length >= MOST_ACCOUNTS) return [accounts, { ok: false, say: `There can be ${MOST_ACCOUNTS} at a time. Stop one first.` }]
        const now = Date.now()
        const prices = await candles(host, coin, HISTORY, now)
        const best = (await learn(prices, pause(host)))[0]
        if (!best) return [accounts, { ok: false, say: `There are too few prices of ${coin} for a fair test.` }]
        const offers = await book(host, coin, now)
        const fresh: PaperAccount = {
          coin, started: now, money: amount, firstPrice: middle(offers), cash: amount, units: 0, strategy: best.strategy, version: 1, learned: now, decided: Math.floor(now / HOUR) * HOUR,
          day: { date: new Date(now).toISOString().slice(0, 10), worth: amount, stopped: false }, trades: [],
        }
        const account = step(fresh, decide(best.strategy, prices).at(-1)!, offers, now)
        return [[...accounts, account], { ok: true, say: `Started with ${money(amount)} simulated dollars. ${convincing(best) ? 'The strategy did better than luck in tests.' : 'No strategy was clearly better than luck in tests, so expect little.'} It checks every hour while Stella is open.\n${status(account, middle(offers))}` }]
      })
    }),
    status: (host) => honest(async () => {
      const accounts = await load(host)
      if (accounts.length === 0) return { ok: true, say: 'Nothing is being traded with simulated money.' }
      const prices = await ask<Record<string, string>>(host, { type: 'allMids' })
      return { ok: true, say: `${accounts.map((account) => status(account, Number(prices[account.coin] ?? account.firstPrice))).join('\n')}\n${COMPARE}`, data: accounts }
    }),
    stop: (host, args) => honest(async () => {
      const coin = await findCoin(host, args.coin)
      return change<SkillResult>(host, async (accounts) => {
        const account = accounts.find((one) => one.coin === coin)
        if (!account) return [accounts, { ok: false, say: `${coin} is not being traded with simulated money.` }]
        const now = Date.now()
        const offers = await book(host, coin, now)
        const sold = trade(account, false, offers, now)
        return [accounts.filter((one) => one !== account), { ok: true, say: `Stopped.\n${status(sold, middle(offers))}` }]
      })
    }),
    /** Runs in the background. One coin that fails doesn't stop the others. */
    check: (host) => change<SkillResult>(host, async (accounts) => {
      const now = Date.now()
      const next: PaperAccount[] = []
      for (const account of accounts) {
        next.push(await check(host, account, now).catch((error: unknown) => ({ ...account, problem: error instanceof Error ? error.message : String(error) })))
      }
      return [next, { ok: true, say: `${accounts.length} checked.` }]
    }),
  },
}
