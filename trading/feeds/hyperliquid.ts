import type { MarketFeed } from '../../contracts/market.ts'
import { getJson } from './http.ts'

const ask = (body: object) =>
  getJson('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Hyperliquid spot, a decentralized exchange with its order book on its own chain. Symbols look like HYPE/USDC. */
export const hyperliquid: MarketFeed = {
  venue: 'hyperliquid',
  async instrument(symbol) {
    const { tokens, universe } = await ask({ type: 'spotMeta' })
    const byIndex = new Map<number, any>(tokens.map((token: any) => [token.index, token]))
    const wanted = symbol.toUpperCase()
    // Anyone can list a token, so names repeat. The exchange marks the original ones as canonical.
    const matches = universe.filter((pair: any) => pair.tokens.map((i: number) => byIndex.get(i)?.name.toUpperCase()).join('/') === wanted)
    const pair = matches.find((p: any) => byIndex.get(p.tokens[0]).isCanonical) ?? (matches.length === 1 ? matches[0] : undefined)
    if (!pair) throw new Error(matches.length ? `Several tokens are called ${symbol} on Hyperliquid.` : `Hyperliquid has no ${symbol}.`)
    const base = byIndex.get(pair.tokens[0])
    return {
      venue: 'hyperliquid',
      symbol: pair.name,
      kind: 'token',
      base: base.name,
      quote: byIndex.get(pair.tokens[1]).name,
      priceDecimals: 8 - base.szDecimals,
      quantityDecimals: base.szDecimals,
      minValue: 10,
      feeBps: 7,
    }
  },
  async book({ symbol }) {
    const { time, levels } = await ask({ type: 'l2Book', coin: symbol })
    const side = (list: { px: string; sz: string }[]) => list.map(({ px, sz }) => ({ price: px, quantity: sz }))
    return { time, bids: side(levels[0]), asks: side(levels[1]) }
  },
}
