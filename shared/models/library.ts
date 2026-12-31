/** Finds models for this device on Hugging Face. */
import type { AppHost } from '../host.ts'
import architectures from './architectures.json' with { type: 'json' }
import recommended from './recommended.json' with { type: 'json' }

const SITE = 'https://huggingface.co'

export interface Recommended { name: string; repo: string; file: string; size: number; about: string }
export const suggestions: Recommended[] = recommended

export interface FoundModel { repo: string; downloads: number; /** False if the engine can't run this kind of model. */ runs: boolean; tools: boolean }
export interface ModelFile { name: string; url: string; size: number; sha256: string; /** Such as Q4_K_M. */ quality: string }

/** How well a model of this size fits in the memory of a device. */
export type Fit = 'good' | 'tight' | 'no'
export function fit(size: number, memory: number): Fit {
  // The model itself, what it keeps in mind of the chat, and the engine.
  const need = size * 1.1 + 350e6
  return need < memory * 0.55 ? 'good' : need < memory * 0.8 ? 'tight' : 'no'
}

/** The largest model that leaves plenty of room for other apps. */
export function best(memory: number): Recommended {
  return suggestions.findLast(({ size }) => size * 1.1 + 350e6 < memory * 0.4) ?? suggestions[0]!
}

export function sizeOf(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  return bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.ceil(bytes / 1e3)} kB`
}

async function ask(host: AppHost, path: string): Promise<unknown> {
  const response = await host.fetch(`${SITE}/api/models${path}`)
  if (response.status === 429) throw new Error('Hugging Face is busy. Try again in a minute.')
  if (!response.ok) throw new Error(`Hugging Face answered with error ${response.status}.`)
  return response.json()
}

/** Models that see pictures are "image-text-to-text", and they chat like any other. */
const NO_CHAT = /speech|audio|embed|similarity|feature|ranking|-to-(image|video|3d)$/

export async function searchModels(host: AppHost, words: string): Promise<FoundModel[]> {
  const fields = ['downloads', 'gguf', 'gated', 'pipeline_tag'].map((field) => `&expand%5B%5D=${field}`).join('')
  const found = await ask(host, `?filter=gguf&sort=downloads&limit=40&search=${encodeURIComponent(words)}${fields}`) as {
    id: string; downloads: number; gated?: unknown; pipeline_tag?: string; gguf?: { architecture?: string; chat_template?: string }
  }[]
  return found
    // Files behind a form can't be loaded without an account. The others don't chat.
    .filter(({ gated, pipeline_tag: kind = '' }) => !gated && !NO_CHAT.test(kind))
    .map(({ id, downloads, gguf }) => ({ repo: id, downloads, runs: architectures.includes(gguf?.architecture ?? ''), tools: gguf?.chat_template?.includes('tool_call') ?? false }))
}

/** The files of a model that Stella can open, from small to large. */
export async function modelFiles(host: AppHost, repo: string): Promise<ModelFile[]> {
  const files = await ask(host, `/${repo.split('/').map(encodeURIComponent).join('/')}/tree/main`) as { path: string; size: number; lfs?: { oid: string } }[]
  return files
    // Pictures, helpers and models in several parts are something else.
    .filter(({ path, lfs }) => path.endsWith('.gguf') && lfs && !/mmproj|imatrix|-\d{5}-of-|(^|[-_/])mtp[-_]/i.test(path))
    .map(({ path, size, lfs }) => ({
      name: path.split('/').at(-1)!, url: `${SITE}/${repo}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`, size, sha256: lfs!.oid,
      quality: /(?:UD-)?(?:I?Q\d\w*|BF16|F16|F32)(?=\.gguf$)/i.exec(path)?.[0] ?? '',
    }))
    .sort((a, b) => a.size - b.size)
}
