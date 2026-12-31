/** Widths of the letters from space to "~" in Helvetica, in thousandths of the size. */
const WIDTHS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
/** Signs that this encoding keeps in another place than Unicode. */
const MOVED: Record<string, number> = { '€': 128, '‚': 130, '„': 132, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, Š: 138, š: 154, Ž: 142, ž: 158, Œ: 140, œ: 156, Ÿ: 159 }
const [WIDTH, HEIGHT, MARGIN] = [595, 842, 56]

const code = (letter: string) => MOVED[letter] ?? letter.codePointAt(0)!
const known = (letter: string) => { const at = code(letter); return letter in MOVED || (at >= 32 && at < 127) || (at >= 160 && at < 256) }
/** Bold letters are a little wider. */
const width = (text: string, size: number, bold: boolean) => [...text].reduce((sum, letter) => sum + (WIDTHS[code(letter) - 32] ?? 600), 0) * size / 1000 * (bold ? 1.07 : 1)

function wrap(text: string, size: number, bold: boolean, room: number): string[] {
  const lines = ['']
  for (const word of text.split(' ')) {
    // A long address has no spaces.
    let rest = word
    while (width(rest, size, bold) > room) {
      let end = rest.length
      while (width(rest.slice(0, end), size, bold) > room) end--
      lines.push(rest.slice(0, end))
      rest = rest.slice(end)
    }
    const longer = lines.at(-1) ? `${lines.at(-1)} ${rest}` : rest
    if (width(longer, size, bold) > room) lines.push(rest)
    else lines[lines.length - 1] = longer
  }
  return lines.filter((line, i) => line || i > 0 || lines.length === 1)
}

const written = (text: string) => [...text].map((letter) => { const at = code(letter); return at > 126 ? `\\${at.toString(8).padStart(3, '0')}` : '()\\'.includes(letter) ? `\\${letter}` : letter }).join('')

/** Makes a PDF from text with "# " headings and "- " lists. It has the letters of western European languages. */
export function makePdf(source: string): Uint8Array {
  const text = source.replaceAll('\r', '').replaceAll('\t', '    ').replaceAll('**', '').normalize('NFC')
  const strange = [...text].find((letter) => letter !== '\n' && !known(letter))
  if (strange) throw new Error(`A PDF from me can't have the letter "${strange}". Save it as .docx instead.`)
  const pages: string[][] = [[]]
  let y = HEIGHT - MARGIN
  for (const line of text.split('\n')) {
    const [, marks, heading] = /^(#{1,3}) +(.*)$/.exec(line) ?? []
    const item = /^[-*] +(.*)$/.exec(line)?.[1]
    const size = marks ? [20, 16, 13][marks.length - 1]! : 11
    const indent = item === undefined ? 0 : 14
    if (marks && y < HEIGHT - MARGIN) y -= 8
    for (const [i, part] of wrap(heading ?? item ?? line, size, !!marks, WIDTH - 2 * MARGIN - indent).entries()) {
      y -= size * 1.4
      if (y < MARGIN) { pages.push([]); y = HEIGHT - MARGIN - size * 1.4 }
      const show = (words: string, x: number) => pages.at(-1)!.push(`BT /${marks ? 'B' : 'R'} ${size} Tf ${x} ${y.toFixed(1)} Td (${written(words)}) Tj ET`)
      if (item !== undefined && i === 0) show('•', MARGIN)
      if (part) show(part, MARGIN + indent)
    }
    if (marks) y -= 4
  }

  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
    font('Helvetica'), font('Helvetica-Bold'),
    ...pages.flatMap((lines, i) => {
      const content = lines.join('\n')
      return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`]
    }),
  ]
  let file = '%PDF-1.4\n'
  const places = objects.map((object, i) => { const at = file.length; file += `${i + 1} 0 obj\n${object}\nendobj\n`; return at })
  const table = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return new TextEncoder().encode(file)
}
