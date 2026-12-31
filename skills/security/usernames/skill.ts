import type { Skill } from '../../../contracts/skill.ts'

const SITES: Record<string, (name: string) => string> = {
  GitHub: (n) => `https://api.github.com/users/${n}`, GitLab: (n) => `https://gitlab.com/api/v4/users?username=${n}`, 'Docker Hub': (n) => `https://hub.docker.com/v2/users/${n}/`,
  'Dev.to': (n) => `https://dev.to/api/users/by_username?url=${n}`, 'Hacker News': (n) => `https://hacker-news.firebaseio.com/v0/user/${n}.json`, Mastodon: (n) => `https://mastodon.social/api/v1/accounts/lookup?acct=${n}`,
}

export const skill: Skill = {
  name: 'usernames',
  tools: { check: { description: 'Checks where a username is taken.', parameters: { name: { type: 'string', description: 'The username, without @' } } } },
  operations: {
    async check(host, args) {
      const name = String(args.name).replace(/^@/, '')
      if (!/^[\w.-]{2,40}$/.test(name)) return { ok: false, say: 'That is not a username.' }
      const lines = await Promise.all(Object.entries(SITES).map(async ([site, address]) => {
        try {
          const response = await host.fetch(address(name))
          if (response.status === 404) return `- ${site}: free`
          if (!response.ok) return `- ${site}: no answer (error ${response.status})`
          const data = await response.json()
          return `- ${site}: ${data === null || (Array.isArray(data) && data.length === 0) ? 'free' : 'taken'}`
        } catch {
          return `- ${site}: no answer`
        }
      }))
      return { ok: true, say: `"${name}":\n${lines.join('\n')}` }
    },
  },
}
