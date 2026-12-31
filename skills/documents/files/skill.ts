import type { Skill, SkillHost } from '../../../contracts/skill.ts'
import { makeDocument, makeSheet, readOffice } from '../../lib/office.ts'
import { makePdf } from '../../lib/pdf.ts'

const PART = 1200
const TEXT = /\.(txt|md|csv|tsv|json|html?|xml|ya?ml|log|ini|toml|svg|js|ts|py|rs|css|sql|sh)$/i

async function free(host: SkillHost, path: string) {
  if ((await host.files.list()).some((file) => file.path.toLowerCase() === path.toLowerCase())) throw new Error(`"${path}" exists already. Choose another name.`)
}

export const skill: Skill = {
  name: 'files',
  tools: {
    list: { description: 'Lists the files in Stella\'s folder.', parameters: { words: { type: 'string', description: 'Part of the name', optional: true } } },
    read: { description: 'Reads the text of a file.', parameters: {
      path: { type: 'string', description: 'The name of the file, from list' },
      part: { type: 'number', description: 'Which part of a long file. 1 is the start.', optional: true },
    } },
    write: { description: 'Saves a new file. The ending decides the format: .txt, .md, .csv, .docx or .pdf for a document, or .xlsx for a table.', parameters: {
      path: { type: 'string', description: 'Such as "report.docx"' },
      text: { type: 'string', description: 'The content. "# " starts a heading and "- " a list item. For a table, one row per line with commas between cells.' },
    } },
    delete: { description: 'Deletes a file.', parameters: { path: { type: 'string', description: 'The name of the file' } }, asks: ({ path }) => `Delete the file "${path}"? This can't be undone.` },
  },
  operations: {
    async list(host, { words }) {
      const wanted = String(words ?? '').toLowerCase()
      const files = (await host.files.list()).filter((file) => file.path.toLowerCase().includes(wanted))
      const lines = files.slice(0, 30).map((file) => `- ${file.path}, ${Math.ceil(file.size / 1024)} KB, ${new Date(file.changed).toISOString().slice(0, 10)}`)
      return { ok: true, say: files.length ? `${files.length} files:\n${lines.join('\n')}` : 'There are no such files in Documents/Stella.' }
    },
    async read(host, { path, part }) {
      const name = String(path)
      const pdf = /\.pdf$/i.test(name) ? await host.files.pdf(name) : undefined
      const bytes = pdf === undefined ? await host.files.read(name) : new Uint8Array()
      const text = pdf ?? readOffice(name, bytes) ?? (TEXT.test(name) ? new TextDecoder().decode(bytes) : undefined)
      if (text === undefined) return { ok: false, say: `I can't read this kind of file: ${name}.` }
      const parts = Math.max(1, Math.ceil(text.length / PART))
      const number = Math.min(parts, Math.max(1, Math.round(Number(part ?? 1))))
      return { ok: true, say: `${name}, part ${number} of ${parts}:\n${text.slice((number - 1) * PART, number * PART)}` }
    },
    async write(host, args) {
      const [path, text] = [String(args.path), String(args.text)]
      await free(host, path)
      const bytes = /\.docx$/i.test(path) ? makeDocument(text) : /\.pdf$/i.test(path) ? makePdf(text) : /\.xlsx$/i.test(path) ? makeSheet(text) : TEXT.test(path) ? new TextEncoder().encode(text) : undefined
      if (!bytes) return { ok: false, say: 'I can write .txt, .md, .csv, .html, .json, .docx, .pdf and .xlsx files.' }
      await host.files.write(path, bytes)
      return { ok: true, say: `Saved as Documents/Stella/${path}.` }
    },
    async delete(host, { path }) {
      await host.files.delete(String(path))
      return { ok: true, say: 'Deleted.' }
    },
  },
}
