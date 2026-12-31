interface Token { agent: boolean; interrupted: boolean }

/** There is one model. The user's chat always goes first: an agent's reply is stopped and written again later. */
export class ModelQueue {
  #stopModel: () => Promise<void>
  #chats = 0
  #busy: Token | null = null
  #waiting: (() => void)[] = []

  constructor(stopModel: () => Promise<void>) {
    this.#stopModel = stopModel
  }

  async #run<T>(token: Token, job: () => Promise<T>): Promise<T> {
    this.#busy = token
    try {
      return await job()
    } finally {
      this.#busy = null
      for (const wake of this.#waiting.splice(0)) wake()
    }
  }

  #change = () => new Promise<void>((resolve) => this.#waiting.push(resolve))

  async chat<T>(job: () => Promise<T>): Promise<T> {
    this.#chats++
    try {
      while (this.#busy) {
        this.#busy.interrupted = true
        // The first request may come just before the model starts, so it is repeated.
        const again = setInterval(() => void this.#stopModel(), 300)
        void this.#stopModel()
        await this.#change()
        clearInterval(again)
      }
      return await this.#run({ agent: false, interrupted: false }, job)
    } finally {
      this.#chats--
      if (this.#chats === 0) for (const wake of this.#waiting.splice(0)) wake()
    }
  }

  /** Leaves the model alone while it writes to the user. */
  async stopAgent() {
    if (this.#busy?.agent) await this.#stopModel()
  }

  async agent<T>(job: () => Promise<T>): Promise<T> {
    for (;;) {
      while (this.#busy || this.#chats > 0) await this.#change()
      const token = { agent: true, interrupted: false }
      const result = await this.#run(token, job)
      if (!token.interrupted) return result
    }
  }
}
