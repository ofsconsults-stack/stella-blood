import type { AppHost } from './host.ts'

/** The same as in tauri.conf.json, Cargo.toml and app.json. A test compares them. */
export const VERSION = '0.1.0'
const PROJECT = 'ofsconsults-stack/stella-blood'
/** Parts that are no libraries. */
export const PARTS = [['llama.cpp, the engine for models', 'MIT'], ['tinyasr, which understands speech', 'Apache-2.0'], ['Silero VAD, which notices speech', 'MIT'], ['tiny-tts, the voice on computers', 'Apache-2.0'], ['Lucide, the icons', 'ISC'], ['Exo 2, the font', 'OFL-1.1']] as const

const newer = (a: string, b: string) => {
  const [left, right] = [a, b].map((version) => version.replace(/^v/, '').split('.').map(Number)) as [number[], number[]]
  const at = left.findIndex((number, i) => number !== right[i])
  return at >= 0 && left[at]! > (right[at] ?? 0)
}

export interface Update { text: string; page?: string }

/** Asks only when the user wants to know. Nothing about the user or this device is sent. */
export async function findUpdate(host: Pick<AppHost, 'fetch'>): Promise<Update> {
  const response = await host.fetch(`https://api.github.com/repos/${PROJECT}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
  if (response.status === 404) return { text: 'No version has been released yet.' }
  if (!response.ok) throw new Error(`The release page answered with error ${response.status}. Try again later.`)
  const { tag_name } = await response.json() as { tag_name: string }
  if (!/^v?\d+(\.\d+)*$/.test(tag_name) || !newer(tag_name, VERSION)) return { text: 'You have the newest version.' }
  return { text: `Version ${tag_name.replace(/^v/, '')} is out.`, page: `https://github.com/${PROJECT}/releases/latest` }
}
