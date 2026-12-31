/** Reads the part of Markdown that models write, for screens that can't show HTML. */

export interface Span { text: string; bold?: boolean; italic?: boolean; code?: boolean; /** Only https. */ link?: string }
export type Block =
  | { kind: 'text' | 'heading' | 'quote'; spans: Span[] }
  | { kind: 'item'; spans: Span[]; depth: number; /** Such as "2.", or empty for a dot. */ mark: string }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: Span[][][] }
  | { kind: 'line' }

const INLINE = /(`+)(.+?)\1|!\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\(([^)\s]+)[^)]*\)|(\*\*|__)(?=\S)(.+?)(?<=\S)\6(?!\*)|(?<![\w*])([*_])(?=\S)(.+?)(?<=\S)\8(?![\w*])|<(https:\/\/[^>\s]+)>/s

export function spansOf(text: string, style: Omit<Span, 'text'> = {}): Span[] {
  const spans: Span[] = []
  for (let rest = text; rest;) {
    const match = INLINE.exec(rest)
    const plain = match ? rest.slice(0, match.index) : rest
    if (plain) spans.push({ ...style, text: plain.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1') })
    if (!match) break
    const [all, , code, picture, label, address, , bold, , italic, url] = match
    if (code !== undefined) spans.push({ ...style, text: code, code: true })
    // Loading a picture would tell its server that this chat exists.
    else if (picture !== undefined) spans.push({ ...style, text: `[Picture: ${picture || 'no description'}]`, italic: true })
    else if (label !== undefined) spans.push(...spansOf(label, address!.startsWith('https://') ? { ...style, link: address } : style))
    else if (bold !== undefined) spans.push(...spansOf(bold, { ...style, bold: true }))
    else if (italic !== undefined) spans.push(...spansOf(italic, { ...style, italic: true }))
    else spans.push({ ...style, text: url!, link: url })
    rest = rest.slice(match.index + all.length)
  }
  return spans
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => spansOf(cell.trim()))

export function blocksOf(markdown: string): Block[] {
  const blocks: Block[] = []
  let open: { kind: 'text' | 'quote'; lines: string[] } | null = null
  const close = () => {
    if (open) blocks.push({ kind: open.kind, spans: spansOf(open.lines.join(' ')) })
    open = null
  }
  const lines = markdown.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const fence = /^\s*(```+|~~~+)/.exec(line)?.[1]
    if (fence) {
      close()
      const code = []
      // Without an end, because the reply is still being written, the rest is code.
      while (++i < lines.length && !lines[i]!.trim().startsWith(fence)) code.push(lines[i]!)
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    if (line.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[i + 1] ?? '')) {
      close()
      const rows = [cells(line)]
      for (i++; lines[i + 1]?.includes('|'); i++) rows.push(cells(lines[i + 1]!))
      blocks.push({ kind: 'table', rows })
      continue
    }
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(line)
    const item = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line)
    const quote = /^\s{0,3}>\s?(.*)$/.exec(line)
    if (!line.trim()) close()
    else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { close(); blocks.push({ kind: 'line' }) }
    else if (heading) { close(); blocks.push({ kind: 'heading', spans: spansOf(heading[1]!) }) }
    else if (item) { close(); blocks.push({ kind: 'item', depth: Math.min(3, Math.floor(item[1]!.replaceAll('\t', '    ').length / 2)), mark: /\d/.test(item[2]!) ? item[2]!.replace(')', '.') : '', spans: spansOf(item[3]!) }) }
    else {
      const kind: 'text' | 'quote' = quote ? 'quote' : 'text'
      const now = open as { kind: string; lines: string[] } | null
      if (now?.kind !== kind) { close(); open = { kind, lines: [] } }
      open!.lines.push((quote ? quote[1]! : line).trim())
    }
  }
  close()
  return blocks
}
