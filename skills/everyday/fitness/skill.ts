import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Entry { date: string; kind: string; amount: number; unit: string; note?: string }
const all = async (host: SkillHost) => (await host.store.get<Entry[]>('log')) ?? []

export const skill: Skill = {
  name: 'fitness',
  tools: {
    log: { description: 'Records a workout, a meal or a measurement of today.', parameters: {
      kind: { type: 'string', description: 'Such as running, push-ups, calories or weight' }, amount: { type: 'number', description: 'How much' },
      unit: { type: 'string', description: 'Such as km, minutes, kcal or kg. Leave out for a count.', optional: true }, note: { type: 'string', description: 'More about it', optional: true },
    } },
    summary: { description: 'Sums up the log by kind.', parameters: { days: { type: 'number', description: 'How many days back. 7 if left out.', optional: true } } },
  },
  operations: {
    async log(host, { kind, amount, unit, note }) {
      const entry: Entry = { date: new Date().toLocaleDateString('sv'), kind: String(kind).toLowerCase(), amount: Number(amount), unit: String(unit ?? ''), ...(note !== undefined && { note: String(note) }) }
      await host.store.set('log', [...await all(host), entry])
      return { ok: true, say: 'Recorded.' }
    },
    async summary(host, { days }) {
      const start = new Date()
      start.setDate(start.getDate() - Math.max(1, Number(days ?? 7)) + 1)
      const recent = (await all(host)).filter((entry) => entry.date >= start.toLocaleDateString('sv'))
      const groups = new Map([...new Set(recent.map((entry) => `${entry.kind}|${entry.unit}`))].map((group) => [group, recent.filter((entry) => `${entry.kind}|${entry.unit}` === group)]))
      const lines = [...groups].map(([key, entries]) => {
        const [kind, unit] = key.split('|')
        const sum = entries.reduce((total, entry) => total + entry.amount, 0)
        return `${kind}: ${entries.length} times, total ${Number(sum.toFixed(2))} ${unit}, average ${Number((sum / entries.length).toFixed(2))}, last ${entries.at(-1)!.amount} on ${entries.at(-1)!.date}`
      })
      return { ok: true, say: lines.join('\n') || 'Nothing was recorded in that time.' }
    },
  },
}
