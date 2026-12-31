import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import type { Assistant } from '../../../shared/assistant.ts'
import type { Appearance } from '../../../shared/design/theme.ts'
import { sizeOf } from '../../../shared/models/library.ts'
import { useLook, type Look } from '../look.tsx'
import type { Voice } from '../../../shared/voice/voice.ts'
import { Choice, Confirm, Page, Section, Words } from '../parts/ui.tsx'
import { VoiceSetup } from '../parts/VoiceBar.tsx'

export function SettingsScreen({ assistant, voice, onBack, onProblem }: { assistant: Assistant; voice: Voice; onBack(): void; onProblem(error: unknown): void }) {
  const { look, change } = useLook()
  const { local } = assistant.models.state()
  useSyncExternalStore(voice.subscribe, voice.state)
  const ready = voice.ready()
  const fact = (name: string, text: string) => <View><Words strong>{name}</Words><Words size={14} color="soft">{text}</Words></View>
  return (
    <Page title="Settings" about="How Stella looks, and what it keeps on this device." onBack={onBack}>
      <Section title="Colors">
        <Choice<Appearance> label="Colors" value={look.appearance} onChange={(appearance) => change({ ...look, appearance })} options={[{ value: 'system', name: 'System' }, { value: 'light', name: 'Light', icon: 'light' }, { value: 'dark', name: 'Dark', icon: 'dark' }]} />
      </Section>
      <Section title="Text size">
        <Choice<Look['text']> label="Text size" value={look.text} onChange={(text) => change({ ...look, text })} options={[{ value: 'normal', name: 'Normal' }, { value: 'large', name: 'Large' }, { value: 'largest', name: 'Largest' }]} />
      </Section>
      <Section title="Voice" right={ready && <Confirm name="the files for voice" onYes={() => { voice.remove().catch(onProblem) }} />}><VoiceSetup voice={voice} /></Section>
      <Section title="On this device">
        {fact('Chats and memories', 'In a database that other apps can\'t read')}
        {fact('Models', local.length === 0 ? 'None' : `${local.length}, ${sizeOf(local.reduce((sum, model) => sum + model.size, 0))}`)}
        {fact('Keys', 'In the key store of this device')}
        <Words size={14} color="soft">Stella has no account and no server of its own. It goes online only for downloads, for skills that need it, and for the providers and servers that you add.</Words>
      </Section>
      <Section title="About"><Words size={14} color="soft">Stella 0.1.0. The engine is llama.cpp (MIT). Voice uses tinyasr (Apache 2.0) and Silero VAD (MIT). Icons are from Lucide (ISC). The font is Exo 2 (OFL).</Words></Section>
    </Page>
  )
}
