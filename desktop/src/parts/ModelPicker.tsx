import { useState, useSyncExternalStore } from 'react'
import { sizeOf } from '../../../shared/models/library.ts'
import { providerName, type Models } from '../../../shared/models/models.ts'
import { Sheet } from './controls.tsx'
import { Badge, Icon } from './Icon.tsx'

/** Cloud providers can have hundreds of models. */
const MOST = 60

/** Shows which model answers and where, and changes it. */
export function ModelPicker({ models, disabled, onManage, onProblem }: { models: Models; disabled: boolean; onManage(): void; onProblem(error: unknown): void }) {
  const state = useSyncExternalStore(models.subscribe, models.state)
  const [open, setOpen] = useState(false)
  const current = models.current()
  if (state.opening) return <span className="model-button" role="status"><span className="spinner" />Opening {state.opening}</span>
  return (
    <>
      <button type="button" className="model-button" disabled={disabled} aria-haspopup="dialog" title="Change the model" onClick={() => setOpen(true)}>
        <Icon name={state.cloud ? 'cloud' : 'device'} size={18} />
        <span className="name">{current?.name ?? 'Choose a model'}</span>
        {state.cloud && <span className="where">{providerName(state.cloud.provider)}</span>}
        <Icon name="down" size={16} />
      </button>
      {open && <Picker models={models} onClose={() => setOpen(false)} onManage={() => { setOpen(false); onManage() }} onProblem={onProblem} />}
    </>
  )
}

function Picker({ models, onClose, onManage, onProblem }: { models: Models; onClose(): void; onManage(): void; onProblem(error: unknown): void }) {
  const { local, loaded, cloud, connected } = useSyncExternalStore(models.subscribe, models.state)
  const [search, setSearch] = useState('')
  const has = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase())
  const pick = (work: Promise<void>) => { onClose(); work.catch(onProblem) }
  const here = local.filter((model) => !model.partial && has(model.name))
  const there = Object.entries(connected).map(([id, list]) => ({ id, found: list.filter((model) => has(`${model.name} ${model.id} ${providerName(id)}`)) })).filter(({ found }) => found.length > 0)
  return (
    <Sheet title="Choose a model" onClose={onClose}>
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search your models" placeholder="Search your models" autoFocus />
      <div className="picker-list">
        {here.length > 0 && <h3><Icon name="device" size={16} />On this device</h3>}
        {here.map((model) => {
          const active = !cloud && loaded?.id === model.id
          return (
            <button type="button" key={model.id} className="option" aria-current={active || undefined} onClick={() => pick(loaded?.id === model.id ? models.useLocal() : models.open(model))}>
              <span>{model.name.replace(/\.gguf$/, '')}<small>{sizeOf(model.size)}{loaded?.id === model.id && ', in memory'}</small></span>{active && <Icon name="check" />}
            </button>
          )
        })}
        {there.map(({ id, found }) => (
          <div key={id} role="group" aria-label={providerName(id)}>
            <h3><Icon name="cloud" size={16} />{providerName(id)}</h3>
            {found.slice(0, MOST).map((model) => {
              const active = cloud?.provider === id && cloud.model.id === model.id
              return (
                <button type="button" key={model.id} className="option" aria-current={active || undefined} onClick={() => pick(models.use(id, model))}>
                  <span>{model.name}{model.free && <Badge kind="good">Free</Badge>}<small>{model.id}</small></span>{active && <Icon name="check" />}
                </button>
              )
            })}
            {found.length > MOST && <p className="hint">{found.length - MOST} more. Search to find them.</p>}
          </div>
        ))}
        {here.length === 0 && there.length === 0 && <p className="hint">{search.trim() ? 'None of your models has these words.' : 'You have no models yet.'}</p>}
      </div>
      <button type="button" className="secondary" onClick={onManage}><Icon name="models" size={18} />Get and manage models</button>
    </Sheet>
  )
}
