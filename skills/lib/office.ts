import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

/** A small file can unpack to many gigabytes, so parts above this size are left out. */
const LARGEST_PART = 30_000_000

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
const NAMES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
const unescape = (text: string) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) => (hex || number ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? number, hex ? 16 : 10))) : NAMES[name] ?? all))
/** The text between tags such as <w:t> or <a:t>. */
const texts = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((match) => unescape(match[1]!)).join('')
const numbered = (files: string[], folder: string) => files.filter((name) => new RegExp(`^${folder}\\d+\\.xml$`).test(name)).sort((a, b) => parseInt(a.match(/\d+/)![0]) - parseInt(b.match(/\d+/)![0]))

/** The text of a docx, xlsx or pptx file. Undefined if it is another kind of file. */
export function readOffice(name: string, bytes: Uint8Array): string | undefined {
  const kind = /\.(docx|xlsx|pptx)$/i.exec(name)?.[1]!.toLowerCase()
  if (!kind) return undefined
  let parts: Record<string, Uint8Array>
  try {
    parts = unzipSync(bytes, { filter: (file) => file.name.endsWith('.xml') && file.originalSize < LARGEST_PART })
  } catch {
    throw new Error(`"${name}" is damaged, or it has a password.`)
  }
  const part = (path: string) => (parts[path] ? strFromU8(parts[path]) : '')
  if (kind === 'docx') {
    const paragraphs = part('word/document.xml').replace(/<w:(tab|br)(?: [^>]*)?\/>/g, '<w:t> </w:t>').split('</w:p>')
    return paragraphs.map((p) => texts(p, 'w:t')).join('\n').trim()
  }
  if (kind === 'pptx') {
    return numbered(Object.keys(parts), 'ppt/slides/slide').map((slide, i) => `Slide ${i + 1}\n${part(slide).split('</a:p>').map((p) => texts(p, 'a:t')).filter(Boolean).join('\n')}`).join('\n\n')
  }
  const shared = part('xl/sharedStrings.xml').split('</si>').map((item) => texts(item, 't'))
  return numbered(Object.keys(parts), 'xl/worksheets/sheet').map((sheet, i) => {
    const rows = part(sheet).split('</row>').map((row) => [...row.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].reduce<string[]>((cells, [, attributes, inside = '']) => {
      const letters = /r="([A-Z]+)/.exec(attributes!)?.[1] ?? ''
      const column = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
      const value = texts(inside, 'v')
      const text = attributes!.includes('t="s"') ? shared[Number(value)] ?? '' : attributes!.includes('t="inlineStr"') ? texts(inside, 't') : value
      // Empty cells are not in the file.
      while (cells.length < Math.min(column, 200)) cells.push('')
      return [...cells, /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text]
    }, []).join(','))
    return `Sheet ${i + 1}\n${rows.filter(Boolean).join('\n')}`
  }).join('\n\n')
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const OFFICE = 'http://schemas.openxmlformats.org'
function pack(main: string, kind: string, files: Record<string, string>): Uint8Array {
  const types = Object.keys(files).filter((file) => !file.endsWith('.rels')).map((file) => `<Override PartName="/${file}" ContentType="application/vnd.openxmlformats-officedocument.${kind}.${file === main ? (kind === 'wordprocessingml' ? 'document.main' : 'sheet.main') : file.includes('styles') ? 'styles' : 'worksheet'}+xml"/>`)
  return zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.join('')}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/officeDocument" Target="${main}"/></Relationships>`,
    ...files,
  }).map(([name, xml]) => [name, strToU8(HEAD + xml)])))
}

/** Makes a Word document from text with "# " headings, "- " lists and **bold** words. */
export function makeDocument(text: string): Uint8Array {
  const run = (words: string, bold = false) => (words ? `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escape(words)}</w:t></w:r>` : '')
  const paragraphs = text.split('\n').map((line) => {
    const [, marks, heading] = /^(#{1,3}) +(.*)$/.exec(line) ?? []
    const item = /^[-*] +(.*)$/.exec(line)?.[1]
    const style = marks ? `<w:pStyle w:val="Heading${marks.length}"/>` : item !== undefined ? '<w:ind w:left="360" w:hanging="240"/>' : ''
    const words = heading ?? (item !== undefined ? `• ${item}` : line)
    return `<w:p>${style && `<w:pPr>${style}</w:pPr>`}${words.split('**').map((part, i) => run(part, i % 2 === 1)).join('')}</w:p>`
  })
  const heading = (level: number, size: number) => `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`
  const space = `xmlns:w="${OFFICE}/wordprocessingml/2006/main"`
  return pack('word/document.xml', 'wordprocessingml', {
    'word/document.xml': `<w:document ${space}><w:body>${paragraphs.join('')}</w:body></w:document>`,
    'word/styles.xml': `<w:styles ${space}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>${heading(1, 36)}${heading(2, 28)}${heading(3, 24)}</w:styles>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  })
}

/** Rows of a CSV text. Cells in quotes can have commas, quotes and line breaks. */
export function readCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  for (const [, quoted, plain, end] of text.replaceAll('\r\n', '\n').matchAll(/(?:"((?:[^"]|"")*)"|([^,\n]*))(,|\n|$)/g)) {
    rows.at(-1)!.push(quoted?.replaceAll('""', '"') ?? plain!.trim())
    if (end === '\n') rows.push([])
    if (end === '') break
  }
  return rows.filter((row) => row.some(Boolean))
}

/** Makes an Excel file from CSV text. Numbers become numbers. Nothing becomes a formula. */
export function makeSheet(text: string): Uint8Array {
  const letters = (column: number): string => (column < 0 ? '' : letters(Math.floor(column / 26) - 1) + String.fromCharCode(65 + (column % 26)))
  const rows = readCsv(text).map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
    const at = `r="${letters(c)}${r + 1}"`
    // Long numbers such as card or phone numbers would lose digits, and those with a zero in front would lose it.
    return /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(cell) ? `<c ${at}><v>${cell}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`
  }).join('')}</row>`)
  const space = `xmlns="${OFFICE}/spreadsheetml/2006/main"`
  return pack('xl/workbook.xml', 'spreadsheetml', {
    'xl/workbook.xml': `<workbook ${space} xmlns:r="${OFFICE}/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${space}><sheetData>${rows.join('')}</sheetData></worksheet>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  })
}

/** What an Office file says about its author and program. Nothing for other files. */
export function officeFacts(bytes: Uint8Array): string[] {
  try {
    const parts = unzipSync(bytes, { filter: (file) => /^docProps\/(core|app)\.xml$/.test(file.name) && file.originalSize < LARGEST_PART })
    const xml = Object.values(parts).map((part) => strFromU8(part)).join('')
    return Object.entries({ 'dc:creator': 'Author', 'cp:lastModifiedBy': 'Last changed by', 'dcterms:created': 'Created', 'dcterms:modified': 'Changed', Application: 'Program', Company: 'Company' })
      .flatMap(([tag, name]) => { const value = texts(xml, tag); return value ? [`${name}: ${value}`] : [] })
  } catch {
    return []
  }
}
