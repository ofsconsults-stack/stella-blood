import type { SkillHost } from '../../contracts/skill.ts'

/** `explain` has the words for answers that aren't really failures, such as 404 for a word that doesn't exist. */
export async function getJson<T>(host: SkillHost, url: string, explain: Record<number, string> = {}): Promise<T> {
  const response = await host.fetch(url, { headers: { Accept: 'application/json' } })
  if (response.ok) return await response.json() as T
  if (explain[response.status]) throw new Error(explain[response.status])
  const { hostname } = new URL(url)
  if (response.status === 429) throw new Error(`${hostname} is busy. Try again in a minute.`)
  throw new Error(`${hostname} answered with error ${response.status}.`)
}
