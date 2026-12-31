import type { Skill, SkillHost } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

type Level = { px: string; sz: string }
interface Option { instrument_name: string; open_interest: number; mark_iv: number; underlying_price: number }
const usd = (amount: number) => (amount >= 1e6 ? `$${(amount / 1e6).toFixed(1)}M` : amount >= 1e3 ? `$${(amount / 1e3).toFixed(0)}K` : `$${amount.toFixed(amount < 10 ? 4 : 0)}`)
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

async function ask<T>(host: SkillHost, body: object): Promise<T | null> {
  const response = await host.fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (response.status === 500) return null
  if (!response.ok) throw new Error(`The exchange answered with error ${response.status}.`)
  return await response.json() as T | null
}

export const skill: Skill = {
  name: 'market_flow',
  tools: {
    orders: { description: 'Shows waiting orders and the last trades of a coin: buyers against sellers, and the largest ones.', parameters: { coin: { type: 'string', description: 'Its short name, such as BTC' } } },
    options: { description: 'Shows what the options market expects for BTC or ETH.', parameters: { coin: { type: 'string', description: 'The coin', enum: ['BTC', 'ETH'] } } },
  },
  operations: {
    async orders(host, args) {
      const coin = String(args.coin).toUpperCase()
      const [book, trades] = await Promise.all([
        // Rounded prices reach further from the middle.
        ask<{ levels: [Level[], Level[]] }>(host, { type: 'l2Book', coin, nSigFigs: 4 }), ask<{ side: string; px: string; sz: string; time: number }[]>(host, { type: 'recentTrades', coin }),
      ])
      if (!book?.levels[0].length || !book.levels[1].length) return { ok: false, say: `This exchange has no coin called ${coin}.` }
      const [bids, asks] = book.levels.map((side) => side.map(({ px, sz }) => ({ price: Number(px), money: Number(px) * Number(sz) }))) as [{ price: number; money: number }[], { price: number; money: number }[]]
      const [buy, sell] = [sum(bids.map((level) => level.money)), sum(asks.map((level) => level.money))]
      const largest = (side: { price: number; money: number }[]) => side.reduce((best, level) => (level.money > best.money ? level : best))
      const middle = (bids[0]!.price + asks[0]!.price) / 2
      const far = (price: number) => `${(Math.abs(price / middle - 1) * 100).toFixed(1)}%`
      const lines = [
        `${coin} at about ${middle.toPrecision(6)} dollars on Hyperliquid.`,
        `Waiting to buy down to ${far(bids.at(-1)!.price)} below: ${usd(buy)}. Waiting to sell up to ${far(asks.at(-1)!.price)} above: ${usd(sell)}. That is ${Math.round(buy / (buy + sell) * 100)}% buyers.`,
        `Largest orders: ${usd(largest(bids).money)} to buy at ${largest(bids).price}, ${usd(largest(asks).money)} to sell at ${largest(asks).price}.`,
      ]
      if (trades?.length) {
        const worth = (list: typeof trades) => sum(list.map(({ px, sz }) => Number(px) * Number(sz)))
        const top = trades.reduce((best, trade) => (Number(trade.sz) > Number(best.sz) ? trade : best))
        lines.push(`The last ${trades.length} trades were ${Math.round(worth(trades.filter(({ side }) => side === 'B')) / worth(trades) * 100)}% bought. The largest was ${usd(worth([top]))}, ${top.side === 'B' ? 'bought' : 'sold'}.`)
      }
      return { ok: true, say: lines.join('\n') }
    },
    async options(host, { coin }) {
      const { result } = await getJson<{ result: Option[] }>(host, `https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${coin}&kind=option`)
      const all = result.flatMap((option) => {
        const [, , day, month, year, strike, kind] = /^(\w+)-(\d{1,2})([A-Z]{3})(\d{2})-(\d+)-([CP])$/.exec(option.instrument_name) ?? []
        return kind ? [{ call: kind === 'C', strike: Number(strike), ends: Date.UTC(2000 + Number(year), MONTHS.indexOf(month!), Number(day), 8), open: option.open_interest, expected: option.mark_iv, price: option.underlying_price }] : []
      })
      const open = (call: boolean, list = all) => sum(list.filter((option) => option.call === call).map((option) => option.open))
      if (open(true) === 0) return { ok: false, say: 'Deribit has no open options for this coin now.' }
      const days = [...new Set(all.map((option) => option.ends))].map((ends) => { const list = all.filter((option) => option.ends === ends); return { ends, list, open: sum(list.map((option) => option.open)) } })
      const main = days.reduce((best, day) => (day.open > best.open ? day : best))
      const price = main.list[0]!.price
      // The price at which the owners of these options would get the least.
      const paid = (at: number) => sum(main.list.map((option) => option.open * Math.max(0, option.call ? at - option.strike : option.strike - at)))
      const pain = [...new Set(main.list.map((option) => option.strike))].reduce((best, strike) => (paid(strike) < paid(best) ? strike : best))
      const near = main.list.reduce((best, option) => (Math.abs(option.strike - price) < Math.abs(best.strike - price) ? option : best))
      const left = Math.max(1, (main.ends - Date.now()) / 86_400_000)
      return { ok: true, say: [
        `${coin} options on Deribit, with the price at ${Math.round(price)} dollars.`,
        `Puts per call: ${(open(false) / open(true)).toFixed(2)} (more than 1 means more protection against a fall).`,
        `Most are open for ${new Date(main.ends).toISOString().slice(0, 10)}. Their owners would get the least at ${pain} dollars ("max pain").`,
        `Expected swing until then: about ${(near.expected * Math.sqrt(left / 365)).toFixed(0)}% up or down (implied volatility ${near.expected.toFixed(0)}%).`,
      ].join('\n') }
    },
  },
}
