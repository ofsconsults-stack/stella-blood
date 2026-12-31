import type { Skill, SkillHost } from '../../../contracts/skill.ts'

type Habits = Record<string, string[]>
const all = async (host: SkillHost) => (await host.store.get<Habits>('habits')) ?? {}
const local = (time: Date) => time.toLocaleDateString('sv')

/** Days in a row up to today. A day that isn't over yet doesn't break it. */
export function streak(days: string[], now = new Date()): number {
  const done = new Set(days)
  const day = new Date(now)
  if (!done.has(local(day))) day.setDate(day.getDate() - 1)
  let count = 0
  for (; done.has(local(day)); day.setDate(day.getDate() - 1)) count++
  return count
}

export const skill: Skill = {
  name: 'habits',
  tools: {
    done: { description: 'Records that the user did a habit today. A new name starts a new habit.', parameters: { habit: { type: 'string', description: 'Such as "running"' } } },
    list: { description: 'Lists all habits with their streaks.', parameters: {} },
    remove: { description: 'Stops tracking a habit.', parameters: { habit: { type: 'string', description: 'Its name' } }, asks: ({ habit }) => `Delete the habit "${habit}" with its history?` },
  },
  operations: {
    async done(host, { habit }) {
      const habits = await all(host)
      const name = String(habit).toLowerCase()
      const days = [...new Set([...(Object.hasOwn(habits, name) ? habits[name]! : []), local(new Date())])]
      await host.store.set('habits', { ...habits, [name]: days })
      return { ok: true, say: `Recorded. ${name}: ${streak(days)} days in a row.` }
    },
    async list(host) {
      const lines = Object.entries(await all(host)).map(([name, days]) => `${name}: ${streak(days)} days in a row, ${days.length} in all, last on ${days.at(-1)}`)
      return { ok: true, say: lines.join('\n') || 'No habits are tracked yet.' }
    },
    async remove(host, { habit }) {
      const { [String(habit).toLowerCase()]: gone, ...rest } = await all(host)
      if (!gone) return { ok: false, say: `There is no habit "${habit}".` }
      await host.store.set('habits', rest)
      return { ok: true, say: 'Removed.' }
    },
  },
}
