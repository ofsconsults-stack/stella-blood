import type { MarketFeed } from '../../contracts/market.ts'
import { getJson } from './http.ts'

const API = 'https://api.gateio.ws/api/v4/spot'

/** Gate, a centralized exchange. Symbols look like BTC_USDT. */
export const gate: MarketFeed = {
  venue: 'gate',
  async instrument(symbol) {
    const pair = await getJson(`${API}/currency_pairs/${encodeURIComponent(symbol)}`)
    if (pair.trade_status !== 'tradable') throw new Error(`${symbol} can't be traded on Gate now.`)
    return {
      venue: 'gate',
      symbol,
      kind: 'coin',
      base: pair.base,
      quote: pair.quote,
      priceDecimals: pair.precision,
      quantityDecimals: pair.amount_precision,
      minValue: Number(pair.min_quote_amount ?? 0),
      feeBps: Number(pair.fee) * 100,
    }
  },
  async book({ symbol }) {
    const book = await getJson(`${API}/order_book?currency_pair=${encodeURIComponent(symbol)}&limit=50`)
    const levels = (side: [string, string][]) => side.map(([price, quantity]) => ({ price, quantity }))
    return { time: book.current, asks: levels(book.asks), bids: levels(book.bids) }
  },
}
