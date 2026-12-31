import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Entry { date: string; amount: number; category: string; note?: string }
interface Book { limits: Record<string, number>; entries: Entry[] }
const read = async (host: SkillHost): Promise<Book> => (await host.store.get<Book>('book')) ?? { limits: {}, entries: [] }
const show = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })

export const skill: Skill = {
  name: 'budget',
  tools: {
    record: { description: 'Records money that was spent or received today.', parameters: {
      amount: { type: 'number', description: 'How much, without a currency' }, category: { type: 'string', description: 'Such as food or rent. Use "income" for money received.' }, note: { type: 'string', description: 'What it was', optional: true },
    } },
    limit: { description: 'Sets how much may be spent on a category each month.', parameters: { category: { type: 'string', description: 'Such as food' }, amount: { type: 'number', description: 'How much a month' } } },
    month: { description: 'Sums up a month against the budget.', parameters: { month: { type: 'string', description: 'As YYYY-MM. This month if left out.', optional: true } } },
  },
  operations: {
    async record(host, { amount, category, note }) {
      if (!(Number(amount) > 0)) return { ok: false, say: 'The amount must be more than zero.' }
      const book = await read(host)
      book.entries.push({ date: new Date().toLocaleDateString('sv'), amount: Number(amount), category: String(category).toLowerCase(), ...(note !== undefined && { note: String(note) }) })
      await host.store.set('book', book)
      return { ok: true, say: 'Recorded.' }
    },
    async limit(host, { category, amount }) {
      const book = await read(host)
      await host.store.set('book', { ...book, limits: { ...book.limits, [String(category).toLowerCase()]: Number(amount) } })
      return { ok: true, say: 'The budget is set.' }
    },
    async month(host, { month }) {
      const wanted = String(month ?? new Date().toLocaleDateString('sv').slice(0, 7))
      const { limits, entries } = await read(host)
      const sums = new Map<string, number>()
      for (const entry of entries) if (entry.date.startsWith(wanted)) sums.set(entry.category, (sums.get(entry.category) ?? 0) + entry.amount)
      const income = sums.get('income') ?? 0
      sums.delete('income')
      const spent = [...sums.values()].reduce((a, b) => a + b, 0)
      const lines = [...new Set([...sums.keys(), ...Object.keys(limits)])].map((name) => {
        const [sum, limit] = [sums.get(name) ?? 0, limits[name]]
        return `- ${name}: ${show(sum)}${limit === undefined ? '' : ` of ${show(limit)}, ${sum > limit ? `${show(sum - limit)} over` : `${show(limit - sum)} left`}`}`
      })
      return { ok: true, say: `${wanted}: income ${show(income)}, spent ${show(spent)}, ${income >= spent ? 'left over' : 'short by'} ${show(Math.abs(income - spent))}.\n${lines.join('\n')}`.trim() }
    },
  },
}
