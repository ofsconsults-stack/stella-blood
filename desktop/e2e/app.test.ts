import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'

/** Set STELLA_EXE to the built app and STELLA_MODEL to a GGUF file. */
const { STELLA_EXE, STELLA_MODEL } = process.env
const PORT = 9333
let app: ChildProcess
let opened = 0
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

/** Starts the app and connects to its window. */
async function launch(...args: string[]) {
  let output = ''
  const start = Date.now()
  app = spawn(STELLA_EXE!, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  })
  app.stdout!.on('data', (data) => { output += data })
  app.stderr!.on('data', (data) => { output += data })
  const connected = expect(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
    page = browser.contexts()[0]!.pages()[0]!
    await expect(page.getByRole('heading', { name: 'Stella', exact: true })).toBeVisible()
    // By the clock of the page, because connecting takes Playwright longer than the app needs.
    opened = Math.round(await page.evaluate(() => performance.timeOrigin + (performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? NaN))) - start
  }).toPass({ timeout: 60_000, intervals: [100] })
  await connected.catch((error) => { explain(output); throw error })
}

/** Closes the window as a user would, and waits until its web view has let go of the port. */
async function quit() {
  const ended = new Promise((resolve) => app.once('exit', resolve))
  spawnSync('taskkill', ['/PID', String(app.pid)])
  await ended
  await expect(async () => {
    await expect(fetch(`http://127.0.0.1:${PORT}/json/version`)).rejects.toThrow()
  }).toPass({ timeout: 30_000 })
}

test.beforeAll(async () => {
  test.setTimeout(150_000)
  await launch(STELLA_MODEL!)
})

test.afterAll(async () => {
  await browser?.close()
  app?.kill()
})

const box = () => page.getByLabel('Message to Stella')

const replies = () => page.getByTestId('reply')

async function ask(question: string) {
  const count = await replies().count()
  await box().fill(question)
  await page.keyboard.press('Enter')
  const reply = replies().nth(count)
  await expect(reply).toHaveAttribute('aria-busy', 'false', { timeout: 180_000 })
  await expect(reply.getByRole('alert')).toHaveCount(0)
  return (await reply.locator('.answer').innerText()).trim()
}

const lastFootnote = async () => (await replies().last().getByTestId('footnote').allInnerTexts()).join() || 'no footnote'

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
  await box().fill('Count from 1 to 1000. Write every number on its own line and skip none.')
  const count = await replies().count()
  await page.keyboard.press('Enter')
  const reply = replies().nth(count)
  // The first words of the reply, whether thought or answer.
  await expect(reply.locator('details, .answer > *').first()).toBeVisible({ timeout: 60_000 })
  const start = Date.now()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(reply).toHaveAttribute('aria-busy', 'false', { timeout: 10_000 })
  const seconds = (Date.now() - start) / 1000
  await expect(reply.getByTestId('footnote')).toContainText('Stopped')
  expect(seconds).toBeLessThan(3)
  await page.screenshot({ path: '../test-results/stopped.png' })
  notice('Stop', `took ${seconds.toFixed(2)} s`)
  await ask('What is the capital of Italy? Answer in one short sentence.')
})

test('a long reply arrives whole', async () => {
  const run = Array.from({ length: 100 }, (_, i) => i + 1).join()
  let answer = ''
  // Replies are chosen by chance, and a small model sometimes stops after "1", or writes "1, 2, 3, ..., 100". This tests
  // the app, not the model, so it is asked in different ways. One reply must still arrive with every number.
  const questions = [
    'Count from 1 to 100. Write every number on its own line and skip none.',
    'Write out all the numbers from 1 to 100, separated by commas. Never write "...", I need the full list: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12',
    'Make a numbered list of 100 lines. Line 1 is "1", line 2 is "2", and so on until line 100. Write all 100 lines.',
  ]
  for (let attempt = 1; attempt <= 9; attempt++) {
    await page.getByRole('button', { name: 'New chat' }).click()
    answer = await ask(questions[attempt % 3]!)
    notice('Long reply', `Attempt ${attempt}: ${await lastFootnote()}. Ends: ${answer.slice(-100)}`)
    if ((answer.match(/\d+/g) ?? []).map(Number).join().includes(run)) return
  }
  throw new Error('No reply had all numbers')
})

/** What the last reply used, such as "Used weather. city: Lagos. Lagos, Nigeria now: ..." */
const used = async () => (await replies().last().getByRole('list', { name: 'What Stella used' }).locator('li').allTextContents()).join(' | ')

test('the real model uses tools', async () => {
  for (const [question, tool, expected] of [
    ['What is 17.5% of 2340?', 'calculator', /409\.5/],
    ['What is the weather in Lagos right now?', 'weather', /°|degrees/i],
  ] as const) {
    let [answer, steps] = ['', '']
    // Replies are chosen by chance. This tests the app with a small model, not how clever that model is.
    for (let attempt = 1; attempt <= 3 && !(steps.includes(`Used ${tool}`) && expected.test(answer)); attempt++) {
      await page.getByRole('button', { name: 'New chat' }).click()
      answer = await ask(question)
      steps = await used()
      notice('Tool', `Attempt ${attempt}: ${question} -> "${answer.slice(0, 250)}" Steps: ${steps.slice(0, 400) || 'none'}`)
    }
    expect.soft(steps).toContain(`Used ${tool}`)
    expect.soft(answer).toMatch(expected)
  }
})

test('the real model works as a background agent', async () => {
  const chats = page.getByRole('navigation', { name: 'Chats' })
  await chats.getByRole('button', { name: /^Agents/ }).click()
  const goal = 'Find the weather in Accra and report it.'
  await page.getByLabel('Goal for a new agent').fill(goal)
  await page.getByRole('button', { name: 'Start agent' }).click()
  const agent = page.getByRole('listitem', { name: goal })
  await expect(agent.getByRole('status')).toHaveText(/Done|Failed/, { timeout: 180_000 })
  notice('Agent', (await agent.innerText()).slice(0, 500))
  await expect(agent.getByRole('status')).toHaveText('Done')
})

test('skills reach files, settings, the key store and this computer, but not more', async () => {
  const native = (name: string, args = {}) => page.evaluate(async ([name, args]) => {
    try {
      return await (window as any).__TAURI_INTERNALS__.invoke(name, args)
    } catch (error) { return { refused: String(error) } }
  }, [name, args] as const)
  const call = async (command: string, args = {}) => native('call', { command: { command, ...args }, events: '__CHANNEL__:0' })
  await call('write_file', { path: 'test/hello.txt', bytes: 'aGk=' })
  expect(await call('read_file', { path: 'test/hello.txt' })).toBe('aGk=')
  expect(await call('files')).toContainEqual(expect.objectContaining({ path: 'test/hello.txt', size: 2 }))
  await call('delete_file', { path: 'test/hello.txt' })
  expect(await call('files')).toEqual([])
  expect(await call('write_file', { path: '../outside.txt', bytes: 'aGk=' })).toHaveProperty('refused')
  await call('set_setting', { scope: 'skill.test', key: 'a', value: { b: [1] } })
  expect(await call('setting', { scope: 'skill.test', key: 'a' })).toEqual({ b: [1] })
  expect(await call('set_setting', { scope: 'mcp', key: 'a', value: { kind: 'program', command: 'calc' } })).toHaveProperty('refused')
  await native('set_secret', { key: 'test.key', value: 'x' })
  expect(await native('secret', { key: 'test.key' })).toBe('x')
  await native('set_secret', { key: 'test.key', value: null })
  expect(await native('secret', { key: 'test.key' })).toBeNull()
  for (const key of ['mcp.a', 'cloud.openai']) expect(await native('secret', { key })).toHaveProperty('refused')
  expect(await call('set_setting', { scope: 'models', key: 'C:/a.gguf', value: true })).toHaveProperty('refused')
  expect(await native('connect_cloud', { provider: 'openai', access: { key: 'not-a-key', address: '' } })).toEqual({ refused: expect.stringMatching(/key/i) })
  expect(await call('system_info')).toMatchObject({ cores: expect.any(Number), disks: expect.arrayContaining([expect.anything()]) })
  expect(await call('read_page', { url: 'http://127.0.0.1:9333/json/version' })).toHaveProperty('refused')

  // Programs of this computer.
  const programs: string[] = await native('programs')
  notice('Programs', `${programs.length}: ${programs.slice(0, 30).join(', ')}`)
  expect(programs.length).toBeGreaterThan(5)
  expect(await native('open_program', { name: 'C:/Windows/System32/cmd.exe' })).toHaveProperty('refused')
  expect(await native('close_program', { name: 'explorer' })).toEqual({ refused: expect.stringContaining('belongs to the system') })
  expect(await native('open_program', { name: 'notepad' })).toMatch(/notepad/i)
  await expect.poll(() => native('close_program', { name: 'notepad' }), { timeout: 20_000 }).toMatch(/notepad/i)
  expect(await native('control', { what: 'volume', value: '30' })).toBe(true)
  expect(await native('control', { what: 'volume', value: '999' })).toHaveProperty('refused')
  // A command that is not what it looks like is refused before anyone is asked.
  expect(await native('run_command', { command: 'echo \u202e hi' })).toEqual({ refused: expect.stringContaining('hidden signs') })
  expect(await native('plan_folder', { folder: 'C:/Windows' })).toHaveProperty('refused')
  expect(await native('plan_folder', { folder: 'downloads' })).toEqual(expect.any(Array))

  // The key of the device link stays with the Rust side.
  expect(await call('setting', { scope: 'link', key: 'keys' })).toHaveProperty('refused')
  expect(await call('read_page', { url: 'https://example.com' })).toMatchObject({ text: expect.stringContaining('Example Domain') })
})

test('it is light', async () => {
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${app.pid}); do { $more = $all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId; $ids += $more } while ($more)
    $size = { param($list) [math]::Round(($list | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB) }
    $own = Get-Process -Id ${app.pid}; "Stella and its model $(& $size $own) MB, its window $(& $size (Get-Process -Id ($ids | Where-Object { $_ -ne ${app.pid} }))) MB, $($ids.Count) processes"`
  const { stdout } = spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 60_000 })
  notice('Weight', `${stdout.trim()}. The window showed its first words ${opened} ms after the start.`)
  expect(stdout).toContain('processes')
})

test('a PDF is read and goes with a question', async () => {
  await page.getByRole('button', { name: 'New chat' }).click()
  await page.getByLabel('Files to attach').setInputFiles('../rust/device/tests/hello.pdf')
  await expect(page.getByRole('list', { name: 'Attached files' })).toContainText('hello.pdf')
  let answer = ''
  // Replies are chosen by chance, so a small model may need a second try.
  for (let attempt = 1; attempt <= 3 && !/Hello from Stella/i.test(answer); attempt++) notice('PDF', answer = await ask('What does this file say first? Answer with its own words.'))
  expect(answer).toMatch(/Hello from Stella/i)
  await expect(page.locator('.question').last()).toContainText('[With hello.pdf]')
  await page.screenshot({ path: '../test-results/pdf.png' })
  await page.getByRole('button', { name: 'New chat' }).click()
})

test('the device link turns on and shows a code', async () => {
  await page.getByRole('button', { name: 'Devices' }).click()
  await page.getByRole('switch', { name: 'Device link' }).click()
  await page.getByRole('button', { name: 'Show code' }).click()
  await expect(page.getByText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/)).toBeVisible()
  await page.screenshot({ path: '../test-results/devices.png' })
  await page.getByRole('switch', { name: 'Device link' }).click()
  await expect(page.getByText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/)).toHaveCount(0)
})

test('chats, memories and the last model survive a restart', async () => {
  test.setTimeout(360_000)
  await page.getByRole('button', { name: 'New chat' }).click()
  await ask('My name is Zebulon.')
  await expect(page.locator('.learned')).toContainText('My name is Zebulon')
  await quit()

  // Without a model on the command line, the app opens the one that was used last.
  await launch()
  await expect(box()).toBeVisible({ timeout: 120_000 })
  const chats = page.getByRole('navigation', { name: 'Chats' })
  await chats.getByLabel('Search chats').fill('capital france')
  await chats.getByRole('button', { name: /^What is the capital of France/ }).click()
  await expect(page.locator('.answer').first()).toContainText('Paris')

  await page.getByRole('button', { name: 'New chat' }).click()
  const answer = await ask('What is my name?')
  notice('Memory', `asked for the name after a restart: "${answer}"`)
  expect(answer).toContain('Zebulon')
  await page.screenshot({ path: '../test-results/after-restart.png' })
})

test('a model is downloaded, used and deleted', async () => {
  test.setTimeout(480_000)
  await page.getByRole('button', { name: 'Models', exact: true }).click()
  // The list of Hugging Face, through the app's own connection.
  await page.getByLabel('Search for models').fill('Qwen3.5-0.8B')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const found = page.getByRole('region', { name: 'Find more' }).getByRole('listitem', { name: 'unsloth/Qwen3.5-0.8B-GGUF' })
  await found.getByRole('button', { name: 'Show files' }).click()
  await found.getByRole('button', { name: 'Download Qwen3.5-0.8B-Q4_K_M.gguf' }).click()
  const mine = page.getByRole('region', { name: 'Your models' }).getByRole('listitem', { name: 'Qwen3.5-0.8B-Q4_K_M' })
  await mine.getByRole('button', { name: 'Pause' }).click()
  await mine.getByRole('button', { name: 'Go on' }).click()
  await mine.getByRole('button', { name: 'Load' }).click({ timeout: 300_000 })
  await expect(mine).toContainText('In use', { timeout: 90_000 })
  await page.screenshot({ path: '../test-results/models.png' })
  await page.getByRole('button', { name: 'New chat' }).click()
  const answer = await ask('What is the capital of France? Answer in one short sentence.')
  notice('Downloaded model', `"${answer.slice(0, 200)}" (${await lastFootnote()})`)
  expect(answer).toContain('Paris')
  await page.getByRole('button', { name: 'Models', exact: true }).click()
  await mine.getByRole('button', { name: /^Delete/ }).click()
  await mine.getByRole('button', { name: 'Delete for good' }).click()
  await expect(mine).toHaveCount(0)
  await page.getByRole('listitem', { name: 'k2', exact: true }).getByRole('button', { name: 'Load', exact: true }).click()
  await expect(page.getByRole('listitem', { name: 'k2', exact: true })).toContainText('In use', { timeout: 90_000 })
})

test('voice is downloaded, and a missing microphone is explained', async () => {
  test.setTimeout(240_000)
  await page.getByRole('button', { name: 'New chat' }).click()
  await page.getByRole('button', { name: 'Talk with Stella' }).click()
  const setup = page.getByRole('dialog', { name: 'Talk with Stella' })
  await setup.getByLabel('Language you speak').selectOption('English')
  await setup.getByRole('button', { name: /^Download voice/ }).click()
  await setup.getByRole('button', { name: 'Start talking' }).click({ timeout: 180_000 })
  // Build machines have no microphone. With one, the bar would wait for speech.
  const outcome = page.getByRole('alert').or(page.getByRole('region', { name: 'Voice chat' }).getByText('Say something'))
  await expect(outcome).toBeVisible({ timeout: 60_000 })
  notice('Voice', await outcome.innerText())
  await page.screenshot({ path: '../test-results/voice.png' })
  const end = page.getByRole('button', { name: 'End', exact: true })
  if (await end.isVisible()) await end.click()
})

test('a model can be picked in the file window of Windows', async () => {
  await page.getByRole('button', { name: 'Models', exact: true }).click()
  await page.getByRole('button', { name: 'Unload' }).click()
  await expect(page.locator('header')).toContainText('Choose a model')
  await page.getByRole('button', { name: 'Open a file' }).click()
  await expect(page.locator('header')).toContainText('Opening a file')
  // Keystrokes don't reach other windows on a build machine, so this fills in the file name and presses Open by message.
  const picked = spawnSync('powershell', ['-NoProfile', '-Command', `
    Add-Type -Namespace W -Name Api -MemberDefinition @'
      [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string type, string title);
      [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
      [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr a, string b);
      [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
'@
    $none = [IntPtr]::Zero
    foreach ($i in 1..40) {
      $edit = $window = [W.Api]::FindWindow('#32770', 'Open a model')
      foreach ($type in 'ComboBoxEx32', 'ComboBox', 'Edit') { if ($edit -ne $none) { $edit = [W.Api]::FindWindowEx($edit, $none, $type, $null) } }
      if ($edit -ne $none) { break }
      Start-Sleep -Milliseconds 500
    }
    if ($edit -eq $none) { "not found, window $window"; exit }
    Start-Sleep -Seconds 1
    [void][W.Api]::SendMessage($edit, 0x000C, $none, $env:STELLA_MODEL)
    [void][W.Api]::PostMessage($window, 0x0111, [IntPtr]1, $none)
    'picked'`], { encoding: 'utf8', timeout: 60_000 })
  expect(picked.stdout.trim() + picked.stderr).toBe('picked')
  await expect(page.getByRole('region', { name: 'Your models' }).getByText('In use')).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: 'New chat' }).click()
  expect(await ask('What is the capital of Spain? Answer in one short sentence.')).toContain('Madrid')
})
