import { useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import type { AgentStatus } from '../../../shared/agent/agents.ts'
import type { Assistant } from '../../../shared/assistant.ts'
import { More, Steps } from '../parts/Steps.tsx'
import { Badge, Button, Card, Cards, Choice, Confirm, Field, Page, Section, styles, Words, type BadgeKind } from '../parts/ui.tsx'

const STATUS: Record<AgentStatus, [string, BadgeKind]> = { waiting: ['Waiting for its turn', 'plain'], working: ['Working', 'active'], done: ['Done', 'good'], failed: ['Failed', 'problem'], stopped: ['Stopped', 'plain'] }
const REPEAT: [string, string][] = [['0', 'Once'], ['60', 'Every hour'], ['1440', 'Every day'], ['10080', 'Every week']]

export function AgentsScreen({ assistant: { agents, hub }, ready, onProblem }: { assistant: Assistant; ready: boolean; onProblem(error: unknown): void }) {
  const list = useSyncExternalStore(agents.subscribe, agents.list)
  useSyncExternalStore(hub.subscribe, hub.state)
  const roles = hub.roles()
  const [goal, setGoal] = useState('')
  const [role, setRole] = useState(roles[0]!.name)
  const [every, setEvery] = useState('0')
  const run = (work: Promise<void>) => { work.catch(onProblem) }
  return (
    <Page title="Agents" about="An agent works on a goal by itself while you do something else in Stella. It waits whenever you chat, and stops when you close Stella.">
      <Card>
        <Field label="Goal for a new agent" placeholder="Compare the weather in Lagos, Accra and Nairobi" multiline value={goal} onChangeText={setGoal} />
        <More title={`${role}, ${REPEAT.find(([minutes]) => minutes === every)![1].toLowerCase()}`}>
          <Words size={14} strong>Role</Words>
          <Choice label="Role" value={role} onChange={setRole} options={roles.map(({ name }) => ({ value: name, name }))} />
          <Words size={14} color="soft">{roles.find(({ name }) => name === role)?.description}.</Words>
          <Words size={14} strong>Repeat</Words>
          <Choice label="Repeat" value={every} onChange={setEvery} options={REPEAT.map(([value, name]) => ({ value, name }))} />
        </More>
        <Button kind="main" label="Start agent" disabled={!goal.trim() || !ready} onPress={() => run(agents.start({ goal: goal.trim(), role, every: Number(every) }).then(() => setGoal('')))} />
        {!ready && <Words size={14} color="soft">Choose a model first. Agents need one too.</Words>}
      </Card>
      <Section title="Your agents">
        {list.length === 0 && <Words color="soft">You have no agents yet.</Words>}
        <Cards>
          {list.map((agent) => {
            const active = agent.status === 'working' || agent.status === 'waiting'
            const [status, kind] = STATUS[agent.status]
            return (
              <Card key={agent.id} name={agent.goal} style={{ width: '100%' }}>
                <View style={styles.between}><Words strong style={styles.shrink}>{agent.goal}</Words><View role="status"><Badge kind={kind}>{status}</Badge></View></View>
                {!!(agent.role || agent.every) && <Words size={14} color="soft">{[agent.role, agent.every && `next ${new Date(agent.due!).toLocaleString()}`].filter(Boolean).join(' · ')}</Words>}
                <Steps steps={agent.steps} />
                {!!agent.result && <Words selectable>{agent.result}</Words>}
                <View style={styles.actions}>
                  {active ? <Button kind="quiet" icon="stop" label="Stop" onPress={() => run(agents.stop(agent.id))} /> : (
                    <>
                      {!!agent.every && <Button kind="quiet" label="Stop repeating" onPress={() => run(agents.stop(agent.id))} />}
                      <Button kind="quiet" icon="again" label="Run again" disabled={!ready} onPress={() => run(agents.restart(agent.id))} />
                      <Confirm name={agent.goal} onYes={() => run(agents.remove(agent.id))} />
                    </>
                  )}
                </View>
              </Card>
            )
          })}
        </Cards>
      </Section>
    </Page>
  )
}
