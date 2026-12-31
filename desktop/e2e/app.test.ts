import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'

/** Set STELLA_EXE to the built app and STELLA_MODEL to a GGUF file. */
const { STELLA_EXE, STELLA_MODEL } = process.env
const PORT = 9333
let app: ChildProcess
let browser: Browser
let page: Page

test.describe.configure({ mode: 'serial' })

/** Says why the window can't be reached: did the app end, or is only the debugging port missing? */
function explain(output: string) {
  const script = `
    Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -NotMatch '--type=' | ForEach-Object { 'WEBVIEW ' + $_.CommandLine }
    Get-Process stella -ErrorAction SilentlyContinue | ForEach-Object { 'WINDOW "' + $_.MainWindowTitle + '" responding ' + $_.Responding }
    Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='Application Error'} -MaxEvents 2 -ErrorAction SilentlyContinue | ForEach-Object { 'CRASH ' + $_.Message }`
  const seen = spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 60_000 })
  const report = `exit code ${app.exitCode}, signal ${app.signalCode}\nOUTPUT ${output}\n${seen.stdout}${seen.stderr}`
  console.log(process.env.CI ? `\n::error title=Why the app was not reached::${report.slice(0, 3500).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}` : report)
}

test.beforeAll(async () => {
  test.setTimeout(150_000)
  let output = ''
  app = spawn(STELLA_EXE!, [STELLA_MODEL!], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  })
  app.stdout!.on('data', (data) => { output += data })
  app.stderr!.on('data', (data) => { output += data })
  const connected = expect(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
    page = browser.contexts()[0]!.pages()[0]!
    await expect(page.getByRole('heading', { name: 'Stella', exact: true })).toBeVisible()
  }).toPass({ timeout: 60_000 })
  await connected.catch((error) => { explain(output); throw error })
})

test.afterAll(async () => {
  await browser?.close()
  app?.kill()
})

const box = () => page.getByLabel('Message to Stella')

async function ask(question: string) {
  const count = await page.getByTestId('footnote').count()
  await box().fill(question)
  await page.keyboard.press('Enter')
  // Either the reply is done, or it says what went wrong.
  await expect(page.getByTestId('footnote').nth(count).or(page.getByRole('alert')).first()).toBeVisible({ timeout: 180_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  return (await page.locator('.answer').last().innerText()).trim()
}

const lastFootnote = () => page.getByTestId('footnote').last().innerText()

/** Shows a result on the page of the build. */
function notice(title: string, text: string) {
  console.log(process.env.CI ? `\n::notice title=${title}::${text.replaceAll('%', '%25').replace(/\s+/g, ' ')}` : `${title}: ${text}`)
}

test('a real model answers, without its thoughts or markers in the answer', async () => {
  await expect(box()).toBeVisible({ timeout: 120_000 })
  const answer = await ask('What is the capital of France? Answer in one short sentence.')
  console.log('Answer:', answer)
  expect(answer).toContain('Paris')
  expect(answer).not.toMatch(/<\|?\/?ifm|im_end/)
  notice('First answer', `"${answer.slice(0, 200)}" (${await lastFootnote()})`)
  await page.screenshot({ path: '../test-results/first-answer.png' })
})

test('it remembers the chat', async () => {
  const answer = await ask('Which city did you just name? Reply with the name only.')
  console.log('Answer:', answer)
  expect(answer).toContain('Paris')
})

test('a long reply can be stopped at once, and the chat goes on', async () => {
  const count = await page.getByTestId('footnote').count()
  await box().fill('Count from 1 to 1000. Write every number on its own line and skip none.')
  await page.keyboard.press('Enter')
  const reply = page.getByTestId('reply').last()
  // The first words of the reply, whether thought or answer.
  await expect(reply.locator('details, .answer > *').first()).toBeVisible({ timeout: 60_000 })
  const start = Date.now()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByTestId('footnote')).toHaveCount(count + 1, { timeout: 10_000 })
  const seconds = (Date.now() - start) / 1000
  await expect(page.getByTestId('footnote').last()).toContainText('Stopped')
  expect(seconds).toBeLessThan(3)
  await page.screenshot({ path: '../test-results/stopped.png' })
  notice('Stop', `took ${seconds.toFixed(2)} s`)
  await ask('What is the capital of Italy? Answer in one short sentence.')
})

test('a long reply ends without an error', async () => {
  await page.getByRole('button', { name: 'New chat' }).click()
  const answer = await ask('Write a very long story about a dragon, at least two thousand words.')
  const thoughts = await page.getByTestId('reply').last().locator('details p').textContent({ timeout: 1000 }).catch(() => '')
  notice('Long reply', `${answer.length} characters of answer, ${thoughts?.length} of thoughts. ${await lastFootnote()}. Starts: ${answer.slice(0, 150)} Ends: ${answer.slice(-150)}`)
  expect(answer.length).toBeGreaterThan(200)
})
