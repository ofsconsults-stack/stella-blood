import type { Host } from './host.ts'

/** For working on the screen in a browser. Add ?fail, ?empty or ?slow to the address to see those cases. */
const flags = new URLSearchParams(location.search)
const model = { name: 'Pretend model', context: 4096, canThinkLonger: true }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let stopped = false

const REPLY = `Here is a **pretend** reply, so the screen can be tested without a model.

1. It has a list
2. With two items

\`\`\`js
const long = 'A line of code that is much too long to fit in a narrow window, so it has to scroll by itself'
\`\`\`

And a [link](https://example.com).`

export const pretendHost: Host = {
  async start() {
    await wait(flags.has('slow') ? 3000 : 50)
    return flags.has('empty') ? null : model
  },
  async chooseModel() {
    await wait(300)
    if (flags.has('fail')) throw 'This file is not a complete GGUF model.'
    return model
  },
  async send(messages, thinkLonger, onEvent) {
    stopped = false
    const start = performance.now()
    if (messages.at(-1)!.content === 'fail') throw 'The model stopped with error -10.'
    await wait(150)
    let tokens = 0
    for (const word of (thinkLonger ? 'The user wants a longer thought about this. ' : 'A short thought. ').split(/(?<= )/)) {
      onEvent({ kind: 'thought', text: word })
      await wait(20)
    }
    for (const word of REPLY.split(/(?<= )/)) {
      if (stopped) break
      onEvent({ kind: 'answer', text: word })
      tokens++
      await wait(25)
    }
    return { tokens, seconds: (performance.now() - start) / 1000, stopped, cutShort: false }
  },
  async stop() { stopped = true },
  async openLink(url) { console.info('would open', url) },
}
