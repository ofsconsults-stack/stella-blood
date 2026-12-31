import type { Outcome, Reply, Step } from './work.ts'

const MOST = 4

/** Reads a numbered or bulleted list, or plain lines. */
export function readPlan(text: string): string[] {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const marked = lines.filter((line) => /^(\d+[.)]|[-*•])\s+\S/.test(line))
  return (marked.length > 0 ? marked : lines).map((line) => line.replace(/^(\d+[.)]|[-*•])\s+/, '').replaceAll('**', '')).slice(0, MOST)
}

interface Team {
  goal: string
  /** Asks the model without tools. */
  ask(question: string): Promise<Reply>
  /** Lets one agent work on a part. */
  part(goal: string, context: string, onStep: (steps: Step[]) => void): Promise<Outcome>
  onStep(steps: Step[]): void
  stopped(): boolean
}

/** Plan, do every part, put the results together. The order is fixed here, because small models lose it. */
export async function teamwork({ goal, ask, part, onStep, stopped }: Team): Promise<Outcome> {
  const plan = await ask(`Split this goal into 2 to ${MOST} steps that can be done one after the other. Write one step per line, numbered, with all the details each step needs. Write nothing else.\n\nGoal: ${goal}`)
  const total = { tokens: plan.done.tokens, seconds: plan.done.seconds }
  const thoughts = [plan.thought.trim()]
  const steps: Step[] = []
  const results: string[] = []
  const end = (answer: string, forgot: number, cutShort: boolean): Outcome => ({ thought: thoughts.filter(Boolean).join('\n\n'), answer, steps, forgot, done: { ...total, stopped: stopped(), cutShort } })
  const add = ({ thought, done }: Reply | Outcome) => { thoughts.push(thought.trim()); total.tokens += done.tokens; total.seconds += done.seconds }

  for (const task of readPlan(plan.answer)) {
    if (stopped()) return end('', 0, false)
    const outcome = await part(task, results.length ? `The goal of the whole team: ${goal}\n\nResults so far:\n${results.join('\n\n')}` : `The goal of the whole team: ${goal}`, (now) => onStep([...steps, ...now]))
    steps.push(...outcome.steps)
    add(outcome)
    results.push(`${task}\n${outcome.answer.trim() || 'No result.'}`)
  }
  if (stopped()) return end('', 0, false)
  if (results.length === 0) return end('', 0, false)
  const reply = await ask(`Goal: ${goal}\n\nThese are the results of the steps:\n\n${results.join('\n\n')}\n\nWrite the final result for the user, using only these results. Say what is missing.`)
  add(reply)
  return end(reply.answer, reply.forgot, reply.done.cutShort)
}
