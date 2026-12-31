import { AHEAD, decide, FAMILIES, features, train, type Candle, type Pause, type Strategy } from './strategies.ts'

/** Part of the price that each purchase or sale costs: the fee of the exchange, and a worse price than the one shown. */
export const COST = 0.0007 + 0.0005
const YEAR = 24 * 365

export interface Result {
  /** 0.1 is ten percent. */
  profit: number
  /** What buying at the start and waiting would have made. */
  holding: number
  /** The largest fall from a high point. */
  worst: number
  trades: number
  /** Profit compared with how much it swung, per year. */
  sharpe: number
  /** How far the average hour is from zero, in standard errors. Below 2 it may well be luck. */
  certainty: number
}

/** What each hour made. A decision at the end of an hour is carried out at the start of the next one. */
export function returns(candles: Candle[], holds: boolean[], from: number, to: number): { hours: number[]; trades: number } {
  const hours: number[] = []
  let had = false
  let trades = 0
  for (let i = Math.max(from, 1); i < to; i++) {
    const has = holds[i - 1]!
    const { open, close } = candles[i]!
    const before = candles[i - 1]!.close
    let growth = 1
    if (had) growth *= open / before
    if (has !== had) {
      growth *= 1 - COST
      trades++
    }
    if (has) growth *= close / open
    hours.push(growth - 1)
    had = has
  }
  return { hours, trades }
}

export function judge(hours: number[], trades: number, holding: number): Result {
  let [money, top, worst] = [1, 1, 0]
  for (const hour of hours) {
    money *= 1 + hour
    top = Math.max(top, money)
    worst = Math.max(worst, 1 - money / top)
  }
  const mean = hours.reduce((a, b) => a + b, 0) / (hours.length || 1)
  const spread = Math.sqrt(hours.reduce((sum, hour) => sum + (hour - mean) ** 2, 0) / Math.max(1, hours.length - 1))
  const ratio = spread > 0 ? mean / spread : 0
  return { profit: money - 1, holding, worst, trades, sharpe: ratio * Math.sqrt(YEAR), certainty: ratio * Math.sqrt(hours.length) }
}

export interface Finding {
  family: Strategy['kind']
  /** The variant that was best on all prices so far. This is the one to use from now on. */
  strategy: Strategy
  /** Only from periods that its variants were not chosen on. */
  unseen: Result
  tried: number
}

/** Enough evidence to call it better than luck, although four families were tried. */
export const convincing = ({ unseen }: Finding) => unseen.certainty > 2.5 && unseen.profit > Math.max(0, unseen.holding) && unseen.trades >= 10

const FOLDS = 5

/**
 * Walk-forward test: choose the best variant on the past, use it on the next period, move on. The best family comes first.
 * Returns nothing if there are too few prices.
 */
export async function learn(candles: Candle[], pause: Pause): Promise<Finding[]> {
  const first = Math.floor(candles.length / 2)
  if (first < 700) return []
  const size = Math.floor((candles.length - first) / FOLDS)
  const rows = features(candles)
  const score = (holds: boolean[], to: number) => {
    const { hours, trades } = returns(candles, holds, 0, to)
    return trades < 4 ? -Infinity : judge(hours, trades, 0).sharpe
  }
  const start = first
  const end = first + size * FOLDS
  const holding = candles[end - 1]!.close / candles[start]!.open * (1 - COST) - 1

  type Variant = { strategy: Strategy; holds: boolean[] }
  const best = async (variants: Variant[], to: number) => {
    let found = { variant: variants[0]!, score: -Infinity }
    for (const variant of variants) {
      await pause()
      const now = score(variant.holds, to)
      if (now > found.score) found = { variant, score: now }
    }
    return found.variant
  }
  const walk = async (family: Strategy['kind'], tried: number, choose: (to: number) => Promise<Variant | null>): Promise<Finding | null> => {
    const holds: boolean[] = new Array<boolean>(candles.length).fill(false)
    for (let fold = 0; fold < FOLDS; fold++) {
      const from = first + fold * size
      const chosen = await choose(from)
      if (!chosen) return null
      // The decision at the end of the hour before counts for the first hour of the period.
      for (let i = from - 1; i < from + size; i++) holds[i] = chosen.holds[i]!
    }
    const now = await choose(candles.length)
    if (!now) return null
    const { hours, trades } = returns(candles, holds, start, end)
    return { family, strategy: now.strategy, unseen: judge(hours, trades, holding), tried }
  }

  const findings: (Finding | null)[] = []
  for (const family of Object.keys(FAMILIES) as (keyof typeof FAMILIES)[]) {
    const variants: Variant[] = []
    for (const strategy of FAMILIES[family]) {
      await pause()
      variants.push({ strategy, holds: decide(strategy, candles) })
    }
    findings.push(await walk(family, variants.length, (to) => best(variants, to)))
  }
  findings.push(await walk('model', 2, async (to) => {
    // `train` leaves out the last hours itself, so nothing from the period after `to` gets in.
    const model = await train(candles.slice(0, to), pause, rows.slice(0, to))
    if (!model) return null
    return best([0.53, 0.58].map((enter) => ({ kind: 'model' as const, ...model, enter })).map((strategy) => ({ strategy, holds: decide(strategy, candles, rows) })), to - AHEAD)
  }))
  return findings.filter((finding) => finding !== null).sort((a, b) => b.unseen.certainty - a.unseen.certainty)
}
