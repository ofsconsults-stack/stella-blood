import { useState, useSyncExternalStore } from 'react'
import type { AgentStatus } from '../../../shared/agent/agents.ts'
import type { Assistant } from '../../../shared/assistant.ts'
import { SHARE } from '../../../shared/host.ts'
import type { Link } from '../../../shared/link/link.ts'
import { Confirm, Page } from '../parts/controls.tsx'
import { Badge } from '../parts/Icon.tsx'
import { Steps } from '../parts/Steps.tsx'

const STATUS: Record<AgentStatus, string> = { waiting: 'Waiting for its turn', working: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }

const KIND: Record<AgentStatus, 'plain' | 'active' | 'good' | 'problem'> = { waiting: 'plain', working: 'active', done: 'good', failed: 'problem', stopped: 'plain' }

const REPEAT: [number, string][] = [[0, 'Once'], [60, 'Every hour'], [360, 'Every 6 hours'], [1440, 'Every day'], [10080, 'Every week']]

export function AgentsPage({ assistant: { agents, hub }, link, ready, onProblem }: { assistant: Assistant; link: Link; ready: boolean; onProblem(error: unknown): void }) {
  const list = useSyncExternalStore(agents.subscribe, agents.list)
  useSyncExternalStore(hub.subscribe, hub.state)
  const roles = hub.roles()
  const [goal, setGoal] = useState('')
  const [role, setRole] = useState(roles[0]!.name)
  const [every, setEvery] = useState(0)
  const [device, setDevice] = useState('')
  const others = useSyncExternalStore(link.subscribe, link.state).devices.filter(({ share, theirs }) => (share & theirs & SHARE.tasks) > 0)
  const able = ready || device !== ''
  const run = (work: Promise<void>) => { work.catch(onProblem) }

  return (
    <Page title="Agents" about="An agent works on a goal by itself while you do something else. It waits whenever you chat, and stops when you close Stella.">
      <form className="card new-agent" onSubmit={(event) => { event.preventDefault(); run(agents.start({ goal, role, every, device }).then(() => setGoal(''))) }}>
        <label className="field wide">Goal for a new agent<input value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Compare the weather in Lagos, Accra and Nairobi" /></label>
        <label className="field">Role <select value={role} onChange={(event) => setRole(event.target.value)}>{roles.map(({ name }) => <option key={name}>{name}</option>)}</select></label>
        <label className="field">Repeat <select value={every} onChange={(event) => setEvery(Number(event.target.value))}>{REPEAT.map(([minutes, name]) => <option key={minutes} value={minutes}>{name}</option>)}</select></label>
        {others.length > 0 && <label className="field">Where <select value={device} onChange={(event) => setDevice(event.target.value)}><option value="">This device</option><option value="any">The best device</option>{others.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>}
        <button type="submit" className="main-action" disabled={!goal.trim() || !able}>Start agent</button>
        <p className="hint wide">{able ? `${roles.find(({ name }) => name === role)?.description}.` : 'Choose a model first. Agents need one too.'}</p>
      </form>
      {list.length === 0 && <p className="hint">You have no agents yet.</p>}
      <ul className="stack">
        {list.map((agent) => {
          const active = agent.status === 'working' || agent.status === 'waiting'
          return (
            <li key={agent.id} className="card" aria-label={agent.goal}>
                <div className="card-head"><h3>{agent.goal}</h3><span role="status"><Badge kind={KIND[agent.status]}>{STATUS[agent.status]}</Badge></span></div>
                {(agent.role || agent.every || agent.device || agent.from) && <p>{[agent.role, agent.device && (agent.deviceName ? `On ${agent.deviceName}` : 'Waits for another device'), agent.from && `For ${agent.from.name}`, agent.every && `${REPEAT.find(([minutes]) => minutes === agent.every)?.[1]}, next ${new Date(agent.due!).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`].filter(Boolean).join(' · ')}</p>}
                <Steps steps={agent.steps} />
                {agent.result && <p className="result">{agent.result}</p>}
              <div className="actions">
              {active
                ? <button type="button" className="quiet" onClick={() => run(agents.stop(agent.id))}>Stop</button>
                : <>
                    {agent.every && <button type="button" className="quiet" onClick={() => run(agents.stop(agent.id))}>Stop repeating</button>}
                    <button type="button" className="quiet" disabled={!ready && !agent.device} onClick={() => run(agents.restart(agent.id))}>Run again</button>
                    <Confirm name={agent.goal} onYes={() => run(agents.remove(agent.id))} />
                  </>}
              </div>
            </li>
          )
        })}
      </ul>
    </Page>
  )
}
