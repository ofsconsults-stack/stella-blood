import type { Step } from '../host.ts'

const words = (name: string) => name.replaceAll('_', ' ')

export function Steps({ steps }: { steps: Step[] }) {
  if (steps.length === 0) return null
  return (
    <ul className="steps" aria-label="What Stella used">
      {steps.map((step, i) => (
        <li key={i}>
          <details>
            <summary>{step.ok ? 'Used' : 'Tried'} {words(step.skill || step.operation)}{step.ok ? '' : ', which failed'}</summary>
            <p>{Object.entries(step.arguments).map(([key, value]) => `${words(key)}: ${String(value)}`).join(', ')}</p>
            <p>{step.say}</p>
          </details>
        </li>
      ))}
    </ul>
  )
}
