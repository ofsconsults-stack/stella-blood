import type { Skill } from '../../../contracts/skill.ts'

const MEDIA = { type: 'string' as const, description: 'What to do. "play" also pauses.', enum: ['play', 'next', 'previous'] }
const DONE: Record<string, string> = { up: 'It is louder now.', down: 'It is quieter now.', mute: 'The sound is switched off, or on again if it was off.' }
/** Null if it is no number from 0 to 100. */
const percent = (value: unknown) => { const number = Number.parseFloat(String(value)); return number >= 0 && number <= 100 ? Math.round(number) : null }

export const skill: Skill = {
  name: 'sound',
  tools: {
    volume: { description: 'Changes how loud this device is.', parameters: { to: { type: 'string', description: 'A number from 0 to 100, or "up", "down" or "mute"' } } },
    brightness: { description: 'Changes how bright the screen of this device is.', parameters: { to: { type: 'number', description: 'From 0 to 100' } } },
    media: { description: 'Pauses, continues or skips the music or video that is playing.', parameters: { action: MEDIA } },
  },
  operations: {
    async volume(host, { to }) {
      const word = String(to).trim().toLowerCase()
      const level = DONE[word] ? word : percent(to)
      if (level === null) return { ok: false, say: 'The volume must be a number from 0 to 100, "up", "down" or "mute".' }
      await host.control('volume', String(level))
      return { ok: true, say: DONE[word] ?? `The volume is at about ${level} percent.` }
    },
    async brightness(host, { to }) {
      const level = percent(to)
      if (level === null) return { ok: false, say: 'The brightness must be a number from 0 to 100.' }
      const done = await host.control('brightness', String(level))
      return { ok: true, say: done ? `The brightness is at ${level} percent.` : 'The settings of the screen are open. Move the brightness there.' }
    },
    async media(host, { action }) {
      await host.control('media', String(action))
      return { ok: true, say: action === 'play' ? 'Paused, or playing again.' : `Went to the ${String(action)} one.` }
    },
  },
}
