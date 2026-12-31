import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Book, Instrument } from '../contracts/market.ts'
import { checkBook } from './check-book.ts'
import { ccxtFeed, decimalsOf } from './feeds/ccxt.ts'
import { toCoreMarket, toUnits } from './units.ts'

const instrument = (priceDecimals: number, quantityDecimals: number): Instrument =>
  ({ venue: 'test', symbol: 'X/USD', kind: 'coin', base: 'X', quote: 'USD', priceDecimals, quantityDecimals, minValue: 1, feeBps: 9.5 })

test('decimal numbers become exact units', () => {
  assert.equal(toUnits('0.1', 18), 100_000_000_000_000_000n)
  assert.equal(toUnits('88123.456', 2), 8_812_345n)
  assert.equal(toUnits(1e-7, 8), 10n)
  assert.equal(toUnits('5', 0), 5n)
  for (const bad of ['-1', 'NaN', '', '1,5', Infinity]) assert.throws(() => toUnits(bad, 2))
  assert.throws(() => toUnits('99999999999', 18), /Too large/)
})

test('price times quantity gives money, whatever the decimals', () => {
  for (const [p, q, price, quantity] of [[2, 6, '100.25', '2'], [10, 0, '0.0000123', '1000000'], [0, 0, '3', '7'], [3, 0, '151.123', '10']] as const) {
    const market = toCoreMarket(instrument(p, q), 5)
    const [level] = market.levels([{ price, quantity }])
    const money = (level!.price * level!.quantity) / market.scale
    assert.equal(Number(money) / 1e6, Number((Number(price) * Number(quantity)).toFixed(6)))
    assert.equal(market.price(price), level!.price)
  }
  assert.equal(toCoreMarket(instrument(2, 6), 5).feeBps, 10)
})

test('broken and old books are refused', () => {
  const good: Book = { time: 1000, asks: [{ price: 101, quantity: 1 }, { price: 102, quantity: 1 }], bids: [{ price: 100, quantity: 1 }, { price: 99, quantity: 1 }] }
  const check = (change: Partial<Book>, now = 1000) => () => checkBook(instrument(2, 2), { ...good, ...change }, now)
  assert.doesNotThrow(check({}))
  assert.throws(check({}, 100_000), /too old/)
  assert.throws(check({ asks: [] }), /empty/)
  assert.throws(check({ bids: [{ price: 101, quantity: 1 }] }), /not below/)
  assert.throws(check({ asks: [...good.asks].reverse() }), /out of order/)
  assert.throws(check({ bids: [{ price: 0.00001, quantity: 1 }] }), /too small/)
})

test('ccxt markets', async () => {
  assert.deepEqual([0.01, 1, 5, 0.5, 1e-8, 0.0005].map(decimalsOf), [2, 0, 0, 1, 8, 4])
  assert.throws(() => decimalsOf(NaN))
  const feed = ccxtFeed({
    id: 'demo',
    loadMarkets: async () => {},
    market: () => ({ spot: true, base: 'BTC', quote: 'USDT', taker: 0.001, precision: { price: 0.01, amount: 1e-5 }, limits: { cost: { min: 5 } } }),
    fetchOrderBook: async () => ({ timestamp: 5, asks: [[101, 1, 0]], bids: [[100, 2]] }),
  })
  const btc = await feed.instrument('BTC/USDT')
  assert.deepEqual([btc.priceDecimals, btc.quantityDecimals, btc.minValue, btc.feeBps], [2, 5, 5, 10])
  assert.deepEqual(checkBook(btc, await feed.book(btc), 5).asks, [{ price: 10_100n, quantity: 100_000n }])
})
