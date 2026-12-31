const NAMES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©' }

export const decode = (text: string) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) => (
  hex || number ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? number, hex ? 16 : 10) || 32)) : NAMES[String(name).toLowerCase()] ?? all))

/** The readable text of a page, without menus, scripts and forms. */
export function pageText(html: string): { title: string; text: string } {
  const title = decode(/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? '').trim()
  const main = /<(main|article)\b[^>]*>([\s\S]*)<\/\1>/i.exec(html)?.[2] ?? html
  const text = main
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|template|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/?(p|div|br|h[1-6]|ul|ol|tr|table|section|blockquote|pre)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
  return { title, text: decode(text).replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim() }
}

/** The items of an RSS feed. */
export function feedItems(xml: string): { title: string; link: string; date: string; source: string }[] {
  const field = (item: string, tag: string) => decode((new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(item)?.[1] ?? '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')).trim()
  return [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(([item]) => ({ title: field(item, 'title'), link: field(item, 'link'), date: field(item, 'pubDate'), source: field(item, 'source') }))
}
