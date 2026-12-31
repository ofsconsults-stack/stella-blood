import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'
import { officeFacts } from '../../lib/office.ts'

interface Report { data: { attributes: { last_analysis_stats: Record<string, number>; meaningful_name?: string; type_description?: string } } }
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const path = { type: 'string' as const, description: 'The name of a file in Stella\'s folder' }
const KINDS: [string, string][] = [['25504446', 'PDF'], ['504b0304', 'zip, or an Office file or Android app'], ['89504e47', 'PNG picture'], ['ffd8ff', 'JPEG picture'], ['47494638', 'GIF picture'], ['4d5a', 'Windows program'], ['7f454c46', 'Linux program'], ['cffaedfe', 'Mac program'], ['d0cf11e0', 'old Office file']]

/** Text that PDF and picture files carry about themselves. */
export function facts(bytes: Uint8Array): string[] {
  const start = hex(bytes.subarray(0, 8))
  const kind = KINDS.find(([magic]) => start.startsWith(magic))?.[1]
  // Latin-1 keeps every byte as one character.
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, 3_000_000))
  const found = [`Kind by its content: ${kind ?? 'text or unknown'}`]
  if (kind === 'PDF') {
    for (const key of ['Title', 'Author', 'Creator', 'Producer', 'CreationDate', 'ModDate']) {
      const value = new RegExp(`/${key}\\s*\\(((?:[^()\\\\]|\\\\.)*)\\)`).exec(text)?.[1]
      if (value) found.push(`${key}: ${value.startsWith('þÿ') ? value.slice(2).replaceAll('\0', '') : value}`)
    }
    if (/\/JavaScript|\/JS\b/.test(text)) found.push('It has scripts, which is unusual')
    if (/\/Launch\b/.test(text)) found.push('It can start other programs, which is suspicious')
  }
  if (kind?.includes('picture')) {
    found.push(/Exif\0\0/.test(text) ? 'It has camera data (EXIF), which can hold the place and the device' : 'It has no camera data')
    const maker = /(Apple|samsung|Canon|NIKON|SONY|Google|HUAWEI|Xiaomi|Adobe Photoshop[^\0]{0,20}|GIMP[^\0]{0,10})/.exec(text.slice(0, 100_000))?.[1]
    if (maker) found.push(`Made with: ${maker}`)
  }
  return found
}

export const skill: Skill = {
  name: 'file_check',
  tools: {
    facts: { description: 'Reads what a file says about its kind, author, programs and dates.', parameters: { path } },
    scan: { description: 'Asks VirusTotal whether a file is known as malware.', parameters: { path } },
  },
  operations: {
    async facts(host, args) {
      const bytes = await host.files.read(String(args.path))
      return { ok: true, say: [`${args.path}, ${bytes.length.toLocaleString('en-US')} bytes`, ...facts(bytes), ...officeFacts(bytes)].join('\n') }
    },
    async scan(host, args) {
      const key = await host.secrets.get('file_check.key')
      if (!key) return { ok: false, say: 'This needs a free VirusTotal key. The user can enter it on the Skills page.' }
      const bytes = await host.files.read(String(args.path))
      const print = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)))
      const response = await host.fetch(`https://www.virustotal.com/api/v3/files/${print}`, { headers: { 'x-apikey': key } })
      if (response.status === 404) return { ok: true, say: 'VirusTotal has never seen this file. That does not prove that it is safe.' }
      if (!response.ok) return { ok: false, say: response.status === 401 ? 'VirusTotal refused the key.' : `VirusTotal answered with error ${response.status}.` }
      const { last_analysis_stats: stats, type_description: type } = ((await response.json()) as Report).data.attributes
      return { ok: true, say: `${stats.malicious ?? 0} of ${Object.values(stats).reduce((a, b) => a + b, 0)} scanners call it malicious, ${stats.suspicious ?? 0} suspicious.${type ? ` Kind: ${type}.` : ''}${stats.malicious ? ' Don\'t open it.' : ' That does not prove that it is safe.'}` }
    },
  },
}
