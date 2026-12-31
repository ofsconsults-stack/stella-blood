import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Rates { result: string; time_last_update_utc: string; rates: Record<string, number> }

export const skill: Skill = {
  name: 'currency',
  tools: {
    convert: { description: 'Converts an amount of money to another currency.', parameters: {
      amount: { type: 'number', description: 'How much. 1 gives the exchange rate.', optional: true },
      from: { type: 'string', description: 'Three-letter code, such as USD or NGN' },
      to: { type: 'string', description: 'Three-letter code, such as EUR' },
    } },
  },
  operations: {
    async convert(host, args) {
      const amount = Number(args.amount ?? 1)
      const [from, to] = [String(args.from).toUpperCase(), String(args.to).toUpperCase()]
      const wrong = [from, to].find((code) => !/^[A-Z]{3}$/.test(code))
      if (wrong) return { ok: false, say: `"${wrong}" is not a currency code. Use three letters, such as USD.` }
      const { result, rates, time_last_update_utc: date } = await getJson<Rates>(host, `https://open.er-api.com/v6/latest/${from}`)
      const rate = result === 'success' ? rates[to] : undefined
      if (rate === undefined) return { ok: false, say: `I have no rate from ${from} to ${to}.` }
      const show = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: Math.max(6, Math.trunc(Math.abs(value)).toString().length + 2) })
      return { ok: true, say: `${show(amount)} ${from} = ${show(amount * rate)} ${to}, at the rate of ${date.slice(5, 16)}. Rates by Exchange Rate API.` }
    },
  },
}
