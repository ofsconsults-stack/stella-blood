/**
 * Strategies are data, never code. Each decides at the end of an hour whether to hold the coin or cash, and can only see
 * the hours before that.
 */
export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }

export type Strategy =
  /** Holds while the fast average is above the slow one. */
  | { kind: 'trend'; fast: number; slow: number }
  /** Buys after a sharp fall, and sells once the price has recovered. */
  | { kind: 'dip'; hours: number; low: number; high: number }
  /** Buys a new high, and sells at a new low. */
  | { kind: 'breakout'; enter: number; leave: number }
  /** A small trained model that guesses the chance of a rise. */
  | { kind: 'model'; weights: number[]; means: number[]; spreads: number[]; enter: number }

export function describe(strategy: Strategy): string {
  switch (strategy.kind) {
    case 'trend': return `follow the trend (${strategy.fast} against ${strategy.slow} hours)`
    case 'dip': return `buy dips (RSI over ${strategy.hours} hours below ${strategy.low}, sell above ${strategy.high})`
    case 'breakout': return `buy ${strategy.enter}-hour highs, sell ${strategy.leave}-hour lows`
    case 'model': return `a trained model (buys above ${Math.round(strategy.enter * 100)}% chance of a rise)`
  }
}

/** Has as many entries as there are values. Those without enough history are NaN. */
export function average(values: number[], hours: number): number[] {
  let sum = 0
  return values.map((value, i) => {
    sum += value - (i >= hours ? values[i - hours]! : 0)
    return i >= hours - 1 ? sum / hours : NaN
  })
}

function strength(closes: number[], hours: number): number[] {
  let up = 0
  let down = 0
  return closes.map((close, i) => {
    if (i === 0) return NaN
    const change = close - closes[i - 1]!
    const weight = 1 / Math.min(i, hours)
    up += (Math.max(change, 0) - up) * weight
    down += (Math.max(-change, 0) - down) * weight
    return i < hours ? NaN : down === 0 ? (up === 0 ? 50 : 100) : 100 - 100 / (1 + up / down)
  })
}

/** The highest or lowest of the `hours` before each hour, without that hour itself. */
function extreme(values: number[], hours: number, better: (a: number, b: number) => boolean): number[] {
  const queue: number[] = []
  return values.map((value, i) => {
    while (queue.length > 0 && queue[0]! < i - hours) queue.shift()
    const result = i >= hours ? values[queue[0]!]! : NaN
    while (queue.length > 0 && !better(values[queue.at(-1)!]!, value)) queue.pop()
    queue.push(i)
    return result
  })
}

/** What the model looks at, for each hour. */
export function features(candles: Candle[]): number[][] {
  const closes = candles.map(({ close }) => close)
  const volumes = candles.map(({ volume }) => volume)
  const [day, week, rsi, volume] = [average(closes, 24), average(closes, 168), strength(closes, 14), average(volumes, 168)]
  const moves = closes.map((close, i) => (i === 0 ? 0 : Math.abs(Math.log(close / closes[i - 1]!))))
  const [calm, usual] = [average(moves, 24), average(moves, 168)]
  const since = (i: number, hours: number) => Math.log(closes[i]! / (closes[i - hours] ?? NaN))
  return closes.map((close, i) => [since(i, 1), since(i, 6), since(i, 24), since(i, 72), close / day[i]! - 1, close / week[i]! - 1, rsi[i]! / 100, volumes[i]! / volume[i]!, calm[i]! / usual[i]!])
}

function chance(weights: number[], x: number[]): number {
  let sum = weights[0]!
  for (let k = 0; k < x.length; k++) sum += x[k]! * weights[k + 1]!
  return 1 / (1 + Math.exp(-sum))
}
const complete = (row: number[]) => row.every(Number.isFinite)
/** How far ahead the model looks. */
export const AHEAD = 24

/** Lets the screen go on for a moment. Phones run this code many times slower than computers. */
export type Pause = () => Promise<void>

/** Logistic regression. Few numbers to learn, because prices are mostly noise and a large model would learn that by heart. */
export async function train(candles: Candle[], pause: Pause, rows = features(candles)): Promise<{ weights: number[]; means: number[]; spreads: number[] } | null> {
  const samples: { x: number[]; y: number }[] = []
  // The last hours have no known outcome yet.
  for (let i = 0; i + AHEAD < candles.length; i += 4) if (complete(rows[i]!)) samples.push({ x: rows[i]!, y: candles[i + AHEAD]!.close > candles[i]!.close ? 1 : 0 })
  if (samples.length < 200) return null
  const size = samples[0]!.x.length
  const means = Array.from({ length: size }, (_, k) => samples.reduce((sum, { x }) => sum + x[k]!, 0) / samples.length)
  const spreads = means.map((mean, k) => Math.sqrt(samples.reduce((sum, { x }) => sum + (x[k]! - mean) ** 2, 0) / samples.length) || 1)
  const ready = samples.map(({ x, y }) => ({ x: x.map((value, k) => (value - means[k]!) / spreads[k]!), y }))
  const weights = new Array<number>(size + 1).fill(0)
  for (let round = 0; round < 150; round++) {
    if (round % 5 === 0) await pause()
    const slope = new Array<number>(size + 1).fill(0)
    for (const { x, y } of ready) {
      const miss = chance(weights, x) - y
      slope[0]! += miss
      for (let k = 0; k < size; k++) slope[k + 1]! += miss * x[k]!
    }
    for (let k = 0; k <= size; k++) weights[k]! -= 0.5 * (slope[k]! / ready.length + (k > 0 ? 0.02 * weights[k]! : 0))
  }
  return { weights, means, spreads }
}

/** For each hour: hold the coin (true) or cash, decided when that hour ends. */
export function decide(strategy: Strategy, candles: Candle[], rows?: number[][]): boolean[] {
  const closes = candles.map(({ close }) => close)
  let holds = false
  const follow = (enter: (i: number) => boolean, leave: (i: number) => boolean) => closes.map((_, i) => (holds = holds ? !leave(i) : enter(i)))
  switch (strategy.kind) {
    case 'trend': {
      const [fast, slow] = [average(closes, strategy.fast), average(closes, strategy.slow)]
      return closes.map((_, i) => fast[i]! > slow[i]!)
    }
    case 'dip': {
      const rsi = strength(closes, strategy.hours)
      return follow((i) => rsi[i]! < strategy.low, (i) => rsi[i]! > strategy.high)
    }
    case 'breakout': {
      const high = extreme(closes, strategy.enter, (a, b) => a > b)
      const low = extreme(closes, strategy.leave, (a, b) => a < b)
      return follow((i) => closes[i]! > high[i]!, (i) => closes[i]! < low[i]!)
    }
    case 'model': {
      const guesses = (rows ?? features(candles)).map((row) => (complete(row) ? chance(strategy.weights, row.map((value, k) => (value - strategy.means[k]!) / strategy.spreads[k]!)) : 0))
      return follow((i) => guesses[i]! > strategy.enter, (i) => guesses[i]! < 0.5)
    }
  }
}

/** Every variant that is tried, by family. */
export const FAMILIES: Record<'trend' | 'dip' | 'breakout', Strategy[]> = {
  trend: [6, 12, 24, 48].flatMap((fast) => [72, 120, 200, 336].map((slow) => ({ kind: 'trend' as const, fast, slow }))),
  dip: [14, 24, 48].flatMap((hours) => [25, 32, 40].flatMap((low) => [50, 60].map((high) => ({ kind: 'dip' as const, hours, low, high })))),
  breakout: [24, 48, 96, 168, 336].flatMap((enter) => [12, 24, 72].map((leave) => ({ kind: 'breakout' as const, enter, leave }))),
}
