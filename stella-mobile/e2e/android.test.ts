import { _android, expect, test, type AndroidDevice, type AndroidSelector } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'

/** Set STELLA_APK to the built app, and STELLA_ENGINE if it has an engine for this device. */
const { STELLA_APK, STELLA_ENGINE } = process.env
const APP = 'app.stella.mobile'
const FIRST = 'the app opens'
const PICTURES = '../test-results/pictures'
let device: AndroidDevice
/** After a failed test, Playwright starts anew. The next test then needs the app opened. */
let fresh = true

/** Shows a result on the page of the build. */
function notice(title: string, text: string) {
  console.log(process.env.CI ? `\n::notice title=${title}::${text.replaceAll('%', '%25').replace(/\s+/g, ' ')}` : `${title}: ${text}`)
}
const shell = async (command: string) => (await device.shell(command)).toString().trim()
/** Files go through adb itself: up to Android 7, the way that Playwright sends them treats them as text and breaks them. */
const adb = (...args: string[]) => execFileSync('adb', args, { timeout: 120_000, maxBuffer: 1e8 })
const picture = async (name: string) => writeFileSync(`${PICTURES}/${name}.png`, adb('exec-out', 'screencap', '-p'))
const named = (desc: string | RegExp): AndroidSelector => ({ pkg: APP, desc })
/** The driver compares a pattern with the whole text, so what stands around it is added here. */
const words = (text: string | RegExp): AndroidSelector => ({ pkg: APP, text: typeof text === 'string' ? text : new RegExp(`[^]*(?:${text.source})[^]*`.replaceAll('[^]', '[\\s\\S]'), text.flags) })
/** A button may only turn active a moment after a field was filled. */
const tap = (name: string | RegExp, timeout = 20_000) => device.tap({ ...named(name), enabled: true }, { timeout })
const see = (text: string | RegExp, timeout = 20_000) => device.wait(words(text), { timeout })

/** Moves a finger between two heights, as parts of the screen. The upper half is free even above a keyboard. */
async function swipe(from: number, to: number) {
  const [width, height] = /(\d+)x(\d+)\s*$/.exec(await shell('wm size'))!.slice(1).map(Number) as [number, number]
  await shell(`input swipe ${width / 2 | 0} ${height * from | 0} ${width / 2 | 0} ${height * to | 0} 400`)
}

/** Buttons further down the page don't exist for the driver until they are on the screen. */
async function find(name: string | RegExp, tries = 12) {
  for (let i = 0; i < tries; i++) {
    if (await device.wait(named(name), { timeout: 1500 }).then(() => true, () => false)) return
    await swipe(0.5, 0.2)
  }
  throw new Error(`${name} is not on this page.`)
}

/** The tabs hide while there is a keyboard. Back closes it, and nothing else then. */
async function go(tab: string) {
  if (/mInputShown=true/.test(await shell('dumpsys input_method'))) await shell('input keyevent 4')
  await tap(tab)
}

async function open() {
  await shell(`am force-stop ${APP}`)
  const said = await shell(`am start -W -n ${APP}/.MainActivity`)
  await device.wait(named('Chat'), { timeout: 60_000 })
  return Number(/TotalTime: (\d+)/.exec(said)?.[1])
}

async function ask(question: string) {
  await tap('New chat')
  await device.fill(named('Message to Stella'), question)
  await tap('Send')
  // While it writes, the button is called Stop.
  await device.wait(named('Talk with Stella'), { timeout: 480_000 })
}

test.beforeAll(async () => {
  test.setTimeout(180_000)
  mkdirSync(PICTURES, { recursive: true })
  // `npx playwright install android` puts the driver here.
  const drivers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? `${homedir()}/.cache/ms-playwright`
  const driver = readdirSync(drivers).find((name) => /^android-\d+$/.test(name))
  if (!driver) throw new Error('Run "npx playwright install android" first.')
  // After a failure they are there already.
  if (process.env.TEST_WORKER_INDEX === '0') for (const file of [`${drivers}/${driver}/android-driver.apk`, `${drivers}/${driver}/android-driver-target.apk`, STELLA_APK!]) adb('install', '-r', '-t', file)
  device = (await _android.devices({ omitDriverInstall: true }))[0]!
  device.setDefaultTimeout(30_000)
  await shell('logcat -c')
  // The home screen of a slow emulator may stop responding, and Android would say so on top of the app.
  await shell('settings put global hide_error_dialogs 1')
  await shell('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS')
})

test.beforeEach(async ({}, { title }) => {
  if (fresh && title !== FIRST) await open()
  fresh = false
})

test.afterEach(async ({}, { status, title }) => {
  if (status === 'passed' || status === 'skipped' || !device) return
  await picture(`failed ${title}`.replace(/\W+/g, '-')).catch(() => {})
  const ask = (command: string) => shell(command).catch(String)
  // An app that has ended is explained in the list of crashes and in that of ended apps, which Android has since version 11.
  const crash = (await ask('logcat -b crash -d -v brief')).split('\n').filter((line) => !/beginning of/.test(line)).slice(0, 45).join('\n')
  const ended = (await ask(`dumpsys activity exit-info ${APP}`)).split('\n').filter((line) => /reason=|description=|status=/.test(line)).slice(0, 4).join('\n')
  const running = await ask(`pidof ${APP}`)
  const own = running.trim() ? await ask(`logcat -d -v brief -t 40 --pid=${running.trim()}`) : (await ask('logcat -d -v brief -t 3000')).split('\n').filter((line) => /app\.stella|AndroidRuntime|libc |DEBUG|linker|ReactNative/.test(line)).slice(0, 25).join('\n')
  // What the threads of the native part wait for. Emulators without Google's shop let the shell see that.
  const waits = running.trim() ? await ask(`su 0 sh -c 'cat /proc/sys/kernel/random/entropy_avail; for t in /proc/${running.trim()}/task/*; do echo $(cat $t/comm) $(cat $t/wchan) $(cat $t/syscall); done' | grep -E '^[0-9]+$|tokio|reqwest|Dns|dns' | cut -c1-110 | head -14; ping -c 1 -W 3 api.groq.com 2>&1 | head -2`) : ''
  const lines = [`Process: ${running.trim() || 'ended'}`, waits, ended, crash, own].filter(Boolean).join('\n')
  console.log(process.env.CI ? `\n::error title=What Android said::${lines.slice(0, 3800).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}` : lines)
})

test.afterAll(async () => { await device?.close() })

test(FIRST, async () => {
  const first = await open()
  await see('Choose a model to start', 60_000)
  await picture('1-welcome')
  const again = await open()
  const memory = /TOTAL(?: PSS)?:?\s+(\d+)/.exec(await shell(`dumpsys meminfo ${APP}`))?.[1]
  notice(`Android ${await shell('getprop ro.build.version.release')}`, `processors ${await shell('getprop ro.product.cpu.abilist')}. App file ${(statSync(STELLA_APK!).size / 1e6).toFixed(1)} MB. First start ${first} ms, second ${again} ms. Memory without a model ${Math.round(Number(memory) / 1024)} MB.`)
})

test('memories survive closing the app, and the back button works', async () => {
  await go('More')
  await tap('Memory')
  await device.fill(named('Something to remember'), 'My name is Zebulon')
  await tap('Remember')
  await see('My name is Zebulon')
  await open()
  await go('More')
  await tap('Memory')
  await see('My name is Zebulon')
  await picture('2-memory')
  await shell('input keyevent 4')
  await see('Everything else in Stella.')
  await shell('input keyevent 4')
  await see('Choose a model to start')
})

test('dark colors and large text are kept', async () => {
  await go('More')
  await tap('Settings')
  await tap('Dark')
  await tap('Large')
  await open()
  await picture('3-dark')
  await go('More')
  await tap('Settings')
  await device.wait({ ...named('Dark'), checked: true })
  await tap('System')
  await tap('Normal')
})

test('a provider refuses a wrong key', async () => {
  await go('Models')
  await tap('Cloud')
  await device.fill(named('Search providers'), 'groq')
  await find('Connect Groq')
  await tap('Connect Groq')
  await device.fill(named('API key'), 'not-a-key')
  await picture('4-key-above-the-keyboard')
  await tap('Connect')
  await see(/did not accept your key/, 40_000)
  await picture('4-cloud')
  await tap('Close')
})

test('servers are found in the public registry', async () => {
  await go('More')
  await tap('Hub')
  await device.fill(named('Search for servers'), 'github')
  await tap('Search')
  await find(/^Add .+/)
  await picture('5-hub')
})

test('all skills are listed', async () => {
  await go('Skills')
  await device.fill(named('Search skills'), 'weather')
  await shell('input keyevent 4')
  await find('Weather')
  await picture('6-skills')
})

test('the device link turns on and shows a code', async () => {
  test.skip(!STELLA_ENGINE, 'The rules of the link are in the engine.')
  await go('More')
  await tap('Devices')
  await tap('Device link')
  await tap('Show code')
  await see(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/)
  await picture('7-devices')
  await tap('Device link')
})

test('a model is downloaded, loaded, and answers', async () => {
  test.skip(!STELLA_ENGINE, 'This build has no engine.')
  test.setTimeout(1_500_000)
  await go('Models')
  await tap('This device')
  await find('Download Qwen3.5 0.8B')
  await tap('Download Qwen3.5 0.8B')
  for (let i = 0; i < 5; i++) await swipe(0.2, 0.7)
  await tap('Pause', 60_000)
  await tap('Go on', 60_000)
  // The first model is loaded as soon as it is there.
  await see('In use', 600_000)
  await tap('Unload')
  await tap('Load', 60_000)
  await see('In use', 180_000)
  await picture('7-models')
  await go('Chat')
  await ask('What is the capital of France? Answer in one short sentence.')
  await picture('8-answer')
  await see(/Paris/)
  const memory = /TOTAL(?: PSS)?:?\s+(\d+)/.exec(await shell(`dumpsys meminfo ${APP}`))?.[1]
  notice('Answer on Android', `The answer names Paris. Memory with the model ${Math.round(Number(memory) / 1024)} MB.`)
})

test('it uses a skill, and the chat is still there after closing the app', async () => {
  test.skip(!STELLA_ENGINE, 'This build has no engine.')
  test.setTimeout(900_000)
  await ask('What is 17.5% of 2340?')
  await picture('9-skill')
  await see(/409\.5/)
  await open()
  await tap('Chats')
  await tap('What is 17.5% of 2340?')
  await see(/409\.5/)
})

test('it turns with the device', async () => {
  await go('Chat')
  await shell('settings put system accelerometer_rotation 0')
  await shell('settings put system user_rotation 1')
  await device.wait(named('Models'))
  await new Promise((resolve) => setTimeout(resolve, 1500))
  await picture('10-landscape')
  await shell('settings put system user_rotation 0')
  await device.wait(named('Models'))
})
