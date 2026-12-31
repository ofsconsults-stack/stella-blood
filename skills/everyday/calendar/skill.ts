import type { Skill } from '../../../contracts/skill.ts'

const DAY = 86_400_000
/** Written as in the calendar formats: 20270131T093000. No time zone means that of the user. */
const stamp = (date: Date) => date.toISOString().slice(0, 19).replace(/[-:]/g, '')
const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
/** Lines may have 75 bytes at most. */
function fold(line: string): string {
  const parts = ['']
  for (const letter of line) {
    if (new TextEncoder().encode(parts.at(-1)! + letter).length > 73) parts.push('')
    parts[parts.length - 1] += letter
  }
  return parts.join('\r\n ')
}

export const skill: Skill = {
  name: 'calendar',
  tools: { event: { description: 'Prepares a calendar event. The user saves it.', parameters: {
    title: { type: 'string', description: 'What it is' },
    date: { type: 'string', description: 'The day as YYYY-MM-DD' },
    time: { type: 'string', description: 'When it starts, 24 hours, such as "14:30". Leave it out for a whole day.', optional: true },
    minutes: { type: 'number', description: 'How long it takes. 60 if left out.', optional: true },
    place: { type: 'string', description: 'Where it is', optional: true },
    as: { type: 'string', description: 'google opens Google Calendar. file saves a file for other calendars.', enum: ['google', 'file'], optional: true },
  } } },
  operations: {
    async event(host, { title, date, time, minutes, place, as }) {
      const start = new Date(`${String(date)}T${String(time ?? '00:00').padStart(5, '0')}:00Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || Number.isNaN(start.getTime())) return { ok: false, say: 'The date must look like 2027-01-31 and the time like 14:30.' }
      const end = new Date(start.getTime() + (time === undefined ? DAY : Math.max(1, Number(minutes ?? 60)) * 60_000))
      const [from, to] = [start, end].map((moment) => (time === undefined ? stamp(moment).slice(0, 8) : stamp(moment)))
      if (as !== 'file') {
        await host.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(String(title))}&dates=${from}/${to}${place ? `&location=${encodeURIComponent(String(place))}` : ''}`)
        return { ok: true, say: 'The event is ready in Google Calendar. Check it and press Save.' }
      }
      const kind = time === undefined ? ';VALUE=DATE' : ''
      const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Stella//EN', 'BEGIN:VEVENT', `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@stella`, `DTSTAMP:${stamp(new Date())}Z`, `DTSTART${kind}:${from}`, `DTEND${kind}:${to}`, `SUMMARY:${escape(String(title))}`, ...(place ? [`LOCATION:${escape(String(place))}`] : []), 'END:VEVENT', 'END:VCALENDAR', '']
      const path = `Events/${String(date)} ${String(title).replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 40) || 'event'}.ics`
      await host.files.write(path, new TextEncoder().encode(lines.map(fold).join('\r\n')))
      return { ok: true, say: `Saved as ${path} in Stella's folder. Open it to add it to your calendar.` }
    },
  },
}
