import { useEffect, useState, type FormEvent } from 'react'
import type { Host, Memory } from './host.ts'

const text = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function MemoryPage({ host }: { host: Host }) {
  const [memories, setMemories] = useState<Memory[] | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<Memory | null>(null)
  const [message, setMessage] = useState('')

  async function run(work: () => Promise<unknown>) {
    setMessage('')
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
    <div className="memory">
      <h2>What Stella remembers</h2>
      <p>Stella uses this in every chat. It is stored only on this computer, without encryption, so keep passwords out of it.</p>
      <form onSubmit={add}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={300} aria-label="Something to remember" placeholder="I am allergic to peanuts" />
        <button type="submit" className="main-action" disabled={!draft.trim()}>Remember</button>
      </form>
      {message && <p role="alert" className="problem">{message}</p>}
      {memories?.length === 0 && <p>Nothing yet. Add something here, or say "Remember that…" in a chat.</p>}
      <ul>
        {memories?.map((memory) => (
          <li key={memory.id}>
            {editing?.id === memory.id ? (
              <form onSubmit={(event) => { event.preventDefault(); setEditing(null); void run(() => host.editMemory(editing.id, editing.text)) }}>
                <input value={editing.text} onChange={(event) => setEditing({ ...editing, text: event.target.value })} maxLength={300} aria-label="Change this memory" autoFocus />
                <button type="submit" className="main-action" disabled={!editing.text.trim()}>Save</button>
                <button type="button" className="quiet" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <span>{memory.text}</span>
                <button type="button" className="quiet" aria-label={`Change: ${memory.text}`} onClick={() => setEditing(memory)}>Change</button>
                <button type="button" className="quiet" aria-label={`Forget: ${memory.text}`} onClick={() => void run(() => host.forget(memory.id))}>Forget</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
