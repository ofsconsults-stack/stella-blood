import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Trade { date: string; side: 'buy' | 'sell'; symbol: string; amount: number; price: number; reason?: string }
export interface Position { amount: number; cost: number; profit: number }
const all = async (host: SkillHost) => (await host.store.get<Trade[]>('trades')) ?? []
const show = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 8 })

/** Average cost: a sale takes away its share of what was paid. */
export function positions(trades: Trade[]): Map<string, Position> {
  const result = new Map<string, Position>()
  for (const { side, symbol, amount, price } of trades) {
    const now = result.get(symbol) ?? { amount: 0, cost: 0, profit: 0 }
    if (side === 'buy') result.set(symbol, { ...now, amount: now.amount + amount, cost: now.cost + amount * price })
    else {
      const paid = now.cost * amount / now.amount
      const left = now.amount - amount
      result.set(symbol, { amount: left < 1e-12 ? 0 : left, cost: left < 1e-12 ? 0 : now.cost - paid, profit: now.profit + amount * price - paid })
    }
  }
  return result
}

export const skill: Skill = {
  name: 'trade_journal',
  tools: {
    record: { description: 'Records a simulated trade. This buys and sells nothing.', parameters: {
      side: { type: 'string', enum: ['buy', 'sell'], description: 'Which way' }, symbol: { type: 'string', description: 'Such as BTC or AAPL' }, amount: { type: 'number', description: 'How many' }, price: { type: 'number', description: 'Price of one' },
      reason: { type: 'string', description: 'Why, to learn from it later', optional: true },
    } },
    portfolio: { description: 'Lists open positions and the profit so far.', parameters: {} },
    history: { description: 'Lists the last trades with their reasons.', parameters: {} },
  },
  operations: {
    async record(host, args) {
      const trade: Trade = { date: new Date().toISOString().slice(0, 16), side: args.side as Trade['side'], symbol: String(args.symbol).toUpperCase(), amount: Number(args.amount), price: Number(args.price), ...(args.reason !== undefined && { reason: String(args.reason) }) }
      if (!(trade.amount > 0 && trade.price > 0)) return { ok: false, say: 'Amount and price must be more than zero.' }
      const trades = await all(host)
      const held = positions(trades).get(trade.symbol)?.amount ?? 0
      if (trade.side === 'sell' && trade.amount > held + 1e-12) return { ok: false, say: `You hold only ${show(held)} ${trade.symbol}.` }
      await host.store.set('trades', [...trades, trade])
      return { ok: true, say: `Recorded the simulated ${trade.side} of ${show(trade.amount)} ${trade.symbol} at ${show(trade.price)}.` }
    },
    async portfolio(host) {
      const lines = [...positions(await all(host))].map(([symbol, p]) => `- ${symbol}: ${p.amount ? `${show(p.amount)}, bought at ${show(p.cost / p.amount)} on average` : 'closed'}, profit from sales ${show(p.profit)}`)
      return { ok: true, say: lines.join('\n') || 'There are no trades yet.' }
    },
    async history(host) {
      const lines = (await all(host)).slice(-12).reverse().map((t) => `- ${t.date.replace('T', ' ')} ${t.side} ${show(t.amount)} ${t.symbol} at ${show(t.price)}${t.reason ? `: ${t.reason}` : ''}`)
      return { ok: true, say: lines.join('\n') || 'There are no trades yet.' }
    },
  },
}
