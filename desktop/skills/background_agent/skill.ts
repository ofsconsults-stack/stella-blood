import type { Skill } from '../../../contracts/skill.ts'

export const skill: Skill = {
  name: 'background_agent',
  tools: { start: { description: 'Starts an agent that works on a goal in the background.', parameters: { goal: { type: 'string', description: 'What the agent must find out or do, with every detail it needs' } } } },
  operations: {
    async start(host, { goal }) {
      await host.agents.start(String(goal))
      return { ok: true, say: 'The agent has started. The user can follow it on the Agents page. You don\'t get its result here.' }
    },
  },
}
