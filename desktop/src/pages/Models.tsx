import { useState, useSyncExternalStore, type FormEvent } from 'react'
import type { Assistant } from '../../../shared/assistant.ts'
import type { LocalModel } from '../../../shared/host.ts'
import { best, fit, modelFiles, searchModels, sizeOf, suggestions, type Fit, type FoundModel, type ModelFile, type Recommended } from '../../../shared/models/library.ts'
import { providers, type Download, type Provider } from '../../../shared/models/models.ts'
import type { Host } from '../host.ts'
import { Choice, Confirm, Page, Progress } from '../parts/controls.tsx'
import { Badge, Icon } from '../parts/Icon.tsx'

const FIT: Record<Fit, [string, 'good' | 'warning' | 'problem']> = { good: ['Fits well', 'good'], tight: ['Tight fit', 'warning'], no: ['Too big', 'problem'] }

interface Props { assistant: Assistant; host: Host; onProblem(error: unknown): void }

export function ModelsPage(props: Props) {
  const [where, setWhere] = useState<'device' | 'cloud'>('device')
  return (
    <Page title="Models" about="A model writes Stella's answers. Run one on this device, or use one from a cloud provider with your own key."
      actions={<Choice<'device' | 'cloud'> label="Where models run" value={where} onChange={setWhere} options={[{ value: 'device', name: 'This device', icon: 'device' }, { value: 'cloud', name: 'Cloud', icon: 'cloud' }]} />}>
      {where === 'device' ? <Device {...props} /> : <Cloud {...props} />}
    </Page>
  )
}

function Device({ assistant: { models }, host, onProblem }: Props) {
  const { local, loaded, cloud, opening, memory, downloads } = useSyncExternalStore(models.subscribe, models.state)
  const [finding, setFinding] = useState('')
  const run = (work: Promise<unknown>) => { work.catch(onProblem) }
  const mine = local.filter((model) => !downloads[model.name])

  /** Looks up where the file is now and what its check sum is, then loads it. */
  function get({ repo, file }: Recommended) {
    setFinding(file)
    run(modelFiles(host, repo).then((files) => {
      const found = files.find(({ name }) => name === file)
      if (!found) throw new Error('This model has moved. Search for it below.')
      void models.download(found)
    }).finally(() => setFinding('')))
  }

  const row = (model: LocalModel) => {
    const inMemory = loaded?.id === model.id
    const name = model.name.replace(/\.gguf$/, '')
    return (
      <li key={model.id} aria-label={name} className="card row-card" data-active={inMemory || undefined}>
        <div className="grow">
          <strong>{name}</strong>
          <p>{[sizeOf(model.size), !model.own && 'in your own folder', model.partial && 'download not finished'].filter(Boolean).join(', ')}</p>
        </div>
        {inMemory && <Badge kind="active" icon="check">{cloud ? 'In memory' : 'In use'}</Badge>}
        <div className="actions">
          {inMemory && cloud && <button type="button" className="secondary" onClick={() => run(models.useLocal())}>Use</button>}
          {inMemory && <button type="button" className="quiet" onClick={() => run(models.unload())}><Icon name="unload" size={18} />Unload</button>}
          {!inMemory && !model.partial && <button type="button" className="secondary" disabled={opening !== ''} onClick={() => run(models.open(model))}>{opening === model.name ? 'Loading…' : 'Load'}</button>}
          {model.own ? <Confirm name={name} disabled={opening !== ''} onYes={() => run(models.remove(model))} />
            : <Confirm name={name} action="Take off the list" yes="Take off the list" icon="close" disabled={opening !== ''} onYes={() => run(models.remove(model))} />}
        </div>
      </li>
    )
  }

  return (
    <>
      <section aria-label="Your models">
        <div className="section-head"><h3>Your models</h3><button type="button" className="secondary" disabled={opening !== ''} onClick={() => run(models.pick())}><Icon name="folder" size={18} />Open a file</button></div>
        {mine.length === 0 && Object.keys(downloads).length === 0 && <p className="hint">You have no models yet. Download one below, or open a GGUF file that you already have.</p>}
        <ul className="stack">
          {Object.values(downloads).map((download) => <Loading key={download.file.name} download={download} onPause={() => run(models.pause(download.file.name))} onGo={() => { void models.download(download.file) }}
            onDelete={() => run(models.remove({ id: download.file.name, name: download.file.name, size: 0, own: true, partial: true }))} />)}
          {mine.map(row)}
        </ul>
      </section>

      <section aria-label="Recommended">
        <div className="section-head"><h3>Recommended</h3>{memory > 0 && <p className="hint">This device has {sizeOf(memory)} of memory.</p>}</div>
        <ul className="grid">
          {suggestions.map((model) => {
            const have = local.some(({ name, partial }) => name === model.file && !partial)
            const [words, kind] = FIT[fit(model.size, memory)]
            return (
              <li key={model.file} className="card" aria-label={model.name}>
                <div className="card-head"><strong>{model.name}</strong>{memory > 0 && (best(memory) === model ? <Badge kind="active">Best for this device</Badge> : <Badge kind={kind}>{words}</Badge>)}</div>
                <p>{model.about}</p>
                <div className="card-foot">
                  <span>{sizeOf(model.size)}</span>
                  {have ? <Badge kind="good" icon="check">Downloaded</Badge>
                    : <button type="button" className="secondary" disabled={finding !== '' || downloads[model.file]?.state === 'running'} onClick={() => get(model)}><Icon name="download" size={18} />{finding === model.file ? 'Starting…' : 'Download'}</button>}
                </div>
              </li>
            )
          })}
        </ul>
      </section>
      <Finder {...{ models, host, memory, onProblem }} />
    </>
  )
}

function Loading({ download: { file, done, total, state, problem }, onPause, onGo, onDelete }: { download: Download; onPause(): void; onGo(): void; onDelete(): void }) {
  const name = file.name.replace(/\.gguf$/, '')
  return (
    <li className="card row-card" aria-label={name}>
      <div className="grow">
        <strong>{name}</strong>
        <Progress label={`Download of ${name}`} done={done} total={total} />
        <p>{sizeOf(done)} of {sizeOf(total)}{state === 'stopped' && ', paused'}</p>
        {problem && <p role="alert" className="problem">{problem}</p>}
      </div>
      <div className="actions">
        {state === 'running' ? <button type="button" className="quiet" onClick={onPause}><Icon name="pause" size={18} />Pause</button>
          : <><button type="button" className="secondary" onClick={onGo}><Icon name="play" size={18} />Go on</button><Confirm name={name} onYes={onDelete} /></>}
      </div>
    </li>
  )
}

function Finder({ models, host, memory, onProblem }: { models: Assistant['models']; host: Host; memory: number; onProblem(error: unknown): void }) {
  const { local, downloads } = useSyncExternalStore(models.subscribe, models.state)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<FoundModel[] | null>(null)
  const [open, setOpen] = useState<{ repo: string; files: ModelFile[] | null } | null>(null)
  function look(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    searchModels(host, search.trim()).then((list) => { setFound(list); setOpen(null) }, onProblem).finally(() => setBusy(false))
  }
  function show(repo: string) {
    setOpen({ repo, files: null })
    modelFiles(host, repo).then((files) => setOpen((now) => (now?.repo === repo ? { repo, files } : now)), (error) => { setOpen(null); onProblem(error) })
  }
  return (
    <section aria-label="Find more">
      <h3>Find more</h3>
      <p className="hint">Search the models on Hugging Face. Anyone can publish there, so look at who made one.</p>
      <form className="inline" onSubmit={look}>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search for models" placeholder="Qwen, Gemma, Llama" />
        <button type="submit" className="main-action" disabled={!search.trim() || busy}>{busy ? 'Searching…' : 'Search'}</button>
      </form>
      {found?.length === 0 && <p className="hint">No model has these words.</p>}
      <ul className="stack">
        {found?.map(({ repo, downloads: times, runs, tools }) => (
          <li key={repo} className="card" aria-label={repo}>
            <div className="row-card">
              <div className="grow"><strong>{repo.split('/')[1]}</strong><p>by {repo.split('/')[0]}, {Intl.NumberFormat('en', { notation: 'compact' }).format(times)} downloads</p></div>
              {tools && <Badge>Uses skills</Badge>}
              {runs ? open?.repo !== repo && <button type="button" className="secondary" onClick={() => show(repo)}>Show files</button> : <Badge kind="problem">Stella can't run this kind</Badge>}
            </div>
            {open?.repo === repo && (open.files === null ? <p role="status" className="hint">Reading the files</p> : open.files.length === 0 ? <p className="hint">There is no file here that Stella can open.</p> : (
              <ul className="files">
                {open.files.map((file) => {
                  const [words, kind] = FIT[fit(file.size, memory)]
                  return (
                    <li key={file.url}>
                      <span className="grow">{file.quality || file.name}<small>{sizeOf(file.size)}</small></span>
                      {memory > 0 && <Badge kind={kind}>{words}</Badge>}
                      {local.some(({ name, partial }) => name === file.name && !partial) ? <Badge kind="good" icon="check">Downloaded</Badge>
                        : <button type="button" className="quiet" aria-label={`Download ${file.name}`} disabled={downloads[file.name]?.state === 'running'} onClick={() => { void models.download(file) }}><Icon name="download" size={18} />Download</button>}
                    </li>
                  )
                })}
              </ul>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Cloud({ assistant: { models }, host, onProblem }: Props) {
  const { connected } = useSyncExternalStore(models.subscribe, models.state)
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const others = providers.filter(({ id, name, about }) => !connected[id] && `${name} ${about}`.toLowerCase().includes(wanted))
  return (
    <>
      <p className="callout"><Icon name="private" />While you use a cloud model, your messages, the memories that Stella adds to them and the results of skills go to that provider. Models on this device keep everything here.</p>
      {Object.keys(connected).length > 0 && (
        <section aria-label="Connected">
          <h3>Connected</h3>
          <ul className="stack">{providers.filter(({ id }) => connected[id]).map((provider) => <Connected key={provider.id} {...{ provider, models, onProblem }} />)}</ul>
        </section>
      )}
      <section aria-label="Add a provider">
        <h3>Add a provider</h3>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search providers" placeholder="Search providers" />
        <ul className="grid">{others.map((provider) => <Offer key={provider.id} {...{ provider, models, host }} />)}</ul>
        {others.length === 0 && <p className="hint">No other provider has these words.</p>}
      </section>
    </>
  )
}

function Connected({ provider: { id, name }, models, onProblem }: { provider: Provider; models: Assistant['models']; onProblem(error: unknown): void }) {
  const { connected, cloud } = useSyncExternalStore(models.subscribe, models.state)
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const list = connected[id] ?? []
  const active = cloud?.provider === id ? cloud.model : null
  const shown = list.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(search.trim().toLowerCase()))
  const run = (work: Promise<unknown>) => { setBusy(true); work.catch(onProblem).finally(() => setBusy(false)) }
  return (
    <li className="card" aria-label={name} data-active={active !== null || undefined}>
      <div className="row-card">
        <div className="grow"><strong>{name}</strong><p>{active ? `Using ${active.name}` : `${list.length} ${list.length === 1 ? 'model' : 'models'}`}</p></div>
        {active && <Badge kind="active" icon="check">In use</Badge>}
        <div className="actions">
          {active && <button type="button" className="quiet" onClick={() => run(models.useLocal())}>Stop using</button>}
          <button type="button" className="quiet" disabled={busy} onClick={() => run(models.update(id))}><Icon name="refresh" size={18} />{busy ? 'Updating…' : 'Update list'}</button>
          <Confirm name={name} action="Disconnect" yes="Delete the key" icon="close" onYes={() => run(models.disconnect(id))} />
        </div>
      </div>
      <details>
        <summary>Choose a model</summary>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={`Search the models of ${name}`} placeholder="Search" />
        <div className="picker-list">
          {shown.slice(0, 60).map((model) => (
            <button type="button" key={model.id} className="option" aria-current={active?.id === model.id || undefined} onClick={() => run(models.use(id, model))}>
              <span>{model.name}{model.free && <Badge kind="good">Free</Badge>}{!model.canUseTools && <Badge>No skills</Badge>}<small>{model.id}{model.context > 0 && `, reads ${Intl.NumberFormat('en', { notation: 'compact' }).format(model.context)} tokens`}</small></span>
              {active?.id === model.id && <Icon name="check" />}
            </button>
          ))}
          {shown.length > 60 && <p className="hint">{shown.length - 60} more. Search to find them.</p>}
          {shown.length === 0 && <p className="hint">No model has these words.</p>}
        </div>
      </details>
    </li>
  )
}

function Offer({ provider: { id, name, about, keys }, models, host }: { provider: Provider; models: Assistant['models']; host: Host }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const own = id === 'own'
  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setProblem('')
    models.connect(id, { key: String(form.get('key') ?? '').trim(), address: String(form.get('address') ?? '').trim() })
      .catch((error) => { setProblem(error instanceof Error ? error.message : String(error)); setBusy(false) })
  }
  return (
    <li className="card" aria-label={name}>
      <div className="row-card">
        <div className="grow"><strong>{name}</strong><p>{about}</p></div>
        {!open && <button type="button" className="secondary" aria-label={`Connect ${name}`} onClick={() => setOpen(true)}>Connect</button>}
      </div>
      {open && (
        <form className="fields" onSubmit={connect}>
          {own && <label>Address<input name="address" required autoFocus placeholder="http://localhost:11434/v1" /></label>}
          <label>{own ? 'Key, if it needs one' : 'API key'}<input name="key" type="password" autoComplete="off" required={!own} autoFocus={!own} aria-invalid={problem !== '' || undefined} aria-describedby={`${id}-problem`} /></label>
          <p id={`${id}-problem`} role="alert" className="problem">{problem}</p>
          <div className="actions">
            <button type="submit" className="main-action" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</button>
            <button type="button" className="quiet" onClick={() => setOpen(false)}>Cancel</button>
            {keys && <button type="button" className="quiet" onClick={() => void host.openLink(keys)}><Icon name="link" size={18} />Get a key</button>}
          </div>
        </form>
      )}
    </li>
  )
}
