/**
 * Lists every library in the apps with its licence, for the Settings page. CI runs it when a library changes:
 * cargo metadata --format-version 1 > metadata.json && node tools/licences.ts metadata.json
 */
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path: string | URL) => JSON.parse(readFileSync(path, 'utf8')) as unknown
const all = new Set<string>()

/** Libraries that are only needed to build or test are left out. */
const npm = (path: string) => {
  const { packages } = read(new URL(path, root)) as { packages: Record<string, { version?: string; license?: string; dev?: boolean; link?: boolean }> }
  for (const [place, { version, license, dev, link }] of Object.entries(packages)) {
    if (place.includes('node_modules/') && !dev && !link) all.add(`${place.split('node_modules/').at(-1)} ${version}|${license ?? 'see its page'}`)
  }
}
npm('package-lock.json')
npm('stella-mobile/package-lock.json')

const metadata = process.argv[2]
if (metadata) {
  // Those without a source are parts of Stella.
  for (const { name, version, license, source } of (read(metadata) as { packages: { name: string; version: string; license: string | null; source: string | null }[] }).packages) {
    if (source) all.add(`${name} ${version}|${license ?? 'see its page'}`)
  }
}
const byLicence: Record<string, string[]> = {}
for (const [name, licence] of [...all].sort().map((line) => line.split('|') as [string, string])) (byLicence[licence.replaceAll('/', ' OR ')] ??= []).push(name)
writeFileSync(new URL('shared/licences.json', root), `${JSON.stringify(Object.fromEntries(Object.entries(byLicence).sort(([a], [b]) => a.localeCompare(b))), null, 1)}\n`)
