import type { Skill } from '../../../contracts/skill.ts'

const PLACES: Record<string, string> = {
  spotify: 'https://open.spotify.com/search/', youtube: 'https://www.youtube.com/results?search_query=', 'youtube music': 'https://music.youtube.com/search?q=',
  'apple music': 'https://music.apple.com/search?term=', soundcloud: 'https://soundcloud.com/search?q=',
}

export const skill: Skill = {
  name: 'play',
  tools: { open: { description: 'Opens a song, artist, video or podcast in a music or video service.', parameters: {
    what: { type: 'string', description: 'What to look for' }, on: { type: 'string', description: 'The service', enum: Object.keys(PLACES), optional: true },
  } } },
  operations: {
    async open(host, { what, on }) {
      const place = String(on ?? 'youtube')
      await host.open(PLACES[place]! + encodeURIComponent(String(what)))
      return { ok: true, say: `"${what}" is open on ${place}. Press Play there.` }
    },
  },
}
