import { useState, useSyncExternalStore } from 'react'
import type { Host } from '../../../shared/host.ts'
import { best, modelFiles, sizeOf } from '../../../shared/models/library.ts'
import type { Models } from '../../../shared/models/models.ts'
import { Progress } from '../parts/controls.tsx'
import { Icon } from '../parts/Icon.tsx'
import { Star, type Mood } from '../parts/Star.tsx'

const IDEAS = ['Explain how a rainbow forms', 'What will the weather be tomorrow in ', 'Remember that I like short answers', 'Make a packing list for a weekend trip']

interface Props { models: Models; host: Host; mood: Mood; onModels(): void; onSuggest(words: string): void; onProblem(error: unknown): void }

export function Welcome({ models, host, mood, onModels, onSuggest, onProblem }: Props) {
  const { ready, opening, memory, downloads } = useSyncExternalStore(models.subscribe, models.state)
  const [starting, setStarting] = useState(false)
  const model = models.current()
  const running = Object.values(downloads).find(({ state }) => state === 'running')
  const pick = best(memory)

  function get() {
    setStarting(true)
    modelFiles(host, pick.repo).then((files) => {
      const file = files.find(({ name }) => name === pick.file)
      if (!file) throw new Error('This model has moved. Search for another one on the Models page.')
      void models.download(file)
    }).catch(onProblem).finally(() => setStarting(false))
  }

  return (
    <div className="welcome">
      <Star mood={mood} size={96} />
      {(!ready || opening) && <p role="status">{opening ? 'Opening the model. The first time can take a minute.' : 'Starting'}</p>}
      {ready && !opening && model && (
        <>
          <h2>What can I do for you?</h2>
          <div className="ideas">{IDEAS.map((idea) => <button type="button" key={idea} className="secondary" onClick={() => onSuggest(idea)}>{idea.trim()}</button>)}</div>
        </>
      )}
      {ready && !opening && !model && (running ? (
        <>
          <h2>Getting your model</h2>
          <Progress label="Download of your model" done={running.done} total={running.total} />
          <p>{sizeOf(running.done)} of {sizeOf(running.total)}. You can look around while it loads.</p>
        </>
      ) : (
        <>
          <h2>Choose a model to start</h2>
          <p>A model writes Stella's answers. On this device it is free and private, and it works without internet once it is downloaded.</p>
          <button type="button" className="main-action" disabled={starting || memory === 0} onClick={get}><Icon name="download" size={18} />{starting ? 'Starting…' : `Download ${pick.name} (${sizeOf(pick.size)})`}</button>
          <div className="ideas">
            <button type="button" className="secondary" onClick={() => void models.pick()}><Icon name="folder" size={18} />Open a file</button>
            <button type="button" className="secondary" onClick={onModels}><Icon name="models" size={18} />See all models</button>
          </div>
        </>
      ))}
    </div>
  )
}
