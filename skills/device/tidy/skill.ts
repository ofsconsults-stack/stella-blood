import type { FullFolder, Move, Skill } from '../../../contracts/skill.ts'

const FOLDER = { type: 'string' as const, description: 'Which folder', enum: ['downloads', 'desktop'] }
const count = (moves: Move[]) => [...new Set(moves.map((move) => move.kind))].map((kind) => `${moves.filter((move) => move.kind === kind).length} to ${kind}`).join(', ')

export const skill: Skill = {
  name: 'tidy',
  tools: {
    look: { description: 'Tells how a folder would be sorted. Nothing moves.', parameters: { folder: FOLDER } },
    sort: { description: 'Sorts the files of a folder into folders by their kind.', parameters: { folder: FOLDER }, asks: ({ folder }) => `Sort the files in ${folder === 'desktop' ? 'Desktop' : 'Downloads'} into folders? You can undo it.` },
    undo: { description: 'Puts the files back that were sorted last.', parameters: {} },
  },
  operations: {
    async look(host, { folder }) {
      const moves = await host.folders.plan(folder as FullFolder)
      return { ok: true, say: moves.length ? `${moves.length} files would move: ${count(moves)}. For example ${moves.slice(0, 5).map((move) => `"${move.name}"`).join(', ')}.` : 'There is nothing to sort.' }
    },
    async sort(host, { folder }) {
      const plan = await host.folders.plan(folder as FullFolder)
      if (plan.length === 0) return { ok: true, say: 'There is nothing to sort.' }
      const moves = await host.folders.sort(folder as FullFolder, plan, false)
      await host.store.set('last', { folder, moves })
      const stayed = plan.length - moves.length
      return { ok: true, say: `Moved ${moves.length} files: ${count(moves)}.${stayed ? ` ${stayed} stayed, because they are in use or a file with their name is there already.` : ''} "Undo" puts them back.` }
    },
    async undo(host) {
      const last = await host.store.get<{ folder: FullFolder; moves: Move[] }>('last')
      if (!last?.moves.length) return { ok: false, say: 'There is nothing to undo.' }
      const back = await host.folders.sort(last.folder, last.moves, true)
      await host.store.set('last', null)
      return { ok: true, say: `Put ${back.length} of ${last.moves.length} files back.` }
    },
  },
}
