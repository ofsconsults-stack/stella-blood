import type { MarketFeed } from '../../contracts/market.ts'

/** The part of a ccxt exchange that is used here: https://github.com/ccxt/ccxt (MIT). */
interface CcxtExchange {
  id: string
  loadMarkets(): Promise<unknown>
  market(symbol: string): any
  fetchOrderBook(symbol: string, limit?: number): Promise<{ timestamp?: number; asks: any[]; bids: any[] }>
}

/** ccxt gives the size of the smallest step, such as 0.01. */
export function decimalsOf(step: number): number {
  for (let decimals = 0; decimals <= 18; decimals++) {
    const scaled = step * 10 ** decimals
    if (scaled >= 1 - 1e-9 && Math.abs(scaled - Math.round(scaled)) < 1e-6) return decimals
  }
  throw new Error(`Unexpected step size: ${step}`)
}

/** Any of the exchanges that ccxt supports. Symbols look like BTC/USDT. */
export function ccxtFeed(exchange: CcxtExchange): MarketFeed {
  return {
    venue: exchange.id,
    async instrument(symbol) {
      await exchange.loadMarkets()
      const market = exchange.market(symbol)
      if (!market.spot) throw new Error(`${symbol} is not a spot market on ${exchange.id}.`)
      if (market.taker === undefined) throw new Error(`${exchange.id} gives no fee for ${symbol}.`)
      return {
        venue: exchange.id,
        symbol,
        kind: 'coin',
        base: market.base,
        quote: market.quote,
        priceDecimals: decimalsOf(market.precision.price),
        quantityDecimals: decimalsOf(market.precision.amount),
        minValue: market.limits?.cost?.min ?? 0,
        feeBps: market.taker * 10_000,
      }
    },
    async book({ symbol }) {
      const book = await exchange.fetchOrderBook(symbol, 50)
      const levels = (side: any[]) => side.map(([price, quantity]) => ({ price, quantity }))
      return { time: book.timestamp ?? Date.now(), asks: levels(book.asks), bids: levels(book.bids) }
    },
  }
}
