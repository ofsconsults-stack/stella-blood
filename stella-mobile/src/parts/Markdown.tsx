import { memo } from 'react'
import { ScrollView, View } from 'react-native'
import { blocksOf, type Block, type Span } from '../../../shared/markdown.ts'
import { useLook } from '../look.tsx'
import { styles, Words } from './ui.tsx'

export const Markdown = memo(function Markdown({ text, onLink }: { text: string; onLink(url: string): void }) {
  return <View style={{ gap: 10 }}>{blocksOf(text).map((block, i) => <Part key={i} block={block} onLink={onLink} />)}</View>
})

function Spans({ spans, strong, onLink }: { spans: Span[]; strong?: boolean; onLink(url: string): void }) {
  return <Words selectable strong={strong}>{spans.map(({ text, bold, italic, code, link }, i) => (
    <Words key={i} strong={bold || strong} code={code} color={link ? 'violet' : 'ink'} onPress={link ? () => onLink(link) : undefined}
      style={[italic && { fontStyle: 'italic' }, link && { textDecorationLine: 'underline' }] as never}>{text}</Words>
  ))}</Words>
}

/** Remembered by content, so that a long reply isn't laid out again for every new word. */
const Part = memo(function Part({ block, onLink }: { block: Block; onLink(url: string): void }) {
  const { colors } = useLook()
  const box = { backgroundColor: colors.raised, borderColor: colors.line, borderWidth: 1, borderRadius: 12 }
  switch (block.kind) {
    case 'heading': return <Spans spans={block.spans} strong onLink={onLink} />
    case 'text': return <Spans spans={block.spans} onLink={onLink} />
    case 'quote': return <View style={{ borderLeftWidth: 3, borderLeftColor: colors.violet, paddingLeft: 12 }}><Spans spans={block.spans} onLink={onLink} /></View>
    case 'item': return <View style={{ flexDirection: 'row', gap: 8, paddingLeft: 6 + block.depth * 18 }}><Words>{block.mark || '•'}</Words><View style={styles.grow}><Spans spans={block.spans} onLink={onLink} /></View></View>
    case 'line': return <View style={[styles.line, { backgroundColor: colors.line }]} />
    case 'code': return <ScrollView horizontal style={box} contentContainerStyle={{ padding: 12 }}><Words code size={14} selectable>{block.text}</Words></ScrollView>
    case 'table': return (
      <ScrollView horizontal style={box}><View>
        {block.rows.map((row, i) => <View key={i} style={{ flexDirection: 'row', borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>{row.map((cell, j) => <View key={j} style={{ width: 150, padding: 8 }}><Spans spans={cell} strong={i === 0} onLink={onLink} /></View>)}</View>)}
      </View></ScrollView>
    )
  }
}, (a, b) => a.onLink === b.onLink && JSON.stringify(a.block) === JSON.stringify(b.block))
