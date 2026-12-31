import type { Book, Level } from '../contracts/market.ts'
import type { Strategy } from './strategies.ts'

/** A simulated account. It has no place for a key, so nothing can turn it into a real one. */
export interface PaperAccount {
  coin: string
  started: number
  /** What it began with, and the price then, to compare with buying and waiting. */
  money: number
  firstPrice: number
  cash: number
  units: number
  strategy: Strategy
  /** Raised each time that the strategy changes. */
  version: number
  learned: number
  /** The last hour it decided on. */
  decided: number
  /** For the limit on losses in a day. */
  day: { date: string; worth: number; stopped: boolean }
  trades: PaperTrade[]
  /** Why the last check failed, if it did. */
  problem?: string
}
export interface PaperTrade { time: number; side: 'buy' | 'sell'; units: number; price: number; fee: number; version: number }

export const FEE = 0.0007
/** It sells and waits until the next day after losing this part in one day. */
export const DAY_LIMIT = 0.05
const KEPT_TRADES = 200

const number = (level: Level) => ({ price: Number(level.price), quantity: Number(level.quantity) })
export const middle = (book: Book) => (number(book.asks[0]!).price + number(book.bids[0]!).price) / 2
export const worth = (account: PaperAccount, price: number) => account.cash + account.units * price

/** Takes what others offer, from the best price on, as a real order would. Returns nothing if there isn't enough. */
function fill(levels: Level[], amount: number, of: 'money' | 'units'): { units: number; money: number } | null {
  let [left, units, money] = [amount, 0, 0]
  for (const { price, quantity } of levels.map(number)) {
    const take = Math.min(quantity, of === 'money' ? left / price : left)
    units += take
    money += take * price
    left -= of === 'money' ? take * price : take
    if (left <= amount * 1e-9) return { units, money }
  }
  return null
}

/** Changes the account to hold the coin or cash. Returns the same account if there is nothing to do. */
export function trade(account: PaperAccount, hold: boolean, book: Book, now: number): PaperAccount {
  const holds = account.units > 0
  if (hold === holds) return account
  const done = hold ? fill(book.asks, account.cash / (1 + FEE), 'money') : fill(book.bids, account.units, 'units')
  if (!done) throw new Error(`There are not enough offers for ${account.coin} now.`)
  const fee = done.money * FEE
  const entry: PaperTrade = { time: now, side: hold ? 'buy' : 'sell', units: done.units, price: done.money / done.units, fee, version: account.version }
  return {
    ...account,
    cash: hold ? Math.max(0, account.cash - done.money - fee) : account.cash + done.money - fee,
    units: hold ? done.units : 0,
    trades: [...account.trades, entry].slice(-KEPT_TRADES),
  }
}

/** One check. `hold` is what the strategy wants. The limit on losses goes first. */
export function step(account: PaperAccount, hold: boolean, book: Book, now: number): PaperAccount {
  const value = worth(account, middle(book))
  const date = new Date(now).toISOString().slice(0, 10)
  let day = account.day.date === date ? account.day : { date, worth: value, stopped: false }
  if (value < day.worth * (1 - DAY_LIMIT)) day = { ...day, stopped: true }
  return trade({ ...account, day }, hold && !day.stopped, book, now)
}
