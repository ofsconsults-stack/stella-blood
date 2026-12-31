import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

/** Weather codes of the World Meteorological Organization, as Open-Meteo uses them. */
const SKY: [last: number, words: string][] = [
  [0, 'clear'], [2, 'partly cloudy'], [3, 'overcast'], [48, 'foggy'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'rain showers'], [86, 'snow showers'], [99, 'thunderstorms'],
]
const sky = (code: number) => SKY.find(([last]) => code <= last)?.[1] ?? 'unknown'

interface Places { results?: { name: string; country?: string; latitude: number; longitude: number }[] }
interface Forecast {
  current: { temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number }
  daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[] }
}

export const skill: Skill = {
  name: 'weather',
  tools: {
    forecast: { description: 'Gets the weather now and for the coming days.', parameters: {
      city: { type: 'string', description: 'The city, without the country' },
      days: { type: 'number', description: 'How many days, from 1 to 7. 1 is only today.', optional: true },
    } },
  },
  operations: {
    async forecast(host, args) {
      const city = String(args.city)
      const days = Math.min(7, Math.max(1, Math.round(Number(args.days ?? 2))))
      // The search only knows city names, so "Lagos, Nigeria" would find nothing.
      const places = await getJson<Places>(host, `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city.split(',')[0]!.trim())}`)
      const place = places.results?.[0]
      if (!place) return { ok: false, say: `I found no place called "${city}".` }
      const { current: now, daily } = await getJson<Forecast>(host, `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&timezone=auto&forecast_days=${days}`
        + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max')
      const lines = daily.time.map((date, i) => {
        const rain = daily.precipitation_probability_max[i]
        const name = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(`${date}T12:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
        return `${name}: ${sky(daily.weather_code[i]!)}, ${Math.round(daily.temperature_2m_min[i]!)} to ${Math.round(daily.temperature_2m_max[i]!)}°C${rain == null ? '' : `, ${rain}% chance of rain`}.`
      })
      return { ok: true, say: `${place.name}${place.country ? `, ${place.country}` : ''} now: ${sky(now.weather_code)}, ${now.temperature_2m}°C, feels like ${now.apparent_temperature}°C, humidity ${now.relative_humidity_2m}%, wind ${now.wind_speed_10m} km/h.\n${lines.join('\n')}` }
    },
  },
}
