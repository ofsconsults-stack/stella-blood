import type { Skill } from '../../../contracts/skill.ts'

const LABEL = { type: 'string' as const, description: 'What it is for', optional: true }

export const skill: Skill = {
  name: 'phone',
  tools: {
    alarm: { description: 'Sets an alarm for the next time the clock shows this time.', parameters: { time: { type: 'string', description: '24 hours, such as "07:30"' }, label: LABEL } },
    timer: { description: 'Starts a timer.', parameters: { minutes: { type: 'number', description: 'How long' }, label: LABEL } },
    call: { description: 'Opens the phone app with a number. The user starts the call.', parameters: { number: { type: 'string', description: 'The phone number' } } },
    light: { description: 'Turns the light of the camera on or off.', parameters: { on: { type: 'boolean', description: 'true for on' } } },
    battery: { description: 'Tells how full the battery is.', parameters: {} },
    settings: { description: 'Opens a page of the phone\'s settings.', parameters: { page: { type: 'string', description: 'Which page', enum: ['wifi', 'bluetooth', 'display', 'sound', 'battery', 'location', 'apps', 'all'] } } },
  },
  operations: {
    async alarm(host, { time, label }) {
      const [, hour, minute] = /^(\d{1,2}):(\d{2})$/.exec(String(time)) ?? []
      if (!hour || Number(hour) > 23 || Number(minute) > 59) return { ok: false, say: 'The time must look like 07:30.' }
      await host.phone.alarm(Number(hour), Number(minute), String(label ?? 'Stella'))
      return { ok: true, say: `The alarm is set for ${hour.padStart(2, '0')}:${minute}.` }
    },
    async timer(host, { minutes, label }) {
      const seconds = Math.round(Number(minutes) * 60)
      if (!(seconds >= 1 && seconds <= 86_400)) return { ok: false, say: 'A timer can run for up to 24 hours.' }
      await host.phone.timer(seconds, String(label ?? 'Stella'))
      return { ok: true, say: `The timer runs for ${Number(minutes)} minutes.` }
    },
    async call(host, { number }) {
      const digits = String(number).replace(/[^\d+*#]/g, '')
      if (digits.length < 3) return { ok: false, say: 'That is not a phone number.' }
      await host.open(`tel:${encodeURIComponent(digits)}`)
      return { ok: true, say: `${digits} is ready in the phone app. Press the green button to call.` }
    },
    async light(host, { on }) {
      await host.phone.torch(on === true)
      return { ok: true, say: on === true ? 'The light is on.' : 'The light is off.' }
    },
    async battery(host) {
      const { battery, charging } = await host.phone.battery()
      return { ok: true, say: `The battery is at ${battery} percent${charging ? ' and charging' : battery < 20 ? '. The phone should be charged soon' : ''}.` }
    },
    async settings(host, { page }) {
      await host.phone.settings(String(page))
      return { ok: true, say: 'The settings are open.' }
    },
  },
}
