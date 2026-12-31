import type { Skill } from '../../../contracts/skill.ts'

export const skill: Skill = {
  name: 'speed_test',
  tools: { run: { description: 'Measures the download speed and the delay.', parameters: {} } },
  operations: {
    async run(host) {
      const load = async (file: string) => {
        const start = performance.now()
        const response = await host.fetch(`https://proof.ovh.net/files/${file}`)
        if (!response.ok) throw new Error(`The test server answered with error ${response.status}.`)
        const { byteLength } = await response.arrayBuffer()
        return { byteLength, seconds: (performance.now() - start) / 1000 }
      }
      const small = await load('1Mb.dat')
      const speed = ({ byteLength, seconds }: typeof small) => byteLength * 8 / 1e6 / seconds
      // A slow connection would need a minute for the large file.
      const result = speed(small) > 4 ? await load('10Mb.dat') : small
      const mbit = speed(result)
      return { ok: true, say: `About ${mbit.toFixed(1)} Mbit/s download, measured with ${(result.byteLength / 1e6).toFixed(0)} MB from France. ${mbit < 5 ? 'Enough for chat and music, but short for video.' : mbit < 25 ? 'Enough for video on one or two devices.' : 'Enough for several devices.'}` }
    },
  },
}
