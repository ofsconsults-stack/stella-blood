/** Asks every cloud provider for its models with a wrong key, and looks for every recommended model. Uses no real key: `npm run live:providers`. */
import { readFileSync } from 'node:fs'

const read = (path: string) => JSON.parse(readFileSync(new URL(`../shared/models/${path}`, import.meta.url), 'utf8')) as unknown
const ask = async (url: string, headers: Record<string, string> = {}, tries = 3): Promise<Response> => {
  try {
    return await fetch(url, { headers: { 'User-Agent': 'Stella/0.1', ...headers }, redirect: 'manual', signal: AbortSignal.timeout(20_000) })
  } catch (error) {
    if (tries === 1) throw error
    return ask(url, headers, tries - 1)
  }
}
let failed = 0
const say = (ok: boolean, line: string) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`) }

const providers = (read('providers.json') as { id: string; name: string; base: string; format?: string; models?: string }[]).filter(({ base }) => base)
await Promise.all(providers.map(async ({ name, base, format, models }) => {
  try {
    const response = await ask(models ?? `${base}/models`, format === 'anthropic' ? { 'x-api-key': 'wrong', 'anthropic-version': '2023-06-01' } : { Authorization: 'Bearer wrong' })
    const body = await response.text()
    // Some show their list to everyone. The others must refuse the key, and not say that there is no such page.
    say(response.ok ? /"(id|name)"/.test(body) : [400, 401, 403].includes(response.status), `${name}: ${response.status} ${body.slice(0, 90).replace(/\s+/g, ' ')}`)
  } catch (error) { say(false, `${name}: ${String((error as Error).cause ?? error)}`) }
}))

const recommended = read('recommended.json') as { name: string; repo: string; file: string; size: number }[]
await Promise.all(recommended.map(async ({ name, repo, file, size }) => {
  try {
    const files = await (await ask(`https://huggingface.co/api/models/${repo}/tree/main`)).json() as { path: string; size: number }[]
    const found = files.find(({ path }) => path === file)
    say(found !== undefined && Math.abs(found.size / size - 1) < 0.1, `${name}: ${found ? `${(found.size / 1e9).toFixed(2)} GB` : 'not there'}`)
  } catch (error) { say(false, `${name}: ${String(error)}`) }
}))
process.exitCode = failed ? 1 : 0
