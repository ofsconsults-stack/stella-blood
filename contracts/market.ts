/** Something that can be bought and sold somewhere. The same for every kind of venue. */
export interface Instrument {
  venue: string
  /** The venue's own name for it. */
  symbol: string
  kind: 'coin' | 'token' | 'currency' | 'share'
  base: string
  quote: string
  priceDecimals: number
  quantityDecimals: number
  /** The smallest order, in the quote currency. */
  minValue: number
  /** The fee for an order that is filled at once. A hundredth of a percent each. */
  feeBps: number
}

export interface Level { price: string | number; quantity: string | number }

/** What others offer now, best price first. */
export interface Book { time: number; asks: Level[]; bids: Level[] }

/** Reads public prices. A feed takes no keys and can't place orders. */
export interface MarketFeed {
  venue: string
  instrument(symbol: string): Promise<Instrument>
  book(instrument: Instrument): Promise<Book>
}
