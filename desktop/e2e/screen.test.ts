import { expect, test } from '@playwright/test'

const box = 'Message to Stella'

test('a reply streams in, thoughts stay apart, and links leave the app', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(box).fill('Hello')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(page.getByLabel(box)).toHaveValue('')
  const reply = page.getByTestId('reply')
  await expect(page.getByTestId('footnote')).toContainText('tokens per second')
  await expect(reply.locator('.answer')).not.toContainText('short thought')
  await expect(reply.locator('details p')).toBeHidden()
  await reply.getByText('Thoughts').click()
  await expect(reply.locator('details p')).toHaveText('A short thought.')
  await expect(reply.locator('strong')).toHaveText('pretend')
  await reply.getByRole('link').click()
  await expect(page).toHaveURL('http://localhost:5173/')
  await expect(page.getByLabel(box)).toBeEnabled()
})

test('Escape stops a reply, and the chat goes on', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(box).fill('Hello')
  await page.keyboard.press('Enter')
  await expect(page.locator('.answer')).toContainText('Here')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('footnote')).toContainText('Stopped')
  await page.getByLabel(box).fill('Again')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByTestId('footnote')).toHaveCount(2)
  await page.getByRole('button', { name: 'New chat' }).click()
  await expect(page.getByRole('heading', { name: 'What can I do for you?' })).toBeVisible()
})

test('Shift+Enter makes a new line, and an empty message is not sent', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled()
  await page.getByLabel(box).fill('one')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('two')
  await expect(page.getByLabel(box)).toHaveValue('one\ntwo')
})

test('problems are explained', async ({ page }) => {
  await page.goto('/?empty&fail')
  await page.getByRole('button', { name: 'Open a model' }).click()
  await expect(page.getByRole('alert')).toHaveText('This file is not a complete GGUF model.')
  await page.goto('/')
  await page.getByLabel(box).fill('fail')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toContainText('error -10')
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible()
})

test('nothing is wider than a small window', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 480 })
  await page.goto('/')
  await page.getByLabel(box).fill('x'.repeat(200))
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('footnote')).toBeVisible()
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('main')!.scrollWidth - document.querySelector('main')!.clientWidth])
  expect(widths).toEqual([380, 0])
})
