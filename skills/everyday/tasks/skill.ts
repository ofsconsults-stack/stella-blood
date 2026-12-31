import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Task { id: number; text: string; due?: string; important: boolean; done?: string }
const all = async (host: SkillHost) => (await host.store.get<Task[]>('tasks')) ?? []
const today = () => new Date().toLocaleDateString('sv')

export const skill: Skill = {
  name: 'tasks',
  tools: {
    add: { description: 'Adds a task to the to-do list.', parameters: {
      text: { type: 'string', description: 'What to do' },
      due: { type: 'string', description: 'A date as YYYY-MM-DD', optional: true },
      important: { type: 'boolean', description: 'Whether it matters more than others', optional: true },
    } },
    list: { description: 'Lists open tasks, the most pressing first.', parameters: {} },
    finish: { description: 'Marks a task as done.', parameters: { number: { type: 'number', description: 'Its number, from list' } } },
  },
  operations: {
    async add(host, { text, due, important }) {
      if (due !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(due))) return { ok: false, say: 'The date must look like 2027-01-31.' }
      const tasks = await all(host)
      const id = Math.max(0, ...tasks.map((task) => task.id)) + 1
      await host.store.set('tasks', [...tasks, { id, text: String(text), important: important === true, ...(due !== undefined && { due: String(due) }) }])
      return { ok: true, say: `Added task ${id}.` }
    },
    async list(host) {
      const open = (await all(host)).filter((task) => !task.done)
      if (open.length === 0) return { ok: true, say: 'There is nothing to do.' }
      open.sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || Number(b.important) - Number(a.important) || a.id - b.id)
      const say = open.slice(0, 25).map((task) => `${task.id}. ${task.text}${task.important ? ', important' : ''}${task.due ? `, ${task.due < today() ? 'was due' : 'due'} ${task.due}` : ''}`)
      return { ok: true, say: say.join('\n') }
    },
    async finish(host, { number }) {
      const tasks = await all(host)
      const task = tasks.find((t) => t.id === number && !t.done)
      if (!task) return { ok: false, say: `There is no open task ${number}.` }
      task.done = today()
      await host.store.set('tasks', tasks)
      return { ok: true, say: `Done: ${task.text}` }
    },
  },
}
