import type { Skill, SkillHost } from '../../../contracts/skill.ts'

interface Reminder { id: number; text: string; at: number }
const all = async (host: SkillHost) => (await host.store.get<Reminder[]>('reminders')) ?? []
const shown = (at: number) => new Date(at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Local time. Without a day, it is the next time the clock shows this. */
export function moment({ minutes, time, date }: Record<string, unknown>, now = Date.now()): number | undefined {
  if (minutes !== undefined) return Number(minutes) > 0 ? now + Number(minutes) * 60_000 : undefined
  const [, hour, minute] = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '09:00')) ?? []
  if (hour === undefined || Number(hour) > 23 || Number(minute) > 59 || (time === undefined && date === undefined)) return undefined
  const at = date === undefined ? new Date(now) : new Date(`${String(date)}T00:00:00`)
  at.setHours(Number(hour), Number(minute), 0, 0)
  if (date === undefined && at.getTime() <= now) at.setDate(at.getDate() + 1)
  return at.getTime() > now ? at.getTime() : undefined
}

export const skill: Skill = {
  name: 'reminders',
  background: 'check',
  often: true,
  tools: {
    set: { description: 'Sets a reminder, either in some minutes or at a time.', parameters: {
      text: { type: 'string', description: 'What to remind of' },
      minutes: { type: 'number', description: 'In how many minutes', optional: true },
      time: { type: 'string', description: 'Or at what time, 24 hours, such as "18:00"', optional: true },
      date: { type: 'string', description: 'The day as YYYY-MM-DD, if it isn\'t the next time this time comes', optional: true },
    } },
    list: { description: 'Lists open reminders.', parameters: {} },
    cancel: { description: 'Deletes a reminder.', parameters: { number: { type: 'number', description: 'Its number, from list' } } },
  },
  operations: {
    async set(host, args) {
      const at = moment(args)
      if (at === undefined) return { ok: false, say: 'I need a time that is still to come, such as minutes: 20, or time: "18:00".' }
      const text = String(args.text)
      if (host.platform === 'mobile') {
        if (at - Date.now() > 86_400_000 - 60_000) return { ok: false, say: 'On a phone I can only remind within the next 24 hours. For later, make a calendar event.' }
        const clock = new Date(at)
        await host.phone.alarm(clock.getHours(), clock.getMinutes(), text)
        return { ok: true, say: `An alarm is set for ${shown(at)}. You can change it in the clock app.` }
      }
      const reminders = await all(host)
      await host.store.set('reminders', [...reminders, { id: Math.max(0, ...reminders.map(({ id }) => id)) + 1, text, at }])
      return { ok: true, say: `I will remind you on ${shown(at)}, if Stella is open then.` }
    },
    async list(host) {
      if (host.platform === 'mobile') return { ok: true, say: 'Your reminders are alarms in the clock app.' }
      const reminders = (await all(host)).sort((a, b) => a.at - b.at)
      return { ok: true, say: reminders.length ? reminders.map(({ id, text, at }) => `${id}. ${text}, ${shown(at)}`).join('\n') : 'There are no reminders.' }
    },
    async cancel(host, { number }) {
      const reminders = await all(host)
      if (!reminders.some(({ id }) => id === number)) return { ok: false, say: `There is no reminder ${number}.` }
      await host.store.set('reminders', reminders.filter(({ id }) => id !== number))
      return { ok: true, say: 'Deleted.' }
    },
    async check(host) {
      const reminders = await all(host)
      const due = reminders.filter(({ at }) => at <= Date.now())
      if (due.length === 0) return { ok: true, say: '' }
      // Taken off first, so that an error can't make it appear for ever.
      await host.store.set('reminders', reminders.filter((one) => !due.includes(one)))
      for (const { text, at } of due) await host.notify('Reminder', Date.now() - at > 5 * 60_000 ? `${text} (${shown(at)})` : text)
      return { ok: true, say: '' }
    },
  },
}
