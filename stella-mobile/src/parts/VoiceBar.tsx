import { useState, useSyncExternalStore } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { sizeOf } from '../../../shared/models/library.ts'
import type { Voice, VoiceState } from '../../../shared/voice/voice.ts'
import { useLook } from '../look.tsx'
import { Star } from './Star.tsx'
import { Button, Callout, Field, Icon, Progress, styles, Toggle, TOUCH, Words } from './ui.tsx'
import { Sheet } from './Sheet.tsx'

const SAYS: Record<VoiceState['phase'], string> = { off: '', asleep: '', starting: 'Getting ready', waiting: 'Say something', hearing: 'Listening', thinking: 'Thinking', speaking: 'Speaking' }

/** Takes the place of the message box during a conversation by voice. */
export function VoiceBar({ voice }: { voice: Voice }) {
  const { colors } = useLook()
  const { phase, words } = useSyncExternalStore(voice.subscribe, voice.state)
  return (
    <View role="region" aria-label="Voice chat" style={[styles.row, { minHeight: 80, padding: 12, margin: 1, borderRadius: 20, borderWidth: 1, backgroundColor: colors.raised, borderColor: phase === 'hearing' ? colors.violet : colors.edge }]}>
      <Star size={40} working={phase === 'starting' || phase === 'thinking'} />
      <View style={styles.grow}><Words role="status" strong>{SAYS[phase]}</Words>{!!words && <Words size={15} color="soft" numberOfLines={3}>{words}</Words>}</View>
      {(phase === 'thinking' || phase === 'speaking') && <Button label="Skip" onPress={voice.skip} />}
      <Button kind="main" label="End" onPress={() => { void voice.stop() }} />
    </View>
  )
}

/** The language, its files and how to talk. In Settings, and before the first voice chat. */
export function VoiceSetup({ voice }: { voice: Voice }) {
  const { colors } = useLook()
  const [picking, setPicking] = useState(false)
  const { languages, language, headphones, byName, download, problem } = useSyncExternalStore(voice.subscribe, voice.state)
  const chosen = languages.find(({ code }) => code === language)
  if (picking) return <Languages voice={voice} onDone={() => setPicking(false)} />
  return (
    <View style={{ gap: 12 }}>
      <Pressable role="button" aria-label={`Language you speak: ${chosen?.name ?? ''}`} disabled={download !== null} onPress={() => setPicking(true)} style={({ pressed }) => [styles.between, { minHeight: TOUCH, opacity: pressed ? 0.6 : 1 }]}>
        <Words>Language you speak</Words>
        <View style={[styles.row, { gap: 6 }]}><Words strong color="violet">{chosen?.name ?? ''}</Words><Icon name="right" size={18} color="soft" /></View>
      </Pressable>
      <View style={styles.row}>
        <View style={styles.grow}><Words>I use headphones</Words><Words size={14} color="soft">Then you can interrupt Stella by talking. Without them, it would hear itself.</Words></View>
        <Toggle label="I use headphones" on={headphones} onChange={(on) => { void voice.setHeadphones(on) }} />
      </View>
      {chosen?.size === 0 && (
        <View style={styles.row}>
          <View style={styles.grow}><Words>Listen for "Hey Stella"</Words><Words size={14} color="soft">The microphone then stays on while Stella is open, which uses more battery. What it hears stays on this device, and is forgotten unless you call Stella.</Words></View>
          <Toggle label="Listen for Hey Stella" on={byName} onChange={(on) => { void voice.setByName(on) }} />
        </View>
      )}
      {download ? (
        <View style={{ gap: 8 }}>
          <Progress label="Download for voice" done={download.done} total={download.total} />
          <View style={styles.between}><Words size={14} color="soft">{sizeOf(download.done)} of {sizeOf(download.total)}</Words><Button label="Pause" onPress={() => { void voice.stopDownload() }} /></View>
        </View>
      ) : chosen && chosen.size > 0 ? <Button kind="main" icon="download" label={`Download voice (${sizeOf(chosen.size)})`} onPress={() => { void voice.download() }} />
        : <Words size={14} style={{ color: colors.soft }}>Voice is ready in this language. Your voice never leaves this device.</Words>}
      {!!problem && <Callout kind="problem" icon="alert">{problem}</Callout>}
    </View>
  )
}

function Languages({ voice, onDone }: { voice: Voice; onDone(): void }) {
  const { colors } = useLook()
  const { languages, language } = useSyncExternalStore(voice.subscribe, voice.state)
  const [search, setSearch] = useState('')
  const found = languages.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <Sheet title="Language you speak" onClose={onDone}>
      <Field label="Search languages" hideLabel placeholder="Search languages" value={search} onChangeText={setSearch} />
      <FlatList data={found} keyExtractor={({ code }) => code} style={{ height: 380 }} keyboardShouldPersistTaps="handled" ListEmptyComponent={<Words color="soft">No language has this name.</Words>}
        renderItem={({ item: { code, name, size } }) => (
          <Pressable role="radio" aria-label={name} aria-checked={code === language} onPress={() => { void voice.choose(code); onDone() }} android_ripple={{ color: colors.tint }} style={[styles.row, { minHeight: TOUCH, paddingHorizontal: 12, borderRadius: 12 }, code === language && { backgroundColor: colors.tint }]}>
            <Words strong={code === language} color={code === language ? 'violet' : 'ink'} style={styles.grow}>{name}</Words>
            <Words size={14} color="soft">{size > 0 ? sizeOf(size) : 'Ready'}</Words>
          </Pressable>
        )} />
    </Sheet>
  )
}
