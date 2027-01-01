// Downloads the chat templates of all recommended models, for the test in rust/chat-format.
// Usage: node tools/templates.ts FOLDER
import { mkdirSync, writeFileSync } from 'node:fs'
import recommended from '../shared/models/recommended.json' with { type: 'json' }

const folder = process.argv[2]
if (!folder) throw new Error('Name a folder.')
mkdirSync(folder, { recursive: true })
await Promise.all(recommended.map(async ({ name, repo }) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`https://huggingface.co/api/models/${repo}?expand[]=gguf`, { signal: AbortSignal.timeout(20_000) })
      if (!response.ok) throw new Error(`${repo}: ${response.status}`)
      const template = (await response.json() as { gguf?: { chat_template?: string } }).gguf?.chat_template
      if (!template) throw new Error(`${repo} has no chat template.`)
      writeFileSync(`${folder}/${name}.jinja`, template)
      console.log(name, template.length)
      return
    } catch (error) {
      if (attempt === 4) throw error
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
    }
  }
}))
