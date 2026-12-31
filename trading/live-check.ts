// Reads real prices once from each built-in feed. Needs the internet, so it is not part of the tests.
import type { MarketFeed } from '../contracts/market.ts'
import { checkBook } from './check-book.ts'
import { gate } from './feeds/gate.ts'
import { hyperliquid } from './feeds/hyperliquid.ts'

const checks: [MarketFeed, string][] = [[gate, 'BTC_USDT'], [gate, 'PEPE_USDT'], [hyperliquid, 'HYPE/USDC']]

const results = await Promise.allSettled(checks.map(async ([feed, symbol]) => {
  const instrument = await feed.instrument(symbol)
  const book = await feed.book(instrument)
  const { asks, bids } = checkBook(instrument, book, Date.now())
  return `${feed.venue} ${symbol}: bid ${book.bids[0]!.price}, ask ${book.asks[0]!.price}, ${bids.length}+${asks.length} levels, fee ${instrument.feeBps} bps`
}))
for (const [i, result] of results.entries()) {
  console.log(result.status === 'fulfilled' ? `ok   ${result.value}` : `FAIL ${checks[i]![0].venue} ${checks[i]![1]}: ${result.reason}`)
}
process.exitCode = results.some((result) => result.status === 'rejected') ? 1 : 0
