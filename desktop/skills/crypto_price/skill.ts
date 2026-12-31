import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../get.ts'

interface Found { coins: { id: string; name: string; symbol: string }[] }
type Prices = Record<string, Record<string, number>>

export const skill: Skill = {
  name: 'crypto_price',
  tools: {
    get: { description: 'Gets the price of a cryptocurrency.', parameters: {
      coin: { type: 'string', description: 'Name or symbol, such as bitcoin or ETH' },
      currency: { type: 'string', description: 'Three-letter code. USD if left out.', optional: true },
    } },
  },
  operations: {
    async get(host, args) {
      const currency = String(args.currency ?? 'usd').toLowerCase()
      // The search puts the largest coin first, which matters because many coins share a symbol.
      const { coins } = await getJson<Found>(host, `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(String(args.coin))}`)
      const coin = coins[0]
      if (!coin) return { ok: false, say: `I found no coin called "${args.coin}".` }
      const prices = await getJson<Prices>(host, `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coin.id)}&vs_currencies=${encodeURIComponent(currency)}&include_24hr_change=true`)
      const price = prices[coin.id]?.[currency]
      if (price === undefined) return { ok: false, say: `I have no price for ${coin.name} in ${currency.toUpperCase()}.` }
      const change = prices[coin.id]![`${currency}_24h_change`]
      return { ok: true, say: `${coin.name} (${coin.symbol}) is ${price.toLocaleString('en-US', { maximumSignificantDigits: 8 })} ${currency.toUpperCase()}${change === undefined ? '' : `, ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% in 24 hours`}. Source: CoinGecko.` }
    },
  },
}
