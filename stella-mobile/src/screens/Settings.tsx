import { useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { findUpdate, PARTS, VERSION, type Update } from '../../../shared/about.ts'
import type { Assistant } from '../../../shared/assistant.ts'
import type { Appearance } from '../../../shared/design/theme.ts'
import type { AppHost } from '../../../shared/host.ts'
import licences from '../../../shared/licences.json'
import { sizeOf } from '../../../shared/models/library.ts'
import { useLook, type Look } from '../look.tsx'
import type { Voice } from '../../../shared/voice/voice.ts'
import { More } from '../parts/Steps.tsx'
import { Button, Choice, Confirm, Page, Section, Words } from '../parts/ui.tsx'
import { VoiceSetup } from '../parts/VoiceBar.tsx'

export function SettingsScreen({ assistant, host, voice, onBack, onProblem }: { assistant: Assistant; host: AppHost; voice: Voice; onBack(): void; onProblem(error: unknown): void }) {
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
      <Section title="About"><About host={host} /></Section>
    </Page>
  )
}

function About({ host }: { host: AppHost }) {
  const [update, setUpdate] = useState<Update | null>(null)
  const [busy, setBusy] = useState(false)
  async function check() {
    setBusy(true)
    setUpdate(await findUpdate(host).catch((error: unknown) => ({ text: error instanceof Error ? error.message : String(error) })))
    setBusy(false)
  }
  return (
    <>
      <View role="status"><Words strong>Stella {VERSION}</Words><Words size={14} color="soft">{update?.text ?? 'Stella looks for a new version only when you ask.'}</Words></View>
      {update?.page ? <Button kind="main" label="Open download page" onPress={() => { void host.openLink(update.page!) }} /> : <Button label={busy ? 'Looking…' : 'Check for updates'} disabled={busy} onPress={() => { void check() }} />}
      <More title="Licences">
        {PARTS.map(([part, licence]) => <Words key={part} size={14}>{part}: {licence}</Words>)}
        {Object.entries(licences as Record<string, string[]>).map(([licence, names]) => <View key={licence}><Words size={14} strong>{licence}</Words><Words size={14} color="soft">{names.join(', ')}</Words></View>)}
      </More>
    </>
  )
}
