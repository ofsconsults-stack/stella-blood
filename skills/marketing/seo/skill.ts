import type { Skill } from '../../../contracts/skill.ts'
import { decode, pageText } from '../../lib/text.ts'

/** What to fix, the most important first. */
export function audit(html: string, address: string): { good: string[]; fix: string[] } {
  const [good, fix]: [string[], string[]] = [[], []]
  const check = (ok: boolean, yes: string, no: string) => { (ok ? good : fix).push(ok ? yes : no) }
  const meta = (name: string) => {
    const tag = html.match(/<meta\b[^>]*>/gi)?.find((t) => new RegExp(`(?:name|property)=["']?${name}["'\\s>]`, 'i').test(t))
    return decode(/content=(?:"([^"]*)"|'([^']*)')/i.exec(tag ?? '')?.slice(1).find((v) => v !== undefined) ?? '').trim()
  }
  const { title, text } = pageText(html)
  const count = (tag: string) => html.match(new RegExp(`<${tag}\\b`, 'gi'))?.length ?? 0
  const description = meta('description')
  const images = html.match(/<img\b[^>]*>/gi) ?? []
  const unnamed = images.filter((image) => !/\balt=/i.test(image)).length
  const words = text.split(/\s+/).filter(Boolean).length
  check(!/noindex/i.test(meta('robots')), 'Search engines may list the page.', 'The page tells search engines not to list it (noindex).')
  check(address.startsWith('https:'), 'It uses https.', 'It doesn\'t use https.')
  check(title.length >= 15 && title.length <= 65, `The title has a good length: "${title}".`, title ? `The title has ${title.length} characters. Aim for 15 to 65: "${title}".` : 'It has no title.')
  check(description.length >= 50 && description.length <= 170, 'It has a good description.', description ? `The description has ${description.length} characters. Aim for 50 to 170.` : 'It has no meta description.')
  check(count('h1') === 1, 'It has one main heading.', `It has ${count('h1')} main headings (h1). One is clearest.`)
  check(words >= 250, `It has ${words} words.`, `It has only ${words} words of text without scripts.`)
  check(unnamed === 0, 'All images have an alt text.', `${unnamed} of ${images.length} images have no alt text.`)
  check(/<meta\b[^>]*name=["']?viewport/i.test(html), 'It is prepared for phones.', 'It has no viewport tag, so phones show it badly.')
  check(/<link\b[^>]*rel=["']?canonical/i.test(html), 'It names its main address (canonical).', 'It doesn\'t name its main address (canonical).')
  check(meta('og:title') !== '' && meta('og:image') !== '', 'Shared links get a preview.', 'Shared links get no full preview (og:title, og:image).')
  check(/application\/ld\+json/i.test(html), 'It has structured data.', 'It has no structured data (schema.org).')
  check(/<html\b[^>]*\blang=/i.test(html), 'It names its language.', 'It doesn\'t name its language (html lang).')
  return { good, fix }
}

export const skill: Skill = {
  name: 'seo',
  tools: { audit: { description: 'Checks a web page for search engine problems.', parameters: { address: { type: 'string', description: 'The whole address' } }, asks: ({ address }) => `Open ${address} to check it?` } },
  operations: {
    async audit(host, { address }) {
      const page = await host.web.read(/^https?:/i.test(String(address)) ? String(address) : `https://${address}`)
      const { good, fix } = audit(page.text, page.url)
      return { ok: true, say: `${page.url}: ${good.length} of ${good.length + fix.length} checks passed.\nTo fix:\n${fix.map((line) => `- ${line}`).join('\n') || '- Nothing'}\nGood:\n${good.map((line) => `- ${line}`).join('\n')}` }
    },
  },
}
