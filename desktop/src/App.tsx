import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react'
import { Assistant } from '../../shared/assistant.ts'
import { providerName } from '../../shared/models/models.ts'
import { skills } from '../../skills/index.desktop.ts'
import type { Host, Learned } from './host.ts'
import { saveLook, savedLook } from './look.ts'
import { AgentsPage } from './pages/Agents.tsx'
import { Turns, type Turn } from './pages/Chat.tsx'
import { HubPage } from './pages/Hub.tsx'
import { MemoryPage } from './pages/Memory.tsx'
import { ModelsPage } from './pages/Models.tsx'
import { SettingsPage } from './pages/Settings.tsx'
import { SkillsPage } from './pages/Skills.tsx'
import { Welcome } from './pages/Welcome.tsx'
import { ApprovalBar } from './parts/ApprovalBar.tsx'
import { Icon, IconButton } from './parts/Icon.tsx'
import { ModelPicker } from './parts/ModelPicker.tsx'
import { Sidebar, type Page } from './parts/Sidebar.tsx'
import { Star, type Mood } from './parts/Star.tsx'

const text = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function App({ host }: { host: Host }) {
  const [assistant] = useState(() => new Assistant(host, skills))
  const { models } = assistant
  const { ready, opening, cloud, problem } = useSyncExternalStore(models.subscribe, models.state)
  const model = models.current()
  const [look, setLook] = useState(savedLook)
  const [chatId, setChatId] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const [page, setPage] = useState<Page>('chat')
  const [menu, setMenu] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState('')
  const [thinkLonger, setThinkLonger] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLElement>(null)
  const follow = useRef(true)
  const started = useRef(false)
  const usable = model !== null && opening === ''
  const onProblem = (error: unknown) => setNotice(text(error))

  useEffect(() => {
    // Strict mode runs effects twice in development.
    if (started.current) return
    started.current = true
    assistant.load().catch(onProblem)
  })

  // Agents that repeat. They only run while Stella is open and has a model.
  useEffect(() => {
    if (!usable) return
    const tick = () => { assistant.agents.tick().catch(onProblem) }
    const timer = setInterval(tick, 30_000)
    return () => clearInterval(timer)
  }, [assistant, usable])

  useEffect(() => {
    if (usable && !busy && page === 'chat') input.current?.focus()
  }, [usable, busy, chatId, page])

  // A new page starts at its top, the chat at its end.
  useLayoutEffect(() => {
    follow.current = true
    if (page !== 'chat') scroller.current?.scrollTo({ top: 0 })
  }, [page])

  function go(to: Page) {
    setPage(to)
    setMenu(false)
  }

  function newChat() {
    setChatId(null)
    setTurns([])
    go('chat')
  }

  async function openChat(id: number) {
    setMenu(false)
    setNotice('')
    try {
      const saved = await host.turns(id)
      follow.current = true
      setTurns(saved.map(({ done, ...turn }) => ({ ...turn, forgot: 0, learned: [], done: done ?? undefined, lost: !done })))
      setChatId(id)
      setPage('chat')
    } catch (error) {
      onProblem(error)
    }
  }

  async function undo(turnId: number, { memory, replaced }: Learned) {
    try {
      await (replaced === null ? host.forget(memory.id) : host.editMemory(memory.id, replaced))
      setTurns((all) => all.map((turn) => (turn.id === turnId ? { ...turn, learned: turn.learned.filter((l) => l.memory.id !== memory.id) } : turn)))
    } catch (error) {
      onProblem(error)
    }
  }

  async function send(event?: FormEvent) {
    event?.preventDefault()
    const question = draft.trim()
    if (!question || !usable || busy) return
    // Below zero, so that it can't be the id of a saved turn.
    const id = -Date.now()
    const change = (update: (turn: Turn) => Partial<Turn>) =>
      setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, ...update(turn) } : turn)))
    setDraft('')
    setBusy(true)
    follow.current = true
    setTurns((all) => [...all, { id, question, thought: '', answer: '', forgot: 0, steps: [], learned: [] }])
    try {
      const outcome = await assistant.ask({
        chatId, question, thinkLonger, recent: turns.at(-1)?.steps.map((step) => step.skill) ?? [],
        onBegin: (begun) => { setChatId(begun.chat); change(() => ({ learned: begun.learned })) },
        // What it wrote before using a tool was not the answer yet.
        onRound: () => change((turn) => ({ answer: '', thought: turn.thought && `${turn.thought.trimEnd()}\n\n` })),
        onEvent: ({ kind, text }) => change((turn) => ({ [kind]: turn[kind] + text })),
        onSteps: (steps) => change(() => ({ steps })),
      })
      change(() => ({ answer: outcome.answer, forgot: outcome.forgot, done: outcome.done }))
    } catch (error) {
      change(() => ({ error: text(error) }))
    } finally {
      setBusy(false)
      setVersion((n) => n + 1)
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    // While an accented or Asian character is being composed, Enter only confirms it.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) void send(event as unknown as FormEvent)
  }

  const last = turns.at(-1)
  const mood: Mood = !ready || opening ? 'loading' : !busy ? 'idle' : last?.answer ? 'writing' : 'thinking'
  const shown = notice || problem

  return (
    <div className="app" data-menu={menu} onKeyDown={(event) => { if (event.key === 'Escape') { if (menu) setMenu(false); else if (busy) void assistant.stop() } }}>
      <Sidebar
        host={host} current={chatId} version={version} busy={busy} mood={mood} page={page} agents={assistant.agents}
        onOpen={(id) => void openChat(id)} onNew={newChat} onPage={go}
        onDeleted={(id) => { if (id === chatId) newChat() }} onProblem={onProblem}
      />
      <div className="backdrop" onClick={() => setMenu(false)} />
      <header>
        <IconButton icon="menu" label="Menu" className="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} />
        {(ready || opening) && <ModelPicker models={models} disabled={busy} onManage={() => go('models')} onProblem={onProblem} />}
        <IconButton icon="newChat" label="New chat" className="menu" disabled={busy} onClick={newChat} />
      </header>

      <main ref={scroller} tabIndex={-1} onScroll={({ currentTarget: el }) => { follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {shown && (
          <div role="alert" className="callout problem notice">
            <Icon name="alert" /><span className="grow">{shown}</span>
            <IconButton icon="close" label="Close this message" onClick={() => { setNotice(''); models.dismiss() }} />
          </div>
        )}
        {page === 'models' ? <ModelsPage {...{ assistant, host, onProblem }} />
          : page === 'skills' ? <SkillsPage {...{ assistant, host, onProblem }} />
          : page === 'hub' ? <HubPage hub={assistant.hub} onProblem={onProblem} />
          : page === 'agents' ? <AgentsPage {...{ assistant, onProblem }} ready={usable} />
          : page === 'memory' ? <MemoryPage host={host} />
          : page === 'settings' ? <SettingsPage {...{ assistant, host, look, onProblem }} onLook={(changed) => { setLook(changed); saveLook(changed) }} />
          : turns.length === 0 ? <Welcome {...{ models, host, mood, onProblem }} onModels={() => go('models')} onSuggest={(words) => { setDraft(words); input.current?.focus() }} />
          : <Turns {...{ turns, busy, scroller, follow }} onLink={(url) => void host.openLink(url)} onUndo={(turn, learned) => void undo(turn, learned)} />}
      </main>
      <p className="hidden" role="status">{busy ? 'Stella is replying' : last?.done ? 'Stella has replied' : ''}</p>

      {/* On every page, because an agent may ask while the user is elsewhere. */}
      <div className="bottom">
        <ApprovalBar assistant={assistant} onProblem={onProblem} />
        {page === 'chat' && ready && !model && turns.length > 0 && <button type="button" className="main-action choose" onClick={() => go('models')}>Choose a model to go on</button>}
        {page === 'chat' && model && (
          <form className="composer" onSubmit={send}>
            <textarea ref={input} rows={1} value={draft} aria-label="Message to Stella" placeholder="Message Stella" onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} />
            <div className="composer-foot">
              {model.canThinkLonger && (
                <label className="think" title="Better answers for hard questions, but slower"><input type="checkbox" className="hidden" checked={thinkLonger} onChange={(event) => setThinkLonger(event.target.checked)} /><Icon name="think" size={18} />Think longer</label>
              )}
              <p className="where-it-goes">{cloud ? <><Icon name="cloud" size={16} />This chat is sent to {providerName(cloud.provider)}</> : <><Icon name="private" size={16} />Stays on this device</>}</p>
              {busy
                ? <IconButton icon="stop" label="Stop" className="main-action" onClick={() => void assistant.stop()} />
                : <button type="submit" className="icon-button main-action" aria-label="Send" title="Send" disabled={!draft.trim() || !usable}><Icon name="send" /></button>}
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
