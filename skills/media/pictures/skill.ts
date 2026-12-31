import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Found { error?: { info: string }; query?: { pages: { title: string; index: number; imageinfo?: { descriptionurl: string; extmetadata?: { LicenseShortName?: { value: string } } }[] }[] } }

export const skill: Skill = {
  name: 'pictures',
  tools: { find: { description: 'Finds free pictures, and gives links to them.', parameters: { subject: { type: 'string', description: 'What it must show, in English' }, animated: { type: 'boolean', description: 'Only animated GIFs', optional: true } } } },
  operations: {
    async find(host, { subject, animated }) {
      const { error, query } = await getJson<Found>(host, 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6&gsrlimit=5&prop=imageinfo&iiprop=url%7Cextmetadata&iiextmetadatafilter=LicenseShortName'
        + `&gsrsearch=${encodeURIComponent(`${subject} ${animated ? 'filemime:image/gif' : 'filetype:bitmap'}`)}`)
      if (error) return { ok: false, say: `Wikimedia Commons answered: ${error.info}` }
      const pages = (query?.pages ?? []).sort((a, b) => a.index - b.index)
      return { ok: true, say: pages.map((p) => `- [${p.title.replace(/^File:|\.\w+$/g, '')}](${p.imageinfo?.[0]?.descriptionurl}), ${p.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value ?? 'see the page for its license'}`).join('\n') || `There are no pictures of "${subject}".` }
    },
  },
}
