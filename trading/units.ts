import type { Instrument, Level } from '../contracts/market.ts'

/** Paper accounts count money in millionths of the quote currency. */
export const MONEY_DECIMALS = 6
/** The largest amount that the core accepts: `MAX_AMOUNT` in core/paper.blood. */
const MAX_AMOUNT = 2n ** 60n

/** Turns a decimal number into a whole number of units, rounding down. */
export function toUnits(value: string | number, decimals: number): bigint {
  let text = String(value)
  if (/e/i.test(text)) text = Number(value).toFixed(Math.min(100, decimals + 1))
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text)
  if (!match) throw new Error(`Not a price or quantity: ${value}`)
  const units = BigInt(match[1] + (match[2] ?? '').slice(0, decimals).padEnd(decimals, '0'))
  if (units > MAX_AMOUNT) throw new Error(`Too large: ${value}`)
  return units
}

/** The `stella_market` and `stella_level` values of core/engine/stella_core.h. */
export function toCoreMarket(instrument: Instrument, slippageBps: number) {
  const digits = instrument.priceDecimals + instrument.quantityDecimals - MONEY_DECIMALS
  // With fewer digits than money has, prices get extra zeros instead.
  const extra = Math.max(0, -digits)
  const scale = 10n ** BigInt(Math.max(0, digits))
  if (scale > MAX_AMOUNT) throw new Error(`${instrument.symbol} has too many decimals.`)
  return {
    scale,
    lot: 1n,
    minValue: toUnits(instrument.minValue, MONEY_DECIMALS),
    feeBps: Math.ceil(instrument.feeBps),
    slippageBps,
    price: (value: string | number) => toUnits(value, instrument.priceDecimals + extra),
    levels: (levels: Level[]) =>
      levels.map((level) => ({
        price: toUnits(level.price, instrument.priceDecimals + extra),
        quantity: toUnits(level.quantity, instrument.quantityDecimals),
      })),
  }
}
