import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Found { coins: { id: string; name: string; symbol: string }[] }
type Prices = Record<string, Record<string, number>>
interface Market { name: string; symbol: string; current_price: number; price_change_percentage_24h: number | null; market_cap: number }
interface Pairs { pairs: { chainId: string; dexId: string; baseToken: { symbol: string; name: string; address: string }; quoteToken: { symbol: string }; priceUsd?: string; liquidity?: { usd?: number }; volume?: { h24?: number }; priceChange?: { h24?: number }; pairCreatedAt?: number; txns?: { h24?: { buys: number; sells: number } } }[] | null }
const API = 'https://api.coingecko.com/api/v3'
const show = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 8 })
const percent = (value: number) => `${value >= 0 ? 'up' : 'down'} ${Math.abs(value).toFixed(1)}%`

export const skill: Skill = {
  name: 'crypto',
  tools: {
    price: { description: 'Gets the price of a cryptocurrency.', parameters: { coin: { type: 'string', description: 'Name or symbol, such as bitcoin or ETH' }, currency: { type: 'string', description: 'Three-letter code. USD if left out.', optional: true } } },
    movers: { description: 'Lists which of the 250 largest coins rose and fell the most in a day.', parameters: {} },
    pairs: { description: 'Finds trading pairs of a token on decentralised exchanges, with their liquidity and trades.', parameters: { token: { type: 'string', description: 'Symbol, name or contract address' } } },
  },
  operations: {
    async price(host, args) {
      const currency = String(args.currency ?? 'usd').toLowerCase()
      // The search puts the largest coin first, which matters because many coins share a symbol.
      const { coins } = await getJson<Found>(host, `${API}/search?query=${encodeURIComponent(String(args.coin))}`)
      const coin = coins[0]
      if (!coin) return { ok: false, say: `I found no coin called "${args.coin}".` }
      const prices = await getJson<Prices>(host, `${API}/simple/price?ids=${encodeURIComponent(coin.id)}&vs_currencies=${encodeURIComponent(currency)}&include_24hr_change=true`)
      const price = prices[coin.id]?.[currency]
      if (price === undefined) return { ok: false, say: `I have no price for ${coin.name} in ${currency.toUpperCase()}.` }
      const change = prices[coin.id]![`${currency}_24h_change`]
      return { ok: true, say: `${coin.name} (${coin.symbol}) is ${show(price)} ${currency.toUpperCase()}${change === undefined ? '' : `, ${percent(change)} in 24 hours`}. Source: CoinGecko.` }
    },
    async movers(host) {
      const coins = (await getJson<Market[]>(host, `${API}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250`)).filter((coin) => coin.price_change_percentage_24h !== null)
      coins.sort((a, b) => b.price_change_percentage_24h! - a.price_change_percentage_24h!)
      const line = (coin: Market) => `- ${coin.name} (${coin.symbol.toUpperCase()}): ${show(coin.current_price)} USD, ${percent(coin.price_change_percentage_24h!)}`
      return { ok: true, say: `Rose the most:\n${coins.slice(0, 5).map(line).join('\n')}\nFell the most:\n${coins.slice(-5).reverse().map(line).join('\n')}\nSource: CoinGecko.` }
    },
    async pairs(host, { token }) {
      const { pairs } = await getJson<Pairs>(host, `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(String(token))}`)
      const best = (pairs ?? []).sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0)).slice(0, 4)
      if (best.length === 0) return { ok: false, say: `No pair has "${token}".` }
      const lines = best.map((p) => `- ${p.baseToken.symbol}/${p.quoteToken.symbol} on ${p.dexId} (${p.chainId}): ${p.priceUsd ?? '?'} USD, liquidity ${show(p.liquidity?.usd ?? 0)} USD, traded ${show(p.volume?.h24 ?? 0)} USD in 24 hours with ${p.txns?.h24?.buys ?? 0} buys and ${p.txns?.h24?.sells ?? 0} sells, since ${p.pairCreatedAt ? new Date(p.pairCreatedAt).toISOString().slice(0, 10) : 'unknown'}. Contract ${p.baseToken.address}`)
      return { ok: true, say: `${lines.join('\n')}\nAnyone can create a token with a known name. Compare the contract with the project's own site. Source: DEX Screener.` }
    },
  },
}
