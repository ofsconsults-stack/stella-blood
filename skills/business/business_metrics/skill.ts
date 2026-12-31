import type { Skill } from '../../../contracts/skill.ts'

type Formula = { needs: string[]; explain: string; solve(...values: number[]): Partial<Record<string, number>> }

/** Rates are in percent. */
export const FORMULAS: Record<string, Formula> = {
  margin: { needs: ['price', 'cost'], explain: 'Margin is profit divided by price. Markup is profit divided by cost.', solve: (price, cost) => ({ profit: price! - cost!, 'margin %': (price! - cost!) / price! * 100, 'markup %': (price! - cost!) / cost! * 100 }) },
  break_even: { needs: ['fixed_costs', 'price', 'cost_per_unit'], explain: 'Fixed costs divided by what each sale adds.', solve: (fixed, price, cost) => ({ 'units to sell': Math.ceil(fixed! / (price! - cost!)), revenue: Math.ceil(fixed! / (price! - cost!)) * price! }) },
  recurring_revenue: { needs: ['customers', 'monthly_price'], explain: 'MRR is customers times price. ARR is twelve times that.', solve: (customers, price) => ({ MRR: customers! * price!, ARR: customers! * price! * 12 }) },
  churn: { needs: ['customers_at_start', 'customers_lost'], explain: 'Lost customers divided by those at the start of the month.', solve: (start, lost) => ({ 'churn % a month': lost! / start! * 100, 'churn % a year': (1 - (1 - lost! / start!) ** 12) * 100, 'months a customer stays': start! / lost! }) },
  lifetime_value: { needs: ['monthly_price', 'margin_percent', 'churn_percent', 'cost_to_win_customer'], explain: 'LTV is monthly gross profit divided by monthly churn. Many investors look for LTV of at least 3 times CAC.', solve: (price, margin, churn, cac) => ({ LTV: price! * margin! / churn!, 'LTV to CAC': price! * margin! / churn! / cac!, 'months to earn back CAC': cac! / (price! * margin! / 100) }) },
  revenue_retention: { needs: ['starting_mrr', 'expansion', 'contraction', 'lost_mrr'], explain: 'Above 100% the existing customers grow by themselves.', solve: (start, more, less, lost) => ({ 'net retention %': (start! + more! - less! - lost!) / start! * 100, 'gross retention %': (start! - less! - lost!) / start! * 100 }) },
  loan: { needs: ['amount', 'yearly_rate_percent', 'months'], explain: 'Equal monthly payments.', solve: (amount, rate, months) => { const r = rate! / 1200; const pay = r === 0 ? amount! / months! : amount! * r / (1 - (1 + r) ** -months!); return { 'monthly payment': pay, 'total interest': pay * months! - amount! } } },
  runway: { needs: ['cash', 'monthly_income', 'monthly_costs'], explain: 'Cash divided by what is lost each month.', solve: (cash, income, costs) => (income! >= costs! ? { 'monthly surplus': income! - costs! } : { 'burn a month': costs! - income!, 'months left': cash! / (costs! - income!) }) },
  growth: { needs: ['start', 'end', 'years'], explain: 'The steady yearly growth that leads from start to end (CAGR).', solve: (start, end, years) => ({ 'growth % a year': ((end! / start!) ** (1 / years!) - 1) * 100 }) },
}

/** Value today of yearly cash flows, with a value for all years after the last one if growth is given. */
export function presentValue(flows: number[], rate: number, growth?: number): number {
  const discounted = flows.reduce((sum, flow, i) => sum + flow / (1 + rate / 100) ** (i + 1), 0)
  if (growth === undefined) return discounted
  if (growth >= rate) throw new Error('The growth for ever must be lower than the discount rate.')
  return discounted + flows.at(-1)! * (1 + growth / 100) / ((rate - growth) / 100) / (1 + rate / 100) ** flows.length
}
const show = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })
const numbers = (text: unknown) => String(text).split(/[;\s]+|,(?!\d{3}(?:\D|$))/).filter(Boolean).map((part) => Number(part.replaceAll(',', '')))

export const skill: Skill = {
  name: 'business_metrics',
  tools: {
    solve: { description: `Works out a business figure. The values each one needs, in this order: ${Object.entries(FORMULAS).map(([name, f]) => `${name}(${f.needs.join(', ')})`).join('; ')}.`, parameters: {
      figure: { type: 'string', enum: Object.keys(FORMULAS), description: 'What to work out' }, values: { type: 'string', description: 'The numbers in the order given, with ; between them' },
    } },
    present_value: { description: 'Works out NPV or a DCF valuation from yearly cash flows.', parameters: {
      flows: { type: 'string', description: 'Cash flow of each year, with ; between them' }, rate: { type: 'number', description: 'Discount rate in percent' },
      growth: { type: 'number', description: 'Yearly growth after the last year, in percent. Leave out to count only these years.', optional: true }, investment: { type: 'number', description: 'What is paid today', optional: true },
    } },
  },
  operations: {
    async solve(_, { figure, values }) {
      const formula = FORMULAS[String(figure)]!
      const given = numbers(values)
      if (given.length !== formula.needs.length || given.some(Number.isNaN)) return { ok: false, say: `${figure} needs ${formula.needs.length} numbers: ${formula.needs.join('; ')}.` }
      const result = Object.entries(formula.solve(...given))
      if (result.some(([, value]) => !Number.isFinite(value!))) return { ok: false, say: 'These numbers would divide by zero.' }
      return { ok: true, say: `${result.map(([name, value]) => `${name}: ${show(value!)}`).join('\n')}\n${formula.explain}` }
    },
    async present_value(_, { flows, rate, growth, investment }) {
      const years = numbers(flows)
      if (years.length === 0 || years.some(Number.isNaN)) return { ok: false, say: 'The cash flows must be numbers with ; between them.' }
      const value = presentValue(years, Number(rate), growth === undefined ? undefined : Number(growth))
      return { ok: true, say: `Value today: ${show(value)}${investment === undefined ? '' : `\nNPV after the investment: ${show(value - Number(investment))}`}\nThis depends strongly on the rate and the growth. Try others too.` }
    },
  },
}
