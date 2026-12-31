import { useSyncExternalStore } from 'react'
import type { Assistant } from '../../../shared/assistant.ts'

export function ApprovalBar({ assistant, onProblem }: { assistant: Assistant; onProblem(error: unknown): void }) {
  const list = useSyncExternalStore(assistant.subscribe, assistant.approvals)
  const first = list[0]
  if (!first) return null
  const decide = (yes: boolean, always = false) => { assistant.decide(first.id, yes, always).catch(onProblem) }
  return (
    // A new key for each question, so that screen readers read it out.
    <div className="approval" role="alert" key={first.id}>
      <p><strong>{first.by === 'agent' ? 'An agent asks: ' : 'Stella asks: '}</strong>{first.question}</p>
      <div className="actions">
        <button type="button" className="main-action" onClick={() => decide(true)}>Allow once</button>
        <button type="button" className="secondary" onClick={() => decide(true, true)}>Always allow this tool</button>
        <button type="button" className="secondary" onClick={() => decide(false)}>Don't allow</button>
      </div>
    </div>
  )
}
