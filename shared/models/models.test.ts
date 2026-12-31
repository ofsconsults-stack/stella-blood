import assert from 'node:assert/strict'
import test from 'node:test'
import type { AppHost, CloudModel, LocalModel } from '../host.ts'
import { best, fit, modelFiles, searchModels, sizeOf, type ModelFile } from './library.ts'
import { Models } from './models.ts'

const FILE: ModelFile = { name: 'a.gguf', url: 'https://huggingface.co/x/a.gguf', size: 100, sha256: 'ab', quality: '' }
const cloudModel = (id: string): CloudModel => ({ id, name: id, context: 0, canThinkLonger: false, canUseTools: true, free: false })

function pretend(change: Partial<AppHost> = {}) {
  const settings = new Map<string, unknown>()
  const log: string[] = []
  let files: LocalModel[] = []
  const opened = (id: string) => { log.push(`open ${id}`); return { id, name: id, context: 1, canThinkLonger: false, canUseTools: true } }
  const host = {
    setting: async (scope: string, key: string) => settings.get(`${scope}/${key}`) ?? null,
    setSetting: async (scope: string, key: string, value: unknown) => { settings.set(`${scope}/${key}`, value) },
    systemInfo: async () => ({ memory: 8e9 }), start: async () => null, openLast: async () => null,
    models: async () => files, openModel: async (id: string) => opened(id), closeModel: async () => { log.push('close') },
    deleteModel: async (id: string) => { files = files.filter((file) => file.id !== id) },
    download: async (name: string) => { files = [{ id: name, name, size: 100, own: true, partial: false }]; return true },
    connectCloud: async () => [cloudModel('m')], cloudModels: async () => [cloudModel('n')], disconnectCloud: async () => {},
    generate: async () => { log.push('local') }, cloudGenerate: async ({ provider, model }: { provider: string; model: string }) => { log.push(`${provider} ${model}`) },
    ...change,
  } as unknown as AppHost
  return { host, log, settings, models: new Models(host, (job) => job()), setFiles: (list: LocalModel[]) => { files = list } }
}

test('the first model opens by itself after its download', async () => {
  const { models, log } = pretend()
  await models.load()
  assert.equal(models.current(), null)
  await models.download(FILE)
  assert.deepEqual(log, ['open a.gguf'])
  assert.equal(models.state().loaded?.id, 'a.gguf')
  await models.remove(models.state().local[0]!)
  assert.deepEqual([models.current(), models.state().local.length], [null, 0])
})

test('a download that was stopped goes on after a restart', async () => {
  const { host, models, setFiles } = pretend({ download: async () => false })
  await models.load()
  await models.download(FILE)
  assert.equal(models.state().downloads['a.gguf']?.state, 'stopped')
  setFiles([{ id: 'a.gguf', name: 'a.gguf', size: 40, own: true, partial: true }])
  const later = new Models(host, (job) => job())
  await later.load()
  assert.deepEqual(later.state().downloads['a.gguf'], { file: FILE, done: 40, total: 100, state: 'stopped', problem: '' })
})

test('a cloud model answers until it is gone, and the last local one stays closed', async () => {
  let last = 0
  const { host, models, log } = pretend({ openLast: async () => { last++; return null } })
  await models.load()
  await models.connect('groq', { key: 'k', address: '' })
  await models.use('groq', models.state().connected['groq']![0]!)
  await models.generate([], [], false, () => {})
  assert.deepEqual(log, ['groq m'])
  const later = new Models(host, (job) => job())
  await later.load()
  assert.equal(later.current()?.name, 'm')
  assert.equal(last, 1)
  // The provider doesn't have it any more.
  await later.update('groq')
  assert.equal(later.current(), null)
  await later.disconnect('groq')
  assert.deepEqual(later.state().connected, {})
})

test('a model that can not be opened is explained, and nothing hangs', async () => {
  const { models } = pretend({ openModel: async () => { throw 'Broken.' } })
  await models.load()
  await models.open({ id: 'a', name: 'a', size: 1, own: true, partial: false })
  assert.deepEqual([models.state().problem, models.state().opening, models.state().ready], ['Broken.', '', true])
})

test('models are found and judged', async () => {
  const host = { fetch: async (url: string) => Response.json(url.includes('/tree/') ? [
    { path: 'x-Q8_0.gguf', size: 9, lfs: { oid: 'b' } }, { path: 'sub dir/x-Q4_K_M.gguf', size: 5, lfs: { oid: 'a' } }, { path: 'x-00001-of-00002.gguf', size: 1, lfs: { oid: 'c' } },
    { path: 'mmproj-F16.gguf', size: 1, lfs: { oid: 'd' } }, { path: 'README.md', size: 1 },
  ] : [
    { id: 'a/llama', downloads: 1, gated: false, gguf: { architecture: 'llama', chat_template: 'x tool_call' } }, { id: 'a/new', downloads: 1, gguf: { architecture: 'not-known' } },
    { id: 'a/locked', downloads: 1, gated: 'manual' }, { id: 'a/voice', downloads: 1, pipeline_tag: 'text-to-speech' }, { id: 'a/painter', downloads: 1, pipeline_tag: 'text-to-image' },
    { id: 'a/sees', downloads: 1, pipeline_tag: 'image-text-to-text', gguf: { architecture: 'llama' } },
  ]) } as unknown as AppHost
  assert.deepEqual((await searchModels(host, 'x')).map(({ repo, runs, tools }) => [repo, runs, tools]), [['a/llama', true, true], ['a/new', false, false], ['a/sees', true, false]])
  assert.deepEqual((await modelFiles(host, 'a/llama')).map(({ name, url, quality }) => [name, url, quality]), [
    ['x-Q4_K_M.gguf', 'https://huggingface.co/a/llama/resolve/main/sub%20dir/x-Q4_K_M.gguf', 'Q4_K_M'], ['x-Q8_0.gguf', 'https://huggingface.co/a/llama/resolve/main/x-Q8_0.gguf', 'Q8_0'],
  ])
  assert.deepEqual([best(2e9).name, best(8e9).name, best(16e9).name], ['Qwen3.5 0.8B', 'Qwen3.5 2B', 'Gemma 4 E4B'])
  assert.deepEqual([fit(6e8, 4e9), fit(27e8, 6e9), fit(5e9, 4e9)], ['good', 'tight', 'no'])
  assert.deepEqual([sizeOf(1.28e9), sizeOf(533e6), sizeOf(500)], ['1.3 GB', '533 MB', '1 kB'])
})
