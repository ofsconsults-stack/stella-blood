/** Technical indicators. Each list starts at the first day for which there are enough prices. */

export const last = (values: number[]) => values.at(-1) ?? NaN

export function sma(prices: number[], days: number): number[] {
  return prices.slice(days - 1).map((_, i) => prices.slice(i, i + days).reduce((a, b) => a + b, 0) / days)
}

/** Starts from a simple average, as most charts do. */
export function ema(prices: number[], days: number): number[] {
  if (prices.length < days) return []
  const result = [sma(prices.slice(0, days), days)[0]!]
  for (const price of prices.slice(days)) result.push(last(result) + (price - last(result)) * 2 / (days + 1))
  return result
}

/** Wilder's relative strength, from 0 to 100. */
export function rsi(prices: number[], days: number): number[] {
  const changes = prices.slice(1).map((price, i) => price - prices[i]!)
  if (changes.length < days) return []
  let up = changes.slice(0, days).reduce((sum, c) => sum + Math.max(c, 0), 0) / days
  let down = changes.slice(0, days).reduce((sum, c) => sum + Math.max(-c, 0), 0) / days
  const value = () => (down === 0 ? (up === 0 ? 50 : 100) : 100 - 100 / (1 + up / down))
  const result = [value()]
  for (const change of changes.slice(days)) {
    up = (up * (days - 1) + Math.max(change, 0)) / days
    down = (down * (days - 1) + Math.max(-change, 0)) / days
    result.push(value())
  }
  return result
}

export function macd(prices: number[]): { line: number; signal: number } {
  const [fast, slow] = [ema(prices, 12), ema(prices, 26)]
  const line = slow.map((value, i) => fast[i + 14]! - value)
  return { line: last(line), signal: last(ema(line, 9)) }
}

export function bands(prices: number[], days: number): { low: number; high: number } {
  const recent = prices.slice(-days)
  const mean = recent.reduce((a, b) => a + b, 0) / days
  const spread = 2 * Math.sqrt(recent.reduce((sum, price) => sum + (price - mean) ** 2, 0) / days)
  return { low: mean - spread, high: mean + spread }
}
