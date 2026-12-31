import type { Skill } from '../../../contracts/skill.ts'
import { feedItems } from '../../lib/text.ts'

const SECTIONS = ['world', 'africa', 'business', 'technology', 'health', 'science_and_environment', 'politics']
const FEEDS: Record<string, string> = { africa: 'world/africa' }

export const skill: Skill = {
  name: 'news',
  tools: { get: { description: 'Gets the latest news.', parameters: {
    subject: { type: 'string', description: 'What it must be about. Leave out for the main headlines.', optional: true },
    section: { type: 'string', enum: SECTIONS, description: 'The kind of headlines', optional: true },
  } } },
  operations: {
    async get(host, { subject, section }) {
      const chosen = String(section ?? 'world')
      const page = await host.web.read(subject ? `https://news.google.com/rss/search?hl=en&q=${encodeURIComponent(String(subject))}` : `https://feeds.bbci.co.uk/news/${FEEDS[chosen] ?? chosen}/rss.xml`)
      const items = feedItems(page.text).filter((item) => item.title)
      if (items.length === 0) return { ok: false, say: subject ? `There is no news about "${subject}".` : 'The feed is empty.' }
      if (subject) items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      return { ok: true, say: items.slice(0, 8).map((item) => `- ${item.title}${item.source || subject ? '' : ' - BBC'} (${item.date.slice(5, 22)})`).join('\n') }
    },
  },
}
