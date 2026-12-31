import { useSyncExternalStore } from 'react'
import { ScrollView, View } from 'react-native'
import type { Assistant } from '../../../shared/assistant.ts'
import { useLook } from '../look.tsx'
import { Button, styles, Words } from './ui.tsx'

/** On every screen, because an agent may ask while the user is elsewhere. */
export function Approval({ assistant, onProblem }: { assistant: Assistant; onProblem(error: unknown): void }) {
  const { colors } = useLook()
  const first = useSyncExternalStore(assistant.subscribe, assistant.approvals)[0]
  if (!first) return null
  const decide = (yes: boolean, always = false) => { assistant.decide(first.id, yes, always).catch(onProblem) }
  return (
    // A new key for each question, so that screen readers read it out.
    <View key={first.id} role="alert" aria-live="assertive" style={{ margin: 10, padding: 14, gap: 10, borderRadius: 18, borderWidth: 2, borderColor: colors.violet, backgroundColor: colors.raised }}>
      <ScrollView style={{ maxHeight: 150, flexGrow: 0 }}><Words><Words strong>{first.by === 'agent' ? 'An agent asks: ' : 'Stella asks: '}</Words>{first.question}</Words></ScrollView>
      <View style={styles.actions}>
        <Button kind="main" label="Allow once" onPress={() => decide(true)} />
        <Button label="Don't allow" onPress={() => decide(false)} />
        <Button label="Always allow this tool" onPress={() => decide(true, true)} />
      </View>
    </View>
  )
}
