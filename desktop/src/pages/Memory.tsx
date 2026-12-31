import { useEffect, useState, type FormEvent } from 'react'
import { bringOver } from '../../../shared/old.ts'
import type { Host, Memory } from '../host.ts'
import { Page } from '../parts/controls.tsx'
import { IconButton } from '../parts/Icon.tsx'

const text = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function MemoryPage({ host }: { host: Host }) {
  const [memories, setMemories] = useState<Memory[] | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<Memory | null>(null)
  const [forgotten, setForgotten] = useState<Memory | null>(null)
  const [message, setMessage] = useState('')
  const [brought, setBrought] = useState('')

  async function run(work: () => Promise<unknown>) {
    setMessage('')
    setBrought('')
    try {
      await work()
      setMemories(await host.memories())
    } catch (error) {
      setMessage(text(error))
    }
  }

  useEffect(() => { void run(async () => {}) }, [])

  function add(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      if (await host.addMemory(draft) === null) setMessage('Stella already remembers this.')
      setDraft('')
    })
  }

  return (
    <Page title="Memory" about="Stella uses this in every chat. It is stored only on this computer, without encryption, so keep passwords out of it.">
      <form className="fields" onSubmit={add}>
        <label htmlFor="new-memory">Something to remember</label>
        <div className="inline">
          <input id="new-memory" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={300} placeholder="I am allergic to peanuts" />
          <button type="submit" className="main-action" disabled={!draft.trim()}>Remember</button>
        </div>
      </form>
      {message && <p role="alert" className="problem">{message}</p>}
      {forgotten && <p role="status" className="callout">Forgotten: {forgotten.text}<button type="button" className="quiet" onClick={() => { setForgotten(null); void run(() => host.addMemory(forgotten.text)) }}>Undo</button></p>}
      {memories?.length === 0 && <p className="hint">Nothing yet. Add something here, or say "Remember that…" in a chat.</p>}
      <ul className="stack">
        {memories?.map((memory) => (
          <li key={memory.id} className="card row-card">
            {editing?.id === memory.id ? (
              <form className="inline grow" onSubmit={(event) => { event.preventDefault(); setEditing(null); void run(() => host.editMemory(editing.id, editing.text)) }}>
                <input value={editing.text} onChange={(event) => setEditing({ ...editing, text: event.target.value })} maxLength={300} aria-label="Change this memory" autoFocus />
                <button type="submit" className="main-action" disabled={!editing.text.trim()}>Save</button>
                <button type="button" className="quiet" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <span className="grow">{memory.text}</span>
                <IconButton icon="edit" label={`Change: ${memory.text}`} onClick={() => setEditing(memory)} />
                <IconButton icon="delete" label={`Forget: ${memory.text}`} onClick={() => void run(async () => { await host.forget(memory.id); setForgotten(memory) })} />
              </>
            )}
          </li>
        ))}
      </ul>
      <details className="fields">
        <summary>Bring memories over from the old Stella</summary>
        <p className="hint">Choose long_term.json for the memories, or chat_history.json for the chats. On Windows they are in %LOCALAPPDATA%\StellaAI\memory, on other computers in StellaAI/memory in your home folder. The old files stay as they are.</p>
        <label className="field">File of the old Stella <input type="file" accept=".json,application/json" onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void run(async () => { const said = await bringOver(host, await file.text()); setBrought(said) })
        }} /></label>
        {brought && <p role="status" className="callout">{brought}</p>}
      </details>
    </Page>
  )
}
