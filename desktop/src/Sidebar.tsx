import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Agents } from '../../shared/agent/agents.ts'
import type { Host, SavedChat } from './host.ts'

const DAY = 86_400_000

function group(updated: number): string {
  const midnight = new Date().setHours(0, 0, 0, 0)
  if (updated >= midnight) return 'Today'
  if (updated >= midnight - DAY) return 'Yesterday'
  if (updated >= midnight - 7 * DAY) return 'Last 7 days'
  return 'Older'
}

export type Page = 'chat' | 'memory' | 'agents' | 'skills' | 'hub'

interface Props {
  host: Host
  current: number | null
  /** Changes whenever the saved chats may have changed. */
  version: number
  busy: boolean
  page: Page
  agents: Agents
  onOpen(id: number): void
  onNew(): void
  onPage(page: Page): void
  onDeleted(id: number): void
  onProblem(error: unknown): void
}

export function Sidebar({ host, current, version, busy, page, agents, onOpen, onNew, onPage, onDeleted, onProblem }: Props) {
  const active = useSyncExternalStore(agents.subscribe, agents.list).filter((agent) => agent.status === 'waiting' || agent.status === 'working').length
  const [search, setSearch] = useState('')
  const [chats, setChats] = useState<SavedChat[]>([])
  const [own, setOwn] = useState(0)
  const [editing, setEditing] = useState<{ id: number; what: 'name' | 'delete' } | null>(null)
  const report = useRef(onProblem)
  report.current = onProblem

  useEffect(() => {
    // An older, slower answer must not replace a newer one.
    let stale = false
    host.chats(search).then((found) => { if (!stale) setChats(found) }, (error) => { if (!stale) report.current(error) })
    return () => { stale = true }
  }, [host, search, version, own])

  async function change(work: Promise<void>) {
    setEditing(null)
    try {
      await work
      setOwn((n) => n + 1)
      return true
    } catch (error) {
      onProblem(error)
      return false
    }
  }

  let last = ''
  return (
    <nav className="sidebar" aria-label="Chats">
      <button type="button" className="row strong" disabled={busy} onClick={onNew}>New chat</button>
      <button type="button" className="row strong" aria-current={page === 'memory' || undefined} onClick={() => onPage('memory')}>Memory</button>
      <button type="button" className="row strong" aria-current={page === 'agents' || undefined} onClick={() => onPage('agents')}>Agents{active > 0 && ` (${active} active)`}</button>
      <button type="button" className="row strong" aria-current={page === 'skills' || undefined} onClick={() => onPage('skills')}>Skills</button>
      <button type="button" className="row strong" aria-current={page === 'hub' || undefined} onClick={() => onPage('hub')}>Hub</button>
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats" aria-label="Search chats" />
      <div className="chats">
        {chats.map((chat) => {
          const heading = group(chat.updated)
          const first = heading !== last
          last = heading
          const edit = editing?.id === chat.id ? editing.what : null
          return (
            <div key={chat.id}>
              {first && <h2>{heading}</h2>}
              {edit === 'name' ? (
                <form className="rename" onSubmit={(event) => {
                  event.preventDefault()
                  void change(host.renameChat(chat.id, String(new FormData(event.currentTarget).get('title'))))
                }}>
                  <input name="title" defaultValue={chat.title} aria-label="Name of this chat" autoFocus required maxLength={120}
                    onKeyDown={(event) => { if (event.key === 'Escape') setEditing(null) }} onBlur={() => setEditing(null)} />
                </form>
              ) : edit === 'delete' ? (
                <div className="confirm" role="group" aria-label={`Delete ${chat.title}`}>
                  <button type="button" className="danger" autoFocus onClick={async () => { if (await change(host.deleteChat(chat.id))) onDeleted(chat.id) }}>Delete for good</button>
                  <button type="button" className="quiet" onClick={() => setEditing(null)}>Keep</button>
                </div>
              ) : (
                <div className="chat-row">
                  <button type="button" className="row" title={chat.title} disabled={busy} aria-current={(page === 'chat' && chat.id === current) || undefined} onClick={() => onOpen(chat.id)}>{chat.title}</button>
                  <button type="button" className="small" disabled={busy} aria-label={`Rename ${chat.title}`} onClick={() => setEditing({ id: chat.id, what: 'name' })}>Rename</button>
                  <button type="button" className="small" disabled={busy} aria-label={`Delete ${chat.title}`} onClick={() => setEditing({ id: chat.id, what: 'delete' })}>Delete</button>
                </div>
              )}
            </div>
          )
        })}
        {chats.length === 0 && <p className="nothing">{search.trim() ? 'No chat has these words.' : 'Your chats will appear here.'}</p>}
      </div>
    </nav>
  )
}
