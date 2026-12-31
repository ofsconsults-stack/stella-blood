/** Words with a point that doesn't end a sentence. */
const SHORT = /(?:^|\s)(?:mr|mrs|ms|dr|prof|st|vs|no|e\.g|i\.e|approx|\d+)$/i
/** Longer sentences are spoken in parts, so that nobody has to wait for them. */
const LONGEST = 240

/** Markdown as it would be read out. */
export function readable(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s*\||\|\s*$/gm, '').replace(/\s*\|\s*/g, ', ')
    .replace(/[*`~#]|(?<!\w)_|_(?!\w)/g, '')
    .replace(/[\p{Extended_Pictographic}\u{fe0f}\u{200d}]/gu, '')
    .replace(/\s+/g, ' ').trim()
}

/** What can be spoken of an answer that is still being written. `from` is where the last call ended. */
export function sentences(answer: string, from: number, whole: boolean): { say: string[]; to: number } {
  const say: string[] = []
  const add = (text: string) => { const words = readable(text); if (/[\p{L}\p{N}]/u.test(words)) say.push(words) }
  for (;;) {
    const rest = answer.slice(from)
    const code = /^\s*(```|~~~)/.exec(rest)
    if (code) {
      const end = rest.indexOf(`\n${code[1]}`, code[0].length)
      if (end < 0 && !whole) break
      say.push('The code is on the screen.')
      from += end < 0 ? rest.length : end + 4
      continue
    }
    // Two marks could still become the start of code.
    if (!whole && /^\s*[`~]{0,2}$/.test(rest)) break
    let end = -1
    for (const match of rest.matchAll(/[.!?…]+["'”’)\]*_]*(?=\s)|[。！？]|\n/g)) {
      if (match[0] !== '\n' && SHORT.test(rest.slice(0, match.index))) continue
      end = match.index + match[0].length
      break
    }
    if (end < 0 || end > LONGEST) {
      if (rest.length > LONGEST) {
        const start = rest.slice(0, LONGEST)
        end = Math.max(start.lastIndexOf(', '), start.lastIndexOf('; '), start.lastIndexOf(': ')) + 1 || start.lastIndexOf(' ') + 1 || LONGEST
      } else if (end < 0) {
        if (whole) { add(rest); from = answer.length }
        break
      }
    }
    add(rest.slice(0, end))
    from += end
  }
  return { say, to: from }
}
