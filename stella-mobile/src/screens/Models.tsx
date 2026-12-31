import { useState, useSyncExternalStore } from 'react'
import { Keyboard, View } from 'react-native'
import type { Assistant } from '../../../shared/assistant.ts'
import type { AppHost, LocalModel } from '../../../shared/host.ts'
import { best, fit, modelFiles, searchModels, sizeOf, suggestions, type Fit, type FoundModel, type ModelFile, type Recommended } from '../../../shared/models/library.ts'
import { providers, type Download, type Provider } from '../../../shared/models/models.ts'
import { textOf } from '../../../shared/chat.ts'
import { Badge, Button, Busy, Callout, Card, Cards, Choice, Confirm, Field, Page, Progress, Section, styles, wideCard, Words, type BadgeKind } from '../parts/ui.tsx'
import { Sheet } from '../parts/Sheet.tsx'
import { CloudList } from '../parts/ModelPicker.tsx'

const FIT: Record<Fit, [string, BadgeKind]> = { good: ['Fits well', 'good'], tight: ['Tight fit', 'warning'], no: ['Too big', 'problem'] }
const short = (name: string) => name.replace(/\.gguf$/, '')
type Models = Assistant['models']
interface Props { models: Models; host: AppHost; onProblem(error: unknown): void }

export function ModelsScreen(props: Props) {
  const [where, setWhere] = useState<'device' | 'cloud'>('device')
  return (
    <Page title="Models" about="A model writes Stella's answers. Run one on this device, or use one from a cloud provider with your own key.">
      <Choice<'device' | 'cloud'> label="Where models run" value={where} onChange={setWhere} options={[{ value: 'device', name: 'This device', icon: 'device' }, { value: 'cloud', name: 'Cloud', icon: 'cloud' }]} />
      {where === 'device' ? <Device {...props} /> : <Cloud {...props} />}
    </Page>
  )
}

function Device({ models, host, onProblem }: Props) {
  const { local, loaded, cloud, opening, memory, downloads } = useSyncExternalStore(models.subscribe, models.state)
  const [finding, setFinding] = useState('')
  const run = (work: Promise<unknown>) => { work.catch(onProblem) }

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
    return (
      <Card key={model.id} name={short(model.name)} active={inMemory} style={wideCard}>
        <View style={styles.between}><Words strong style={styles.shrink}>{short(model.name)}</Words>{inMemory && <Badge kind="active">{cloud ? 'In memory' : 'In use'}</Badge>}</View>
        <Words size={14} color="soft">{sizeOf(model.size)}{model.partial ? ', download not finished' : ''}</Words>
        <View style={styles.actions}>
          {inMemory && cloud && <Button label="Use" onPress={() => run(models.useLocal())} />}
          {inMemory && <Button kind="quiet" icon="unload" label="Unload" onPress={() => run(models.unload())} />}
          {!inMemory && !model.partial && <Button label={opening === model.name ? 'Loading…' : 'Load'} disabled={opening !== ''} onPress={() => run(models.open(model))} />}
          <Confirm name={short(model.name)} disabled={opening !== ''} onYes={() => run(models.remove(model))} />
        </View>
      </Card>
    )
  }
  const mine = local.filter((model) => !downloads[model.name])
  return (
    <>
      <Section title="Your models" right={<Button icon="folder" label="Add a file" disabled={opening !== ''} onPress={() => run(models.pick())} />}>
        {mine.length === 0 && Object.keys(downloads).length === 0 && <Words color="soft">You have no models yet. Download one below, or add a GGUF file that is already on this device.</Words>}
        <Cards>
          {Object.values(downloads).map((download) => <Loading key={download.file.name} download={download} onPause={() => run(models.pause(download.file.name))} onGo={() => { void models.download(download.file) }}
            onDelete={() => run(models.remove({ id: download.file.name, name: download.file.name, size: 0, own: true, partial: true }))} />)}
          {mine.map(row)}
        </Cards>
      </Section>
      <Section title="Recommended">
        {memory > 0 && <Words size={14} color="soft">This device has {sizeOf(memory)} of memory.</Words>}
        <Cards>
          {/* Those that can't run here would only be in the way. */}
          {suggestions.filter(({ size }) => memory === 0 || fit(size, memory) !== 'no').map((model) => {
            const [words, kind] = FIT[fit(model.size, memory)]
            return (
              <Card key={model.file} name={model.name} style={wideCard}>
                <View style={styles.between}><Words strong>{model.name}</Words>{memory > 0 && (best(memory) === model ? <Badge kind="active">Best for this device</Badge> : <Badge kind={kind}>{words}</Badge>)}</View>
                <Words size={14} color="soft">{model.about}</Words>
                <View style={[styles.between, { marginTop: 'auto' }]}>
                  <Words size={14}>{sizeOf(model.size)}</Words>
                  {local.some(({ name, partial }) => name === model.file && !partial) ? <Badge kind="good">Downloaded</Badge>
                    : <Button icon="download" label={finding === model.file ? 'Starting…' : 'Download'} name={`Download ${model.name}`} disabled={finding !== '' || downloads[model.file]?.state === 'running'} onPress={() => get(model)} />}
                </View>
              </Card>
            )
          })}
        </Cards>
      </Section>
      <Finder {...{ models, host, onProblem }} />
    </>
  )
}

function Loading({ download: { file, done, total, state, problem }, onPause, onGo, onDelete }: { download: Download; onPause(): void; onGo(): void; onDelete(): void }) {
  return (
    <Card name={short(file.name)} style={wideCard}>
      <Words strong>{short(file.name)}</Words>
      <Progress label={`Download of ${short(file.name)}`} done={done} total={total} />
      <Words size={14} color="soft">{sizeOf(done)} of {sizeOf(total)}{state === 'stopped' ? ', paused' : ''}</Words>
      {!!problem && <Words role="alert" size={14} color="problem">{problem}</Words>}
      <View style={styles.actions}>
        {state === 'running' ? <Button kind="quiet" icon="pause" label="Pause" onPress={onPause} /> : <><Button icon="play" label="Go on" onPress={onGo} /><Confirm name={short(file.name)} onYes={onDelete} /></>}
      </View>
    </Card>
  )
}

function Finder({ models, host, onProblem }: Props) {
  const { local, downloads, memory } = useSyncExternalStore(models.subscribe, models.state)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<FoundModel[] | null>(null)
  const [open, setOpen] = useState<{ repo: string; files: ModelFile[] | null } | null>(null)
  function look() {
    if (!search.trim() || busy) return
    setBusy(true)
    searchModels(host, search.trim()).then((list) => { setFound(list); setOpen(null) }, onProblem).finally(() => setBusy(false))
  }
  function show(repo: string) {
    setOpen({ repo, files: null })
    modelFiles(host, repo).then((files) => setOpen((now) => (now?.repo === repo ? { repo, files } : now)), (error) => { setOpen(null); onProblem(error) })
  }
  return (
    <Section title="Find more">
      <Words size={14} color="soft">Search the models on Hugging Face. Anyone can publish there, so look at who made one.</Words>
      <View style={styles.row}>
        <Field label="Search for models" hideLabel placeholder="Qwen, Gemma, Llama" value={search} onChangeText={setSearch} onSubmitEditing={look} returnKeyType="search" autoCapitalize="none" autoCorrect={false} style={styles.grow} />
        <Button kind="main" label={busy ? 'Searching…' : 'Search'} disabled={!search.trim() || busy} onPress={look} />
      </View>
      {found?.length === 0 && <Words color="soft">No model has these words.</Words>}
      <Cards>
        {found?.map(({ repo, downloads: times, runs, tools }) => (
          <Card key={repo} name={repo} style={wideCard}>
            <Words strong>{repo.split('/')[1]}</Words>
            <Words size={14} color="soft">by {repo.split('/')[0]}, {times.toLocaleString()} downloads</Words>
            <View style={styles.actions}>
              {tools && <Badge>Uses skills</Badge>}
              {runs ? open?.repo !== repo && <Button label="Show files" name={`Show files of ${repo}`} onPress={() => show(repo)} /> : <Badge kind="problem">Stella can't run this kind</Badge>}
            </View>
            {open?.repo === repo && (open.files === null ? <Busy>Reading the files</Busy> : open.files.length === 0 ? <Words color="soft">There is no file here that Stella can open.</Words> : open.files.map((file) => {
              const [words, kind] = FIT[fit(file.size, memory)]
              return (
                <View key={file.url} style={styles.between}>
                  <View><Words>{file.quality || file.name}</Words><Words size={14} color="soft">{sizeOf(file.size)}</Words></View>
                  <View style={styles.actions}>
                    {memory > 0 && <Badge kind={kind}>{words}</Badge>}
                    {local.some(({ name, partial }) => name === file.name && !partial) ? <Badge kind="good">Downloaded</Badge>
                      : <Button kind="quiet" icon="download" label="Download" name={`Download ${file.name}`} disabled={downloads[file.name]?.state === 'running'} onPress={() => { void models.download(file) }} />}
                  </View>
                </View>
              )
            }))}
          </Card>
        ))}
      </Cards>
    </Section>
  )
}

function Cloud({ models, host, onProblem }: Props) {
  const { connected, cloud } = useSyncExternalStore(models.subscribe, models.state)
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState<Provider | null>(null)
  const [choosing, setChoosing] = useState<Provider | null>(null)
  const [updating, setUpdating] = useState('')
  const wanted = search.trim().toLowerCase()
  const run = (work: Promise<unknown>) => { work.catch(onProblem) }
  const others = providers.filter(({ id, name, about }) => !connected[id] && `${name} ${about}`.toLowerCase().includes(wanted))
  return (
    <>
      <Callout icon="private">While you use a cloud model, your messages, the memories that Stella adds to them and the results of skills go to that provider. Models on this device keep everything here.</Callout>
      {Object.keys(connected).length > 0 && (
        <Section title="Connected">
          <Cards>{providers.filter(({ id }) => connected[id]).map((provider) => {
            const { id, name } = provider
            const active = cloud?.provider === id ? cloud.model : null
            return (
              <Card key={id} name={name} active={active !== null} style={wideCard}>
                <View style={styles.between}><Words strong>{name}</Words>{active && <Badge kind="active">In use</Badge>}</View>
                <Words size={14} color="soft">{active ? `Using ${active.name}` : `${connected[id]!.length} models`}</Words>
                <View style={styles.actions}>
                  <Button label="Choose a model" name={`Choose a model of ${name}`} onPress={() => setChoosing(provider)} />
                  {active && <Button kind="quiet" label="Stop using" onPress={() => run(models.useLocal())} />}
                  <Button kind="quiet" icon="refresh" label={updating === id ? 'Updating…' : 'Update list'} disabled={updating !== ''} onPress={() => { setUpdating(id); run(models.update(id).finally(() => setUpdating(''))) }} />
                  <Confirm name={name} action="Disconnect" yes="Delete the key" icon="close" onYes={() => run(models.disconnect(id))} />
                </View>
              </Card>
            )
          })}</Cards>
        </Section>
      )}
      <Section title="Add a provider">
        <Field label="Search providers" hideLabel placeholder="Search providers" value={search} onChangeText={setSearch} autoCorrect={false} />
        <Cards>{others.map((provider) => (
          <Card key={provider.id} name={provider.name} style={wideCard}>
            <View style={styles.row}>
              <View style={styles.grow}><Words strong>{provider.name}</Words><Words size={14} color="soft">{provider.about}</Words></View>
              <Button label="Connect" name={`Connect ${provider.name}`} onPress={() => setAdding(provider)} />
            </View>
          </Card>
        ))}</Cards>
        {others.length === 0 && <Words color="soft">No other provider has these words.</Words>}
      </Section>
      {adding && <Connect provider={adding} models={models} host={host} onClose={() => setAdding(null)} />}
      {choosing && <Sheet title={choosing.name} onClose={() => setChoosing(null)}><CloudList models={models} only={choosing.id} onPick={(work) => { setChoosing(null); run(work) }} /></Sheet>}
    </>
  )
}

function Connect({ provider: { id, name, about, keys }, models, host, onClose }: { provider: Provider; models: Models; host: AppHost; onClose(): void }) {
  const [key, setKey] = useState('')
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const own = id === 'own'
  function connect() {
    Keyboard.dismiss()
    setBusy(true)
    setProblem('')
    models.connect(id, { key: key.trim(), address: address.trim() }).then(onClose, (error) => { setProblem(textOf(error)); setBusy(false) })
  }
  return (
    <Sheet scrolls title={`Connect ${name}`} onClose={onClose}>
      <Words color="soft">{about}. The key stays in the key store of this device.</Words>
      {own && <Field label="Address" placeholder="http://192.168.1.5:11434/v1" value={address} onChangeText={setAddress} autoCapitalize="none" autoCorrect={false} inputMode="url" autoFocus />}
      <Field label={own ? 'Key, if it needs one' : 'API key'} value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" autoFocus={!own} problem={problem} />
      <View style={styles.actions}>
        <Button kind="main" label={busy ? 'Checking…' : 'Connect'} disabled={busy || !(own ? address : key).trim()} onPress={connect} />
        {!!keys && <Button kind="quiet" icon="link" label="Get a key" onPress={() => void host.openLink(keys)} />}
      </View>
    </Sheet>
  )
}
