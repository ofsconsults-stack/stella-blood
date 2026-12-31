import { useEffect, useState, useSyncExternalStore } from 'react'
import { BackHandler, Keyboard, KeyboardAvoidingView, Pressable, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Assistant } from '../../shared/assistant.ts'
import { Chat, textOf } from '../../shared/chat.ts'
import { Link } from '../../shared/link/link.ts'
import { Voice } from '../../shared/voice/voice.ts'
import type { IconName } from '../../shared/design/icons.ts'
import type { AppHost } from '../../shared/host.ts'
import { skills } from '../../skills/index.mobile.ts'
import { useLook } from './look.tsx'
import { Approval } from './parts/Approval.tsx'
import { ModelPicker } from './parts/ModelPicker.tsx'
import { Star } from './parts/Star.tsx'
import { Callout, Icon, IconButton, Page, styles, Words } from './parts/ui.tsx'
import { Sheet, Sheets, useSheetOpen } from './parts/Sheet.tsx'
import { AgentsScreen } from './screens/Agents.tsx'
import { ChatScreen } from './screens/Chat.tsx'
import { Chats } from './screens/Chats.tsx'
import { DevicesScreen } from './screens/Devices.tsx'
import { HubScreen } from './screens/Hub.tsx'
import { MemoryScreen } from './screens/Memory.tsx'
import { ModelsScreen } from './screens/Models.tsx'
import { SettingsScreen } from './screens/Settings.tsx'
import { SkillsScreen } from './screens/Skills.tsx'

type Screen = 'chat' | 'agents' | 'skills' | 'models' | 'more' | 'hub' | 'memory' | 'devices' | 'settings'
const TABS: { screen: Screen; name: string; icon: IconName }[] = [
  { screen: 'chat', name: 'Chat', icon: 'chat' }, { screen: 'agents', name: 'Agents', icon: 'agents' }, { screen: 'skills', name: 'Skills', icon: 'skills' },
  { screen: 'models', name: 'Models', icon: 'models' }, { screen: 'more', name: 'More', icon: 'more' },
]
const MORE: { screen: Screen; name: string; icon: IconName; about: string }[] = [
  { screen: 'hub', name: 'Hub', icon: 'hub', about: 'Servers and plugins' }, { screen: 'memory', name: 'Memory', icon: 'memory', about: 'What Stella knows about you' },
  { screen: 'devices', name: 'Devices', icon: 'devices', about: 'Your other phones and computers' },
  { screen: 'settings', name: 'Settings', icon: 'settings', about: 'Colors, text size and storage' },
]
const tabOf = (screen: Screen): Screen => (MORE.some((entry) => entry.screen === screen) ? 'more' : screen)

export function App({ host }: { host: AppHost }) {
  const [assistant] = useState(() => new Assistant(host, skills))
  const [chat] = useState(() => new Chat(assistant, host))
  const [voice] = useState(() => new Voice(assistant, chat, host))
  const [link] = useState(() => new Link(assistant, chat, host))
  const { memories } = useSyncExternalStore(link.subscribe, link.state)
  const { models, agents } = assistant
  const { busy } = useSyncExternalStore(chat.subscribe, chat.state)
  const { opening, problem, ready } = useSyncExternalStore(models.subscribe, models.state)
  const active = useSyncExternalStore(agents.subscribe, agents.list).filter(({ status }) => status === 'waiting' || status === 'working').length
  const { colors } = useLook()
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [screen, setScreen] = useState<Screen>('chat')
  const [chats, setChats] = useState(false)
  const [notice, setNotice] = useState('')
  const sheet = useSheetOpen()
  const [typing, setTyping] = useState(false)
  const usable = models.current() !== null && opening === ''
  const onProblem = (error: unknown) => setNotice(textOf(error))
  const rail = width >= 720
  const wide = width >= 1000

  useEffect(() => { assistant.load().catch(onProblem).then(() => link.load()).catch(onProblem); voice.load().catch(onProblem) }, [assistant, voice, link])
  // Agents that repeat, and skills that work in the background. They only run while Stella is open.
  useEffect(() => {
    const timer = setInterval(() => { assistant.tick().catch(onProblem) }, 30_000)
    return () => clearInterval(timer)
  }, [assistant])
  // The tabs would only take room from what the user writes about.
  useEffect(() => {
    const listeners = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))]
    return () => { for (const listener of listeners) listener.remove() }
  }, [])
  // Back leads to More from its pages, then to the chat, and then out of the app.
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'chat') return false
      setScreen(tabOf(screen) === 'more' && screen !== 'more' ? 'more' : 'chat')
      return true
    })
    return () => listener.remove()
  }, [screen])

  const back = () => setScreen('more')
  const newChat = () => { chat.clear(); setScreen('chat'); setChats(false) }
  const tabs = TABS.map(({ screen: to, name, icon }) => {
    const on = tabOf(screen) === to
    return (
      <Pressable key={to} role="tab" aria-label={to === 'agents' && active ? `${name}, ${active} active` : name} aria-selected={on} onPress={() => setScreen(to)} android_ripple={{ color: colors.tint, borderless: true }}
        style={{ minHeight: 56, minWidth: 60, flex: rail ? undefined : 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
        <View style={{ paddingHorizontal: 16, paddingVertical: 3, borderRadius: 16, backgroundColor: on ? colors.tint : 'transparent' }}>
          <Icon name={icon} color={on ? 'violet' : 'soft'} />
          {to === 'agents' && active > 0 && <View style={{ position: 'absolute', top: 2, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.violet }} />}
        </View>
        <Words size={12} strong={on} color={on ? 'violet' : 'soft'}>{name}</Words>
      </Pressable>
    )
  })
  const shown = notice || problem

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.ground }}><View style={{ flex: 1 }}>
      {/* What lies behind a sheet can't be used, also not with a screen reader. */}
      <View aria-hidden={sheet} style={{ flex: 1, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {rail && <View role="tablist" style={{ width: 88, paddingTop: 10, gap: 4, alignItems: 'center', backgroundColor: colors.sunken, borderRightWidth: 1, borderRightColor: colors.line }}><TallStar />{tabs}</View>}
          {wide && screen === 'chat' && <View style={{ width: 290, padding: 12, borderRightWidth: 1, borderRightColor: colors.line }}><Chats chat={chat} host={host} onOpen={() => {}} onProblem={onProblem} /></View>}
          <View style={styles.grow}>
            {screen === 'chat' && (
              <View style={[styles.row, { minHeight: 56, paddingHorizontal: 6, justifyContent: 'space-between', gap: 4 }]}>
                {wide ? <View /> : <IconButton icon="menu" name="Chats" onPress={() => setChats(true)} />}
                {(ready || opening) ? <ModelPicker models={models} disabled={busy} onManage={() => setScreen('models')} onProblem={onProblem} /> : <View />}
                <IconButton icon="newChat" name="New chat" disabled={busy} onPress={newChat} />
              </View>
            )}
            {!!shown && <View style={{ padding: 10 }}><Callout kind="problem" icon="alert" action={<IconButton icon="close" name="Close this message" color="problem" onPress={() => { setNotice(''); models.dismiss() }} />}>{shown}</Callout></View>}
            {/* The chat stays, so that a draft and the place in a long reply are kept. */}
            <View style={screen === 'chat' ? styles.grow : { display: 'none' }}><ChatScreen {...{ assistant, chat, host, voice, onProblem }} onModels={() => setScreen('models')} /></View>
            {screen === 'models' && <ModelsScreen {...{ models, host, onProblem }} />}
            {screen === 'skills' && <SkillsScreen {...{ assistant, host, onProblem }} />}
            {screen === 'agents' && <AgentsScreen {...{ assistant, link, onProblem }} ready={usable} />}
            {screen === 'hub' && <HubScreen hub={assistant.hub} onBack={back} onProblem={onProblem} />}
            {screen === 'memory' && <MemoryScreen key={memories} host={host} onBack={back} />}
            {screen === 'devices' && <DevicesScreen {...{ link, host }} onBack={back} />}
            {screen === 'settings' && <SettingsScreen {...{ assistant, host, voice, onProblem }} onBack={back} />}
            {screen === 'more' && (
              <Page title="More" about="Everything else in Stella.">
                <View style={{ gap: 10 }}>{MORE.map(({ screen: to, name, icon, about }) => (
                  <Pressable key={to} role="button" aria-label={name} onPress={() => setScreen(to)} android_ripple={{ color: colors.tint }} style={({ pressed }) => [styles.card, styles.row, { gap: 16, backgroundColor: colors.raised, borderColor: colors.line, opacity: pressed ? 0.75 : 1 }]}>
                    <Icon name={icon} color="violet" /><View style={styles.grow}><Words strong>{name}</Words><Words size={14} color="soft">{about}</Words></View><Icon name="right" size={18} color="soft" />
                  </Pressable>
                ))}</View>
              </Page>
            )}
            <Approval assistant={assistant} onProblem={onProblem} />
          </View>
        </View>
        {rail ? <View style={{ height: insets.bottom }} /> : !typing && <View role="tablist" style={{ flexDirection: 'row', paddingBottom: insets.bottom, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.ground }}>{tabs}</View>}
      </View>
      {chats && <Sheet title="Chats" onClose={() => setChats(false)}><Chats chat={chat} host={host} onOpen={() => { setScreen('chat'); setChats(false) }} onProblem={onProblem} /></Sheet>}
      <Sheets />
    </View></KeyboardAvoidingView>
  )
}

/** Only where the rail has room for it. */
function TallStar() {
  return useWindowDimensions().height >= 480 ? <View style={{ paddingVertical: 10 }}><Star size={34} /></View> : null
}
