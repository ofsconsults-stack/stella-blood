import { memo, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react'
import { Platform, Image, ScrollView, TextInput, useWindowDimensions, View, Pressable } from 'react-native'
import type { Assistant } from '../../../shared/assistant.ts'
import { footnote, IDEAS, textOf, type Chat, type Turn } from '../../../shared/chat.ts'
import { readAttached } from '../../../shared/attach.ts'
import type { AppHost, Learned } from '../../../shared/host.ts'
import { best, modelFiles, sizeOf } from '../../../shared/models/library.ts'
import type { Voice } from '../../../shared/voice/voice.ts'
import { VoiceBar, VoiceSetup } from '../parts/VoiceBar.tsx'
import { providerName } from '../../../shared/models/models.ts'
import { useLook } from '../look.tsx'
import { Markdown } from '../parts/Markdown.tsx'
import { Star } from '../parts/Star.tsx'
import { More, Steps } from '../parts/Steps.tsx'
import { Busy, Button, Callout, Heading, Icon, IconButton, Progress, styles, Words } from '../parts/ui.tsx'
import { Sheet } from '../parts/Sheet.tsx'

interface Props { assistant: Assistant; chat: Chat; host: AppHost; voice: Voice; onModels(): void; onProblem(error: unknown): void }

export function ChatScreen({ assistant, chat, host, voice, onModels, onProblem }: Props) {
  const { phase, problem } = useSyncExternalStore(voice.subscribe, voice.state)
  const [settingUp, setSettingUp] = useState(false)
  const [picking, setPicking] = useState(false)
  const { models } = assistant
  const { colors, scale } = useLook()
  // Then the buttons leave no room for words next to them.
  const narrow = useWindowDimensions().width < 480 * scale
  const { turns, busy, attached } = useSyncExternalStore(chat.subscribe, chat.state)
  const { ready, opening, cloud } = useSyncExternalStore(models.subscribe, models.state)
  const [draft, setDraft] = useState('')
  const [thinkLonger, setThinkLonger] = useState(false)
  const [focused, setFocused] = useState(false)
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const follow = useRef(true)
  const model = models.current()
  const usable = model !== null && !opening
  const link = useRef((url: string) => { void host.openLink(url) }).current
  const undo = useRef((turn: number, learned: Learned) => { chat.undo(turn, learned).catch(onProblem) }).current
  // Another chat starts at its end.
  useEffect(() => { follow.current = true }, [turns.length])

  function send() {
    const question = draft.trim()
    if (!question || !usable || busy) return
    setDraft('')
    follow.current = true
    void chat.send(question, thinkLonger)
  }

  function attach(kind: 'picture' | 'file') {
    setPicking(false)
    host.pickFile!(kind).then(async (file) => {
      if (file) chat.attach(file.picture ? { name: file.name, picture: file.picture } : await readAttached(host, file.name, file.bytes!))
    }).catch(onProblem)
  }

  function talk() {
    setSettingUp(false)
    follow.current = true
    void voice.start()
  }

  const goesTo = (
    <View style={[styles.row, !narrow && styles.grow, { gap: 5, justifyContent: narrow ? 'flex-start' : 'flex-end', paddingHorizontal: 12 }]}>
      <Icon name={phase === 'asleep' ? 'voice' : cloud ? 'cloud' : 'private'} size={15} color="soft" /><Words size={13} color="soft" style={styles.shrink}>{phase === 'asleep' ? 'Say "Hey Stella"' : cloud ? `Sent to ${providerName(cloud.provider)}` : 'Stays on this device'}</Words>
    </View>
  )

  return (
    <View style={styles.grow}>
      <ScrollView ref={scroller} style={styles.grow} contentContainerStyle={{ flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center', padding: 16, gap: 24 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" scrollEventThrottle={64}
        // Stay at the newest text, unless the user scrolled up to read.
        onContentSizeChange={() => { if (follow.current && turns.length > 0) scroller.current?.scrollToEnd({ animated: false }) }}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => { follow.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80 }}>
        {turns.length === 0 ? <Welcome {...{ models, host, onModels, onProblem }} onIdea={(idea) => { setDraft(idea); input.current?.focus() }} />
          : turns.map((turn, i) => <Reply key={turn.id} turn={turn} writing={busy && i === turns.length - 1} onLink={link} onUndo={undo} />)}
      </ScrollView>
      {ready && !model && turns.length > 0 && <View style={{ padding: 16 }}><Button kind="main" label="Choose a model to go on" onPress={onModels} /></View>}
      {!!problem && !settingUp && <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}><Callout kind="problem" icon="alert" action={<IconButton icon="close" name="Close this message" color="problem" onPress={voice.dismiss} />}>{problem}</Callout></View>}
      {phase !== 'off' && phase !== 'asleep' && <View style={{ width: '100%', maxWidth: 792, alignSelf: 'center', paddingHorizontal: 12, paddingBottom: 10 }}><VoiceBar voice={voice} /></View>}
      {model && (phase === 'off' || phase === 'asleep') && (
        <View style={{ width: '100%', maxWidth: 792, alignSelf: 'center', paddingHorizontal: 12, paddingBottom: 10 }}>
          <View style={{ backgroundColor: colors.raised, borderColor: focused ? colors.violet : colors.edge, borderWidth: focused ? 2 : 1, margin: focused ? 0 : 1, borderRadius: 20, padding: 6 }}>
            {attached.map(({ name, picture }) => (
              <View key={name} style={[styles.row, { paddingLeft: 10, borderRadius: 12, marginBottom: 4, backgroundColor: colors.tint }]}>
                {picture ? <Image source={{ uri: picture }} style={{ width: 32, height: 32, borderRadius: 6 }} /> : <Icon name="file" size={18} color="violet" />}
                <Words size={14} numberOfLines={1} style={styles.grow}>{name}</Words><IconButton icon="close" name={`Remove ${name}`} onPress={() => chat.detach(name)} />
              </View>
            ))}
            <TextInput ref={input} multiline value={draft} onChangeText={setDraft} aria-label="Message to Stella" placeholder="Message Stella" placeholderTextColor={colors.soft} selectionColor={colors.violet} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              style={{ color: colors.ink, fontFamily: 'Exo2_400Regular', fontSize: 16 * scale, minHeight: 44, maxHeight: 150, paddingHorizontal: 12, paddingVertical: 10, textAlignVertical: 'center', ...(Platform.OS === 'web' && { outlineWidth: 0 }) }} />
            {narrow && goesTo}
            <View style={styles.row}>
              <IconButton icon="attach" name="Attach a file or a picture" onPress={() => setPicking(true)} />
              {model.canThinkLonger && (
                <Pressable role="switch" aria-label="Think longer" aria-checked={thinkLonger} onPress={() => setThinkLonger(!thinkLonger)} style={[styles.row, { gap: 6, minHeight: 48, paddingHorizontal: 12, borderRadius: 14 }, thinkLonger && { backgroundColor: colors.tint }]}>
                  <Icon name="think" size={18} color={thinkLonger ? 'violet' : 'soft'} /><Words size={14} strong={thinkLonger} color={thinkLonger ? 'violet' : 'soft'}>Think longer</Words>
                </Pressable>
              )}
              {narrow ? <View style={styles.grow} /> : goesTo}
              {busy ? <IconButton icon="stop" name="Stop" color="onViolet" back="violet" onPress={() => { void assistant.stop() }} />
                : !draft.trim() ? <IconButton icon="voice" name="Talk with Stella" color="onViolet" back="violet" disabled={!usable} onPress={() => { if (voice.ready()) talk(); else setSettingUp(true) }} />
                : <IconButton icon="send" name="Send" color="onViolet" back="violet" disabled={!usable} onPress={send} />}
            </View>
          </View>
        </View>
      )}
      {picking && (
        <Sheet scrolls title="Attach" onClose={() => setPicking(false)}>
          <Words color="soft">It goes with every message of this chat until you remove it. Only some cloud models can see pictures.</Words>
          <Button icon="picture" label="Picture" onPress={() => attach('picture')} />
          <Button icon="file" label="PDF or text file" onPress={() => attach('file')} />
        </Sheet>
      )}
      {settingUp && (
        <Sheet title="Talk with Stella" onClose={() => setSettingUp(false)}>
          <Words>Speak, and Stella answers aloud. Listening works on this device, with files that are downloaded once.</Words>
          <VoiceSetup voice={voice} />
          {voice.ready() && <Button kind="main" icon="voice" label="Start talking" onPress={talk} />}
        </Sheet>
      )}
    </View>
  )
}

/** Only the turn that is being written is drawn again. */
const Reply = memo(function Reply({ turn, writing, onLink, onUndo }: { turn: Turn; writing: boolean; onLink(url: string): void; onUndo(turn: number, learned: Learned): void }) {
  const { colors } = useLook()
  const note = footnote(turn)
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignSelf: 'flex-end', maxWidth: '86%', backgroundColor: colors.tint, borderRadius: 18, borderBottomRightRadius: 5, paddingHorizontal: 16, paddingVertical: 10 }}><Words selectable>{turn.question}</Words></View>
      <View testID="reply" aria-busy={writing} style={{ gap: 4 }}>
        {!!turn.thought.trim() && <More title={writing && !turn.answer ? 'Thinking' : 'Thoughts'}><Words size={14} color="soft" selectable>{turn.thought.trim()}</Words></More>}
        {writing && !turn.answer && !turn.thought && <Busy>Reading your message</Busy>}
        <Steps steps={turn.steps} />
        <View testID="answer"><Markdown text={turn.answer} onLink={onLink} /></View>
        {turn.learned.map((learned) => (
          <View key={learned.memory.id} style={styles.row}><Words size={14} color="soft" style={styles.shrink}>Saved to memory: "{learned.memory.text}"</Words><Button kind="quiet" label="Undo" onPress={() => onUndo(turn.id, learned)} /></View>
        ))}
        {!!turn.error && <Callout kind="problem" icon="alert">{turn.error} Send your message again to retry.</Callout>}
        {!writing && !!note && <Words testID="footnote" size={13} color="soft" style={{ marginTop: 6 }}>{note}</Words>}
      </View>
    </View>
  )
})

function Welcome({ models, host, onModels, onIdea, onProblem }: { models: Assistant['models']; host: AppHost; onModels(): void; onIdea(idea: string): void; onProblem(error: unknown): void }) {
  const { ready, opening, memory, downloads } = useSyncExternalStore(models.subscribe, models.state)
  const [starting, setStarting] = useState(false)
  const running = Object.values(downloads).find(({ state }) => state === 'running')
  const model = models.current()
  const pick = best(memory)
  function get() {
    setStarting(true)
    modelFiles(host, pick.repo).then((files) => {
      const file = files.find(({ name }) => name === pick.file)
      if (!file) throw new Error('This model has moved. Search for another one on the Models page.')
      void models.download(file)
    }).catch((error) => onProblem(textOf(error))).finally(() => setStarting(false))
  }
  const center = { textAlign: 'center' } as const
  return (
    <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
      <Star size={88} working={!ready || opening !== ''} />
      {(!ready || !!opening) && <Words role="status" color="soft" style={center}>{opening ? 'Opening the model. The first time can take a minute.' : 'Starting'}</Words>}
      {ready && !opening && model && (
        <>
          <Heading center>What can I do for you?</Heading>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, maxWidth: 640 }}>{IDEAS.map((idea) => <Button key={idea} label={idea.trim()} onPress={() => onIdea(idea)} />)}</View>
        </>
      )}
      {ready && !opening && !model && (running ? (
        <>
          <Heading center>Getting your model</Heading>
          <View style={{ width: '100%', maxWidth: 340 }}><Progress label="Download of your model" done={running.done} total={running.total} /></View>
          <Words color="soft" style={center}>{sizeOf(running.done)} of {sizeOf(running.total)}. Keep Stella open while it loads.</Words>
        </>
      ) : (
        <>
          <Heading center>Choose a model to start</Heading>
          <Words color="soft" style={[center, { maxWidth: 460 }]}>A model writes Stella's answers. On this device it is free and private, and it works without internet once it is downloaded.</Words>
          <Button kind="main" icon="download" label={starting ? 'Starting…' : `Download ${pick.name} (${sizeOf(pick.size)})`} disabled={starting || memory === 0} onPress={get} />
          <Button icon="models" label="See all models" onPress={onModels} />
        </>
      ))}
    </View>
  )
}
