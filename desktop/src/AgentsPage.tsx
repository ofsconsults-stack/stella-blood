import { useState, useSyncExternalStore } from 'react'
import type { Agents, AgentStatus } from '../../shared/agent/agents.ts'
import { Steps } from './Steps.tsx'

const STATUS: Record<AgentStatus, string> = { waiting: 'Waiting for its turn', working: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }

export function AgentsPage({ agents, ready, onProblem }: { agents: Agents; ready: boolean; onProblem(error: unknown): void }) {
  const list = useSyncExternalStore(agents.subscribe, agents.list)
  const [goal, setGoal] = useState('')
  const run = (work: Promise<void>) => { work.catch(onProblem) }

  return (
    <div className="page">
      <h2>Agents</h2>
      <p>An agent works on a goal by itself while you do something else. It waits whenever you chat, and stops when you close Stella.</p>
      <form onSubmit={(event) => { event.preventDefault(); run(agents.start(goal).then(() => setGoal(''))) }}>
        <input value={goal} onChange={(event) => setGoal(event.target.value)} aria-label="Goal for a new agent" placeholder="Compare the weather in Lagos, Accra and Nairobi" />
        <button type="submit" className="main-action" disabled={!goal.trim() || !ready}>Start agent</button>
      </form>
      {!ready && <p>Open a model first.</p>}
      <ul>
        {list.map((agent) => {
          const active = agent.status === 'working' || agent.status === 'waiting'
          return (
            <li key={agent.id} className="agent" aria-label={agent.goal}>
              <div>
                <h3>{agent.goal}</h3>
                <p className="status" data-status={agent.status} role="status">{STATUS[agent.status]}</p>
                <Steps steps={agent.steps} />
                {agent.result && <p className="result">{agent.result}</p>}
              </div>
              {active
                ? <button type="button" className="quiet" onClick={() => run(agents.stop(agent.id))}>Stop</button>
                : <>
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
