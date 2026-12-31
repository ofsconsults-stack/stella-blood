import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findUpdate, VERSION } from './about.ts'

test('all parts have the same version', () => {
  const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  for (const path of ['desktop/src-tauri/tauri.conf.json', 'stella-mobile/app.json', 'desktop/package.json']) assert.ok(text(path).includes(`"version": "${VERSION}"`), path)
  assert.ok(text('desktop/src-tauri/Cargo.toml').includes(`\nversion = "${VERSION}"`))
})

test('only a newer version is an update', async () => {
  const find = (status: number, tag = '') => findUpdate({ fetch: async () => Response.json({ tag_name: tag }, { status }) })
  assert.equal((await find(200, 'v0.2.0')).text, 'Version 0.2.0 is out.')
  assert.equal((await find(200, `v${VERSION}`)).page, undefined)
  assert.equal((await find(200, 'v0.0.9')).page, undefined)
  assert.equal((await find(200, 'v9/../evil')).page, undefined)
  assert.match((await find(404)).text, /No version/)
  await assert.rejects(find(403), /403/)
})
