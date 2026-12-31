import { useState, useSyncExternalStore } from 'react'
import type { AgentStatus } from '../../shared/agent/agents.ts'
import type { Assistant } from '../../shared/assistant.ts'
import { Steps } from './Steps.tsx'

const STATUS: Record<AgentStatus, string> = { waiting: 'Waiting for its turn', working: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }

const REPEAT: [number, string][] = [[0, 'Once'], [60, 'Every hour'], [360, 'Every 6 hours'], [1440, 'Every day'], [10080, 'Every week']]

export function AgentsPage({ assistant: { agents, hub }, ready, onProblem }: { assistant: Assistant; ready: boolean; onProblem(error: unknown): void }) {
  const list = useSyncExternalStore(agents.subscribe, agents.list)
  useSyncExternalStore(hub.subscribe, hub.state)
  const roles = hub.roles()
  const [goal, setGoal] = useState('')
  const [role, setRole] = useState(roles[0]!.name)
  const [every, setEvery] = useState(0)
  const run = (work: Promise<void>) => { work.catch(onProblem) }

  return (
    <div className="page">
      <h2>Agents</h2>
      <p>An agent works on a goal by itself while you do something else. It waits whenever you chat, and stops when you close Stella.</p>
      <form className="wrap" onSubmit={(event) => { event.preventDefault(); run(agents.start({ goal, role, every }).then(() => setGoal(''))) }}>
        <input value={goal} onChange={(event) => setGoal(event.target.value)} aria-label="Goal for a new agent" placeholder="Compare the weather in Lagos, Accra and Nairobi" />
        <label>Role <select value={role} onChange={(event) => setRole(event.target.value)}>{roles.map(({ name }) => <option key={name}>{name}</option>)}</select></label>
        <label>Repeat <select value={every} onChange={(event) => setEvery(Number(event.target.value))}>{REPEAT.map(([minutes, name]) => <option key={minutes} value={minutes}>{name}</option>)}</select></label>
        <button type="submit" className="main-action" disabled={!goal.trim() || !ready}>Start agent</button>
      </form>
      <p>{roles.find(({ name }) => name === role)?.description}.</p>
      {!ready && <p>Open a model first.</p>}
      <ul>
        {list.map((agent) => {
          const active = agent.status === 'working' || agent.status === 'waiting'
          return (
            <li key={agent.id} className="agent" aria-label={agent.goal}>
              <div>
                <h3>{agent.goal}</h3>
                <p className="status" data-status={agent.status} role="status">{STATUS[agent.status]}</p>
                {(agent.role || agent.every) && <p className="status">{[agent.role, agent.every && `${REPEAT.find(([minutes]) => minutes === agent.every)?.[1]}, next ${new Date(agent.due!).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`].filter(Boolean).join(' · ')}</p>}
                <Steps steps={agent.steps} />
                {agent.result && <p className="result">{agent.result}</p>}
              </div>
              {active
                ? <button type="button" className="quiet" onClick={() => run(agents.stop(agent.id))}>Stop</button>
                : <>
                    {agent.every && <button type="button" className="quiet" onClick={() => run(agents.stop(agent.id))}>Stop repeating</button>}
                    <button type="button" className="quiet" disabled={!ready} onClick={() => run(agents.restart(agent.id))}>Run again</button>
                    <button type="button" className="quiet" onClick={() => run(agents.remove(agent.id))}>Delete</button>
                  </>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
