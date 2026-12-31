import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'

/** Set STELLA_EXE to the built app and STELLA_MODEL to a GGUF file. */
const { STELLA_EXE, STELLA_MODEL } = process.env
const PORT = 9333
let app: ChildProcess
let browser: Browser
let page: Page

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  app = spawn(STELLA_EXE!, [STELLA_MODEL!], {
    stdio: 'inherit',
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  })
  await expect(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
    page = browser.contexts()[0]!.pages()[0]!
    await expect(page.getByRole('heading', { name: 'Stella', exact: true })).toBeVisible()
  }).toPass({ timeout: 60_000 })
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
  await expect(page.getByTestId('footnote')).toHaveCount(count + 1, { timeout: 180_000 })
  return (await page.locator('.answer').last().innerText()).trim()
}

test('a real model answers, without its thoughts or markers in the answer', async () => {
  await expect(box()).toBeVisible({ timeout: 120_000 })
  const answer = await ask('What is the capital of France? Answer in one short sentence.')
  console.log('Answer:', answer)
  expect(answer).toContain('Paris')
  expect(answer).not.toMatch(/<\|?\/?ifm|im_end/)
  const footnote = await page.getByTestId('footnote').last().innerText()
  if (process.env.CI) console.log(`::notice title=Desktop app::"${answer.slice(0, 200).replaceAll('\n', ' ')}" (${footnote})`)
  await page.screenshot({ path: '../test-results/first-answer.png' })
})

test('it remembers the chat', async () => {
  const answer = await ask('Which city did you just name? Reply with the name only.')
  console.log('Answer:', answer)
  expect(answer).toContain('Paris')
})

test('a long reply can be stopped at once', async () => {
  await box().fill('Write a very long story about a dragon, at least two thousand words.')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(page.locator('.reply').last().locator('.answer, details')).not.toHaveCount(0)
  await page.waitForTimeout(3000)
  const start = Date.now()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByTestId('footnote').last()).toContainText('Stopped', { timeout: 10_000 })
  expect(Date.now() - start).toBeLessThan(3000)
  await page.screenshot({ path: '../test-results/stopped.png' })
})
