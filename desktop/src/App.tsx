import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import Markdown, { type Components } from 'react-markdown'
import type { Done, Host, Learned, Model } from './host.ts'
import { MemoryPage } from './MemoryPage.tsx'
import { Sidebar } from './Sidebar.tsx'
import { Star, type Mood } from './Star.tsx'

interface Turn {
  id: number
  question: string
  thought: string
  answer: string
  forgot: number
  done?: Done
  error?: string
  learned: Learned[]
  /** From an earlier session that ended before the reply did. */
  lost?: boolean
}

const text = (error: unknown) => (error instanceof Error ? error.message : String(error))

function footnote({ done, answer, forgot, lost }: Turn): string {
  if (lost) return 'This question was never answered.'
  if (!done) return ''
  const notes = []
  if (done.stopped) notes.push('Stopped')
  if (done.cutShort) notes.push('Cut short because it got too long')
  if (!done.stopped && !answer.trim()) notes.push('The model gave no answer')
  if (forgot > 0) notes.push('The start of this chat no longer fits in the model\'s memory')
  // The clock starts at the first visible text, so the speed of a short reply would be a guess.
  if (done.tokens >= 20 && done.seconds > 0) notes.push(`${((done.tokens - 1) / done.seconds).toFixed(1)} tokens per second`)
  return notes.join(' · ')
}

export function App({ host }: { host: Host }) {
  const [model, setModel] = useState<Model | null>(null)
  const [opening, setOpening] = useState(true)
  const [problem, setProblem] = useState('')
  const [chatId, setChatId] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const [page, setPage] = useState<'chat' | 'memory'>('chat')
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

  async function open(how: () => Promise<Model | null>) {
    setOpening(true)
    setProblem('')
    try {
      const opened = await how()
      if (opened) setModel(opened)
    } catch (error) {
      // The old model was closed to make room for the new one.
      setModel(null)
      setProblem(text(error))
    } finally {
      setOpening(false)
    }
  }

  useEffect(() => {
    // Strict mode runs effects twice in development.
    if (started.current) return
    started.current = true
    void open(host.start)
  })

  useEffect(() => {
    if (model && !opening && !busy) input.current?.focus()
  }, [model, opening, busy, chatId, page])

  // Stay at the newest text, unless the user scrolled up to read.
  useLayoutEffect(() => {
    if (follow.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [turns])

  function newChat() {
    setChatId(null)
    setTurns([])
    setPage('chat')
    setMenu(false)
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
      setNotice(text(error))
    }
  }

  async function undo(turnId: number, { memory, replaced }: Learned) {
    try {
      await (replaced === null ? host.forget(memory.id) : host.editMemory(memory.id, replaced))
      setTurns((all) => all.map((turn) => (turn.id === turnId ? { ...turn, learned: turn.learned.filter((l) => l.memory.id !== memory.id) } : turn)))
    } catch (error) {
      setNotice(text(error))
    }
  }

  async function send(event?: FormEvent) {
    event?.preventDefault()
    const question = draft.trim()
    if (!question || !model || busy || opening) return
    // Below zero, so that it can't be the id of a saved turn.
    const id = -Date.now()
    const change = (update: (turn: Turn) => Partial<Turn>) =>
      setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, ...update(turn) } : turn)))
    setDraft('')
    setBusy(true)
    follow.current = true
    setTurns((all) => [...all, { id, question, thought: '', answer: '', forgot: 0, learned: [] }])
    try {
      const done = await host.send(chatId, question, thinkLonger && model.canThinkLonger, (reply) => {
        if (reply.kind === 'thought') change((turn) => ({ thought: turn.thought + reply.text }))
        else if (reply.kind === 'answer') change((turn) => ({ answer: turn.answer + reply.text }))
        else if (reply.kind === 'forgot') change(() => ({ forgot: reply.messages }))
        else if (reply.kind === 'learned') change((turn) => ({ learned: [...turn.learned, reply.learned] }))
        else setChatId(reply.id)
      })
      change(() => ({ done }))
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
  const mood: Mood = opening ? 'loading' : !busy ? 'idle' : last?.answer ? 'writing' : 'thinking'
  const components: Components = {
    a: ({ href, children }) => (
      <a href={href} title={href} onClick={(event) => { event.preventDefault(); if (href?.startsWith('https://')) void host.openLink(href) }}>{children}</a>
    ),
    // Loading a picture would tell its server that this chat exists.
    img: ({ alt }) => <em>[Picture: {alt || 'no description'}]</em>,
  }

  return (
    <div className="app" data-menu={menu} onKeyDown={(event) => { if (event.key === 'Escape') { if (menu) setMenu(false); else if (busy) void host.stop() } }}>
      <Sidebar
        host={host} current={chatId} version={version} busy={busy} page={page}
        onOpen={(id) => void openChat(id)} onNew={newChat} onMemory={() => { setPage('memory'); setMenu(false) }}
        onDeleted={(id) => { if (id === chatId) newChat() }} onProblem={(error) => setNotice(text(error))}
      />
      <div className="backdrop" onClick={() => setMenu(false)} />
      <header>
        <button type="button" className="quiet menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>Chats</button>
        <Star mood={mood} size={28} />
        <h1>Stella</h1>
        <div className="header-actions">
          {model && (
            <button type="button" className="quiet model" disabled={busy || opening} title="Open another model" onClick={() => void open(host.chooseModel)}>
              {opening ? 'Opening…' : model.name}
            </button>
          )}
        </div>
      </header>

      <main
        ref={scroller}
        tabIndex={-1}
        onScroll={({ currentTarget: el }) => { follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}
      >
        {notice && <p role="alert" className="problem notice">{notice} <button type="button" className="quiet" onClick={() => setNotice('')}>Close</button></p>}
        {page === 'memory' ? <MemoryPage host={host} /> : turns.length === 0 ? (
          <div className="welcome">
            <Star mood={mood} size={112} />
            {opening && <p role="status">Opening the model. The first time can take a minute.</p>}
            {!opening && !model && (
              <>
                <h2>Open a model to start</h2>
                <p>Stella runs on models in the GGUF format, stored on this computer. Your chats stay here.</p>
                {problem && <p role="alert" className="problem">{problem}</p>}
                <button type="button" className="main-action" onClick={() => void open(host.chooseModel)}>Open a model</button>
              </>
            )}
            {!opening && model && <h2>What can I do for you?</h2>}
          </div>
        ) : (
          <div className="turns">
            {turns.map((turn) => (
              <article key={turn.id}>
                <p className="question">{turn.question}</p>
                <div className="reply" data-testid="reply" aria-busy={busy && turn === last}>
                  {turn.thought.trim() && (
                    <details>
                      <summary>{busy && turn === last && !turn.answer ? 'Thinking' : 'Thoughts'}</summary>
                      <p>{turn.thought.trim()}</p>
                    </details>
                  )}
                  {busy && turn === last && !turn.answer && !turn.thought && <p className="waiting">Reading your message</p>}
                  <div className="answer"><Markdown components={components}>{turn.answer}</Markdown></div>
                  {turn.learned.map((learned) => (
                    <p key={learned.memory.id} className="learned">Saved to memory: "{learned.memory.text}" <button type="button" className="quiet" onClick={() => void undo(turn.id, learned)}>Undo</button></p>
                  ))}
                  {turn.error && <p role="alert" className="problem">{turn.error} Send your message again to retry.</p>}
                  {footnote(turn) && <p className="footnote" data-testid="footnote">{footnote(turn)}</p>}
                </div>
              </article>
            ))}
            {!model && !opening && (
              <div className="reopen">
                {problem && <p role="alert" className="problem">{problem}</p>}
                <button type="button" className="main-action" onClick={() => void open(host.chooseModel)}>Open a model</button>
              </div>
            )}
          </div>
        )}
      </main>
      <p className="hidden" role="status">{busy ? 'Stella is replying' : last?.done ? 'Stella has replied' : ''}</p>

      {model && page === 'chat' && (
        <form onSubmit={send}>
          <div className="composer">
            <textarea
              ref={input}
              rows={1}
              value={draft}
              aria-label="Message to Stella"
              placeholder="Message Stella"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
            />
            {busy
              ? <button type="button" className="main-action" onClick={() => void host.stop()}>Stop</button>
              : <button type="submit" className="main-action" disabled={!draft.trim() || opening}>Send</button>}
          </div>
          {model.canThinkLonger && (
            <label className="think"><input type="checkbox" checked={thinkLonger} onChange={(event) => setThinkLonger(event.target.checked)} /> Think longer before answering</label>
          )}
        </form>
      )}
    </div>
  )
}
