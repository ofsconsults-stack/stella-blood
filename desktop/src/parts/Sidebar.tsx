import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Agents } from '../../../shared/agent/agents.ts'
import type { IconName } from '../../../shared/design/icons.ts'
import type { Host, SavedChat } from '../host.ts'
import { Confirm } from './controls.tsx'
import { Icon, IconButton } from './Icon.tsx'
import { Star, type Mood } from './Star.tsx'

const DAY = 86_400_000

function group(updated: number): string {
  const midnight = new Date().setHours(0, 0, 0, 0)
  if (updated >= midnight) return 'Today'
  if (updated >= midnight - DAY) return 'Yesterday'
  if (updated >= midnight - 7 * DAY) return 'Last 7 days'
  return 'Older'
}

export type Page = 'chat' | 'models' | 'skills' | 'hub' | 'agents' | 'memory' | 'settings'
const PAGES: { page: Page; name: string; icon: IconName }[] = [
  { page: 'models', name: 'Models', icon: 'models' }, { page: 'skills', name: 'Skills', icon: 'skills' }, { page: 'hub', name: 'Hub', icon: 'hub' },
  { page: 'agents', name: 'Agents', icon: 'agents' }, { page: 'memory', name: 'Memory', icon: 'memory' },
]

interface Props {
  host: Host
  current: number | null
  /** Changes whenever the saved chats may have changed. */
  version: number
  busy: boolean
  mood: Mood
  page: Page
  agents: Agents
  onOpen(id: number): void
  onNew(): void
  onPage(page: Page): void
  onDeleted(id: number): void
  onProblem(error: unknown): void
}

export function Sidebar({ host, current, version, busy, mood, page, agents, onOpen, onNew, onPage, onDeleted, onProblem }: Props) {
  const active = useSyncExternalStore(agents.subscribe, agents.list).filter((agent) => agent.status === 'waiting' || agent.status === 'working').length
  const [search, setSearch] = useState('')
  const [chats, setChats] = useState<SavedChat[]>([])
  const [own, setOwn] = useState(0)
  const [renaming, setRenaming] = useState<number | null>(null)
  const report = useRef(onProblem)
  report.current = onProblem

  useEffect(() => {
    // An older, slower answer must not replace a newer one.
    let stale = false
    host.chats(search).then((found) => { if (!stale) setChats(found) }, (error) => { if (!stale) report.current(error) })
    return () => { stale = true }
  }, [host, search, version, own])

  async function change(work: Promise<void>) {
    setRenaming(null)
    try {
      await work
      setOwn((n) => n + 1)
      return true
    } catch (error) {
      onProblem(error)
      return false
    }
  }

  const link = ({ page: to, name, icon }: (typeof PAGES)[number]) => (
    <button type="button" key={to} className="nav" aria-current={page === to ? 'page' : undefined} onClick={() => onPage(to)}>
      <Icon name={icon} />{name}{to === 'agents' && active > 0 && <span className="count" title={`${active} active`}><span className="hidden">, </span>{active}<span className="hidden"> active</span></span>}
    </button>
  )
  let last = ''
  return (
    <nav className="sidebar" aria-label="Chats">
      <div className="brand"><Star mood={mood} size={28} /><h1>Stella</h1></div>
      <button type="button" className="nav new" disabled={busy} onClick={onNew}><Icon name="newChat" />New chat</button>
      {PAGES.map(link)}
      <div className="search"><Icon name="search" size={16} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats" aria-label="Search chats" /></div>
      <div className="chats">
        {chats.map((chat) => {
          const heading = group(chat.updated)
          const first = heading !== last
          last = heading
          return (
            <div key={chat.id}>
              {first && <h2>{heading}</h2>}
              {renaming === chat.id ? (
                <form className="rename" onSubmit={(event) => {
                  event.preventDefault()
                  void change(host.renameChat(chat.id, String(new FormData(event.currentTarget).get('title'))))
                }}>
                  <input name="title" defaultValue={chat.title} aria-label="Name of this chat" autoFocus required maxLength={120}
                    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setRenaming(null) } }} onBlur={() => setRenaming(null)} />
                </form>
              ) : (
                <div className="chat-row">
                  <button type="button" className="chat" title={chat.title} disabled={busy} aria-current={(page === 'chat' && chat.id === current) || undefined} onClick={() => onOpen(chat.id)}>{chat.title}</button>
                  <IconButton icon="edit" label={`Rename ${chat.title}`} disabled={busy} onClick={() => setRenaming(chat.id)} />
                  <Confirm quiet name={chat.title} disabled={busy} onYes={async () => { if (await change(host.deleteChat(chat.id))) onDeleted(chat.id) }} />
                </div>
              )}
            </div>
          )
        })}
        {chats.length === 0 && <p className="hint">{search.trim() ? 'No chat has these words.' : 'Your chats will appear here.'}</p>}
      </div>
      {link({ page: 'settings', name: 'Settings', icon: 'settings' })}
    </nav>
  )
}
