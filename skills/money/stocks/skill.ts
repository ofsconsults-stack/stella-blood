import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'
import { bands, ema, last, macd, rsi, sma } from '../../lib/indicators.ts'

interface Chart { chart: { result: { meta: { currency: string; symbol: string; longName?: string; regularMarketPrice: number; regularMarketTime: number; fiftyTwoWeekHigh?: number; fiftyTwoWeekLow?: number }; timestamp?: number[]; indicators: { quote: { close?: (number | null)[] }[] } }[] | null } }
interface Search { quotes: { symbol: string; shortname?: string; longname?: string; quoteType: string; exchDisp?: string }[] }
const RANGES = ['5d', '1mo', '3mo', '6mo', '1y', '5y']
const show = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 7 })

async function chart(host: Parameters<Skill['operations'][string]>[0], symbol: unknown, range: string) {
  const data = await getJson<Chart>(host, `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(String(symbol).toUpperCase())}?interval=1d&range=${range}`, { 404: `There is no symbol "${symbol}". Use find to look it up.` })
  const result = data.chart.result?.[0]
  if (!result) throw new Error(`There is no price for "${symbol}".`)
  const closes = (result.timestamp ?? []).map((time, i) => ({ time, close: result.indicators.quote[0]?.close?.[i] })).filter((day): day is { time: number; close: number } => typeof day.close === 'number')
  return { meta: result.meta, closes }
}
const symbol = { type: 'string' as const, description: 'Ticker, such as AAPL, ^GSPC, EURUSD=X or DANGCEM.LG' }

export const skill: Skill = {
  name: 'stocks',
  tools: {
    find: { description: 'Finds the ticker of a company, fund or index.', parameters: { name: { type: 'string', description: 'Its name' } } },
    price: { description: 'Gets the price now and how it changed.', parameters: { symbol, range: { type: 'string', enum: RANGES, description: 'How far back to compare', optional: true } } },
    analyse: { description: 'Works out technical indicators: moving averages, RSI, MACD and Bollinger bands.', parameters: { symbol } },
  },
  operations: {
    async find(host, { name }) {
      const { quotes } = await getJson<Search>(host, `https://query1.finance.yahoo.com/v1/finance/search?quotesCount=5&newsCount=0&q=${encodeURIComponent(String(name))}`)
      return quotes.length ? { ok: true, say: quotes.map((q) => `- ${q.symbol}: ${q.longname ?? q.shortname ?? ''}, ${q.quoteType.toLowerCase()}, ${q.exchDisp ?? ''}`).join('\n') } : { ok: false, say: `Yahoo found nothing called "${name}". Try the ticker itself, or one word of the name.` }
    },
    async price(host, { symbol, range }) {
      const { meta, closes } = await chart(host, symbol, String(range ?? '1mo'))
      const change = (before?: number) => (before ? `${((meta.regularMarketPrice / before - 1) * 100).toFixed(1)}%` : 'unknown')
      return { ok: true, say: `${meta.longName ?? meta.symbol} (${meta.symbol}): ${show(meta.regularMarketPrice)} ${meta.currency} at ${new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC. `
        + `Since the last close ${change(closes.at(-2)?.close)}, over ${range ?? '1mo'} ${change(closes[0]?.close)}.${meta.fiftyTwoWeekHigh ? ` One-year range ${show(meta.fiftyTwoWeekLow ?? 0)} to ${show(meta.fiftyTwoWeekHigh)}.` : ''} Source: Yahoo Finance.` }
    },
    async analyse(host, { symbol }) {
      const { meta, closes } = await chart(host, symbol, '1y')
      const prices = closes.map((day) => day.close)
      if (prices.length < 60) return { ok: false, say: `${meta.symbol} has only ${prices.length} days of prices, which is too few.` }
      const price = prices.at(-1)!
      const strength = last(rsi(prices, 14))
      const { line, signal } = macd(prices)
      const band = bands(prices, 20)
      const mean = (days: number) => (prices.length >= days ? `${show(last(sma(prices, days)))} (price is ${price >= last(sma(prices, days)) ? 'above' : 'below'})` : 'too few days')
      return { ok: true, say: [
        `${meta.symbol} closed at ${show(price)} ${meta.currency}.`, `Average of 20 days: ${mean(20)}. Of 50 days: ${mean(50)}. Of 200 days: ${mean(200)}.`,
        `RSI (14): ${strength.toFixed(0)}, ${strength > 70 ? 'often read as overbought' : strength < 30 ? 'often read as oversold' : 'neutral'}.`,
        `MACD: ${line.toPrecision(3)}, signal ${signal.toPrecision(3)}, momentum is ${line > signal ? 'rising' : 'falling'}.`, `Bollinger bands: ${show(band.low)} to ${show(band.high)}.`, `Exponential average of 20 days: ${show(last(ema(prices, 20)))}.`,
        'Indicators describe the past. They don\'t predict.',
      ].join('\n') }
    },
  },
}
