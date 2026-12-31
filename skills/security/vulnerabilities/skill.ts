import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Found { totalResults: number; vulnerabilities: { cve: { id: string; published: string; descriptions: { lang: string; value: string }[]; metrics: Record<string, { cvssData: { baseScore: number; baseSeverity?: string } }[]> } }[] }

export const skill: Skill = {
  name: 'vulnerabilities',
  tools: { search: { description: 'Finds known security holes in software.', parameters: { query: { type: 'string', description: 'A number such as CVE-2021-44228, or the name of a product' } } } },
  operations: {
    async search(host, args) {
      const query = String(args.query).trim()
      const address = 'https://services.nvd.nist.gov/rest/json/cves/2.0'
      const ask = (search: string) => getJson<Found>(host, `${address}?${search}`)
      let found: Found
      if (/^cve-\d{4}-\d{4,}$/i.test(query)) found = await ask(`cveId=${query.toUpperCase()}`)
      else {
        const search = `keywordSearch=${encodeURIComponent(query)}`
        found = await ask(`${search}&resultsPerPage=1`)
        // The oldest come first, so the newest are on the last page.
        if (found.totalResults > 1) found = await ask(`${search}&resultsPerPage=3&startIndex=${Math.max(0, found.totalResults - 3)}`)
      }
      if (found.vulnerabilities.length === 0) return { ok: true, say: `The database has nothing about "${query}". That does not prove that it is safe.` }
      const lines = found.vulnerabilities.map(({ cve }) => {
        const score = Object.values(cve.metrics)[0]?.[0]?.cvssData
        const text = cve.descriptions.find((d) => d.lang === 'en')?.value ?? ''
        return `- ${cve.id}, ${cve.published.slice(0, 10)}${score ? `, severity ${score.baseScore} of 10` : ''}: ${text.length > 350 ? `${text.slice(0, 350)}…` : text}`
      })
      return { ok: true, say: `${found.totalResults} found. ${found.totalResults > 1 ? 'The newest:' : ''}\n${lines.reverse().join('\n')}` }
    },
  },
}
