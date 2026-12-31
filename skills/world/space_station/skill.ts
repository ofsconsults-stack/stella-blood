import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Position { latitude: number; longitude: number; altitude: number; velocity: number; visibility: string }

export const skill: Skill = {
  name: 'space_station',
  tools: { where: { description: 'Gets the current position of the International Space Station.', parameters: {} } },
  operations: {
    async where(host) {
      const at = await getJson<Position>(host, 'https://api.wheretheiss.at/v1/satellites/25544')
      const side = (value: number, plus: string, minus: string) => `${Math.abs(value).toFixed(1)}° ${value >= 0 ? plus : minus}`
      return { ok: true, say: `The International Space Station is above ${side(at.latitude, 'north', 'south')}, ${side(at.longitude, 'east', 'west')}, ${Math.round(at.altitude)} km up, moving at ${Math.round(at.velocity).toLocaleString('en-US')} km/h${at.visibility === 'daylight' ? ' in sunlight' : ' in the Earth\'s shadow'}.` }
    },
  },
}
