import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'
import { pageText } from '../../lib/text.ts'

interface Found { hitCount: number; resultList: { result: { title: string; authorString?: string; journalTitle?: string; pubYear?: string; citedByCount?: number; doi?: string; abstractText?: string; isOpenAccess?: string }[] } }

export const skill: Skill = {
  name: 'papers',
  tools: { search: { description: 'Finds papers in medicine and the life sciences.', parameters: {
    subject: { type: 'string', description: 'A few words, in English' },
    reviews: { type: 'boolean', description: 'Only papers that sum up many studies', optional: true },
  } } },
  operations: {
    async search(host, { subject, reviews }) {
      const query = `${subject}${reviews ? ' AND (PUB_TYPE:"systematic review" OR PUB_TYPE:"meta-analysis")' : ''}`
      const { hitCount, resultList } = await getJson<Found>(host, `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=4&query=${encodeURIComponent(query)}`)
      if (resultList.result.length === 0) return { ok: true, say: `No papers about "${subject}" were found.` }
      const list = resultList.result.map((p) => {
        const summary = pageText(p.abstractText ?? '').text.replaceAll('\n', ' ')
        return `- ${pageText(p.title).text} ${p.authorString?.split(',')[0] ?? ''} and others, ${p.journalTitle ?? 'preprint'}, ${p.pubYear}. Cited ${p.citedByCount ?? 0} times.${p.doi ? ` doi.org/${p.doi}` : ''}${summary ? `\n  ${summary.slice(0, 220)}…` : ''}`
      })
      return { ok: true, say: `${hitCount.toLocaleString('en-US')} papers. The best matches:\n${list.join('\n')}` }
    },
  },
}
