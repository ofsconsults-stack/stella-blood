import type { Skill } from '../../../contracts/skill.ts'

export const skill: Skill = {
  name: 'terminal',
  tools: {
    run: { description: 'Runs one command: PowerShell on Windows, sh on Mac and Linux. The user is asked first.', parameters: { command: { type: 'string', description: 'The whole command. It can\'t ask questions while it runs.' } } },
  },
  operations: {
    async run(host, { command }) {
      const ran = await host.terminal.run(String(command))
      if (!ran) return { ok: false, say: 'The user did not agree to this command, so it did not run. Don\'t try it again.' }
      const output = ran.output || 'It wrote nothing.'
      return ran.code === 0 ? { ok: true, say: output } : { ok: false, say: `It ended with error ${ran.code ?? 'unknown'}.\n${output}` }
    },
  },
}
