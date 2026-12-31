import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

/** Keys that are recognised by their shape. */
const SECRETS: [string, RegExp][] = [
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/], ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_\w{60,}/], ['private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/], ['Slack token', /\bxox[abprs]-[\w-]{10,}/],
  ['Google key', /\bAIza[\w-]{35}\b/], ['Stripe key', /\b[sr]k_live_\w{20,}/], ['AI service key', /\bsk-[\w-]{32,}/], ['password in code', /(?:password|passwd|secret|api_?key)["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i],
]
export const findSecrets = (text: string) => text.split('\n').flatMap((line, i) => SECRETS.filter(([, shape]) => shape.test(line)).map(([kind]) => ({ kind, line: i + 1 })))

interface Repo { full_name: string; description: string | null; stargazers_count: number; language: string | null; license: { spdx_id: string } | null; pushed_at: string; open_issues_count: number; archived: boolean }
interface Commit { sha: string; commit: { message: string; author: { name: string; date: string } }; files?: { filename: string; additions: number; deletions: number; patch?: string }[] }
const project = { type: 'string' as const, description: 'As owner/name' }
const path = (value: unknown) => {
  const name = /^(?:https?:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(String(value))?.[1]
  if (!name) throw new Error('Name the project as owner/name.')
  return `https://api.github.com/repos/${name}`
}
const missing = { 404: 'There is no such public project.' }

export const skill: Skill = {
  name: 'github',
  tools: {
    project: { description: 'Gets facts about a project and its latest release.', parameters: { project } },
    commits: { description: 'Lists the latest commits.', parameters: { project } },
    check_commit: { description: 'Lists the changes of a commit, and looks for leaked keys and passwords in them.', parameters: { project, commit: { type: 'string', description: 'Its hash. The latest if left out.', optional: true } } },
  },
  operations: {
    async project(host, args) {
      const url = path(args.project)
      const repo = await getJson<Repo>(host, url, missing)
      const release = await getJson<{ tag_name: string; published_at: string }>(host, `${url}/releases/latest`, { 404: 'none' }).catch(() => undefined)
      return { ok: true, say: `${repo.full_name}: ${repo.description ?? 'no description'}\n${repo.stargazers_count.toLocaleString('en-US')} stars, ${repo.language ?? 'no main language'}, license ${repo.license?.spdx_id ?? 'none'}, ${repo.open_issues_count} open issues and pull requests, last change ${repo.pushed_at.slice(0, 10)}${repo.archived ? ', archived' : ''}.\nLatest release: ${release ? `${release.tag_name}, ${release.published_at.slice(0, 10)}` : 'none'}` }
    },
    async commits(host, args) {
      const commits = await getJson<Commit[]>(host, `${path(args.project)}/commits?per_page=8`, missing)
      return { ok: true, say: commits.map((c) => `- ${c.sha.slice(0, 7)} ${c.commit.author.date.slice(0, 10)} ${c.commit.author.name}: ${c.commit.message.split('\n')[0]}`).join('\n') }
    },
    async check_commit(host, args) {
      const { sha, commit, files = [] } = await getJson<Commit>(host, `${path(args.project)}/commits/${encodeURIComponent(String(args.commit ?? 'HEAD'))}`, { ...missing, 422: 'There is no such commit.' })
      const added = (patch = '') => patch.split('\n').filter((line) => line.startsWith('+')).join('\n')
      const leaks = files.flatMap((file) => findSecrets(added(file.patch)).map(({ kind }) => `- ${file.filename}: looks like a ${kind}`))
      const list = files.slice(0, 15).map((file) => `- ${file.filename} +${file.additions} -${file.deletions}`)
      return { ok: true, say: `${sha.slice(0, 7)}: ${commit.message.split('\n')[0]}\n${files.length} files:\n${list.join('\n')}\n${leaks.length ? `Possible leaks:\n${leaks.join('\n')}\nWhoever owns them should replace these keys. Removing the line is not enough.` : 'No known kinds of keys were added.'}` }
    },
  },
}
