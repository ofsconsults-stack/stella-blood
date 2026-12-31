import type { Skill } from '../../../contracts/skill.ts'

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`

export const skill: Skill = {
  name: 'computer',
  tools: { status: { description: 'Gets the state of this computer: system, processor, memory, disks and largest programs.', parameters: {} } },
  operations: {
    async status(host) {
      const s = await host.system.info()
      const hours = Math.floor(s.running_for / 3600)
      return { ok: true, say: [
        `${s.system}, ${s.processor}, ${s.cores} cores, ${Math.round(s.processor_use)}% busy, on for ${hours >= 48 ? `${Math.floor(hours / 24)} days` : `${hours} hours`}`,
        `Memory: ${gb(s.memory_free)} of ${gb(s.memory)} free${s.memory_free < s.memory * 0.12 ? ', which is low' : ''}`,
        ...s.disks.map((d) => `Disk ${d.name}: ${gb(d.free)} of ${gb(d.size)} free${d.free < d.size * 0.1 ? ', which is low' : ''}`),
        `Programs with the most memory: ${s.programs.map((p) => `${p.name} ${gb(p.memory)}`).join(', ')}`,
      ].join('\n') }
    },
  },
}
