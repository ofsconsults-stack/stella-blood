import type { Book, Instrument } from '../contracts/market.ts'
import { toCoreMarket } from './units.ts'

const MAX_AGE_MS = 60_000

/** Throws if a book can't be real. Trading on a broken or old book would make a strategy look good. */
export function checkBook(instrument: Instrument, book: Book, now: number) {
  const { levels } = toCoreMarket(instrument, 0)
  const asks = levels(book.asks)
  const bids = levels(book.bids)
  const wrong = (why: string) => new Error(`${instrument.venue} ${instrument.symbol}: ${why}`)
  if (asks.length === 0 || bids.length === 0) throw wrong('one side of the book is empty')
  if (Math.abs(now - book.time) > MAX_AGE_MS) throw wrong('the prices are too old')
  if (bids[0]!.price >= asks[0]!.price) throw wrong('the best bid is not below the best ask')
  if ([...asks, ...bids].some((level) => level.price === 0n)) throw wrong('a price is too small for its decimals')
  if (asks.some((level, i) => i > 0 && level.price < asks[i - 1]!.price)) throw wrong('asks are out of order')
  if (bids.some((level, i) => i > 0 && level.price > bids[i - 1]!.price)) throw wrong('bids are out of order')
  return { asks, bids }
}
