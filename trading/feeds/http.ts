export async function getJson(url: string, init?: RequestInit): Promise<any> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`${new URL(url).host} answered with error ${response.status}.`)
  return response.json()
}
