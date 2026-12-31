import type { Message, Reply } from '../agent/work.ts'
import type { AppHost, CloudModel, LocalModel, Model, ReplyEvent } from '../host.ts'
import type { ModelFile } from './library.ts'
import list from './providers.json' with { type: 'json' }

export interface Provider { id: string; name: string; about: string; /** Where the user gets a key. */ keys: string }
export const providers: Provider[] = list
export const providerName = (id: string) => providers.find((provider) => provider.id === id)?.name ?? id

export interface Download { file: ModelFile; done: number; total: number; state: 'running' | 'stopped' | 'failed'; problem: string }
export interface CloudChoice { provider: string; model: CloudModel }

export interface ModelsState {
  /** Before the start is over, nobody knows whether there is a model. */
  ready: boolean
  /** What is being opened now. */
  opening: string
  /** Why a model could not be opened. */
  problem: string
  /** The local model in memory. */
  loaded: Model | null
  /** If set, it answers instead of the local one. */
  cloud: CloudChoice | null
  local: LocalModel[]
  /** Of this device, in bytes. 0 until it is known. */
  memory: number
  downloads: Record<string, Download>
  /** The models of every connected provider. */
  connected: Record<string, CloudModel[]>
}

const text = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** All models: the files on this device, downloads and cloud providers. One of them is in use. */
export class Models {
  #host: AppHost
  /** Runs something while the model writes nothing else. */
  #alone: <T>(job: () => Promise<T>) => Promise<T>
  #state: ModelsState = { ready: false, opening: '', problem: '', loaded: null, cloud: null, local: [], memory: 0, downloads: {}, connected: {} }
  #listeners = new Set<() => void>()

  constructor(host: AppHost, alone: <T>(job: () => Promise<T>) => Promise<T>) {
    this.#host = host
    this.#alone = alone
  }

  state = () => this.#state
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #show(change: Partial<ModelsState>) {
    this.#state = { ...this.#state, ...change }
    for (const listener of this.#listeners) listener()
  }

  /** The model that answers now. */
  current(): Pick<Model, 'name' | 'context' | 'canThinkLonger' | 'canUseTools' | 'canSeePictures'> | null {
    return this.#state.cloud?.model ?? this.#state.loaded
  }

  async load() {
    try {
      await this.#loadAll()
    } finally {
      this.#show({ ready: true })
    }
    this.#host.systemInfo().then(({ memory }) => this.#show({ memory }), () => {})
  }

  async #loadAll() {
    const [cloud, connected] = await Promise.all([this.#host.setting('app', 'cloud'), this.#host.setting('app', 'connected')]) as [CloudChoice | null, string[] | null]
    const lists = await Promise.all((connected ?? []).map(async (id) => [id, (await this.#host.setting('cloud', id) as CloudModel[] | null) ?? []] as const))
    this.#show({ connected: Object.fromEntries(lists), cloud: cloud && connected?.includes(cloud.provider) ? cloud : null })
    // The last one opens by itself, but not next to a cloud model, because it needs much memory.
    await this.#open('your model', async () => (await this.#host.start()) ?? (this.#state.cloud ? null : this.#host.openLast()), true)
    await this.#loadDownloads()
  }
  /** Downloads that an earlier session did not end can go on. */
  async #loadDownloads() {
    const files = (await this.#host.setting('app', 'downloads') as ModelFile[] | null) ?? []
    const found = files.flatMap((file) => this.#state.local.filter(({ name, partial }) => partial && name === file.name).map(({ size }): [string, Download] => [file.name, { file, done: size, total: file.size, state: 'stopped', problem: '' }]))
    this.#show({ downloads: { ...Object.fromEntries(found), ...this.#state.downloads } })
  }
  #saveDownloads = () => this.#host.setSetting('app', 'downloads', Object.values(this.#state.downloads).map(({ file }) => file))

  dismiss = () => this.#show({ problem: '' })

  async refresh() { this.#show({ local: await this.#host.models() }) }

  /** A failure is shown in the state, because it matters on every page. */
  async #open(what: string, how: () => Promise<Model | null>, atStart = false) {
    if (this.#state.opening) return
    this.#show({ opening: what, problem: '' })
    try {
      const loaded = await this.#alone(how)
      if (loaded) {
        this.#show({ loaded })
        if (!atStart || this.#state.cloud) await this.#choose(null)
      }
    } catch (error) {
      // The old model was closed to make room for the new one.
      this.#show({ loaded: null, problem: text(error) })
    } finally {
      this.#show({ opening: '' })
      await this.refresh()
    }
  }
  /** Loads a model into memory and uses it. */
  open = (model: LocalModel) => this.#open(model.name, () => this.#host.openModel(model.id))
  /** Lets the user pick a file. */
  pick = () => this.#open('a file', () => this.#host.chooseModel())

  /** Frees the memory. */
  async unload() {
    await this.#alone(() => this.#host.closeModel())
    this.#show({ loaded: null })
  }

  async remove(model: LocalModel) {
    const loaded = this.#state.loaded?.id === model.id
    await (loaded ? this.#alone(() => this.#host.deleteModel(model.id)) : this.#host.deleteModel(model.id))
    const { [model.name]: _, ...downloads } = this.#state.downloads
    this.#show({ downloads, ...(loaded && { loaded: null }) })
    await this.#saveDownloads()
    await this.refresh()
  }

  async download(file: ModelFile) {
    if (this.#state.downloads[file.name]?.state === 'running') return
    const show = (change: Partial<Download>) => {
      const before = this.#state.downloads[file.name] ?? { file, done: 0, total: file.size, state: 'running', problem: '' }
      this.#show({ downloads: { ...this.#state.downloads, [file.name]: { ...before, ...change } } })
    }
    show({ file, state: 'running', problem: '' })
    try {
      await this.#saveDownloads()
      // Once a second is enough for the eye. More would tire screen readers and the battery.
      let shown = 0
      const whole = await this.#host.download(file.name, file.url, file.sha256, ({ done, total }) => {
        if (done < total && Date.now() - shown < 1000) return
        shown = Date.now()
        show({ done, total })
      })
      if (!whole) return show({ state: 'stopped' })
      const { [file.name]: _, ...downloads } = this.#state.downloads
      this.#show({ downloads })
      await this.#saveDownloads()
    } catch (error) {
      show({ state: 'failed', problem: text(error) })
    } finally {
      await this.refresh()
    }
    // The first model is what the user has been waiting for.
    const saved = this.#state.local.find((model) => model.id === file.name && !model.partial)
    if (saved && !this.current()) await this.open(saved)
  }
  pause = (name: string) => this.#host.stopDownload(name)

  async #choose(cloud: CloudChoice | null) {
    await this.#host.setSetting('app', 'cloud', cloud)
    this.#show({ cloud })
  }
  /** Uses a cloud model from now on. The local one stays in memory until it is unloaded. */
  use = (provider: string, model: CloudModel) => this.#choose({ provider, model })
  useLocal = () => this.#choose(null)

  async #saveList(provider: string, models: CloudModel[]) {
    await this.#host.setSetting('cloud', provider, models)
    const connected = { ...this.#state.connected, [provider]: models }
    await this.#host.setSetting('app', 'connected', Object.keys(connected))
    this.#show({ connected })
    // The chosen model may have changed or gone.
    const { cloud } = this.#state
    if (cloud?.provider === provider) await this.#choose(models.map((model) => ({ provider, model })).find(({ model }) => model.id === cloud.model.id) ?? null)
  }
  /** Saves the key if the provider accepts it. */
  connect = async (provider: string, access: { key: string; address: string }) => this.#saveList(provider, await this.#host.connectCloud(provider, access))
  update = async (provider: string) => this.#saveList(provider, await this.#host.cloudModels(provider))

  async disconnect(provider: string) {
    await this.#host.disconnectCloud(provider)
    const { [provider]: _, ...connected } = this.#state.connected
    await this.#host.setSetting('app', 'connected', Object.keys(connected))
    await this.#host.setSetting('cloud', provider, null)
    this.#show({ connected })
    if (this.#state.cloud?.provider === provider) await this.#choose(null)
  }

  generate(messages: Message[], tools: object[], thinkLonger: boolean, onEvent: (event: ReplyEvent) => void): Promise<Reply> {
    const { cloud } = this.#state
    if (!cloud) return this.#host.generate(messages, tools, thinkLonger, onEvent)
    return this.#host.cloudGenerate({ provider: cloud.provider, model: cloud.model.id, messages, tools, thinkLonger }, onEvent)
  }
}
