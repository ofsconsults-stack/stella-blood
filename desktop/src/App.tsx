import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react'
import { Assistant } from '../../shared/assistant.ts'
import { Chat, textOf } from '../../shared/chat.ts'
import { providerName } from '../../shared/models/models.ts'
import { Link } from '../../shared/link/link.ts'
import { Voice } from '../../shared/voice/voice.ts'
import { skills } from '../../skills/index.desktop.ts'
import { attachFile } from './attach.ts'
import type { Host } from './host.ts'
import { saveLook, savedLook } from './look.ts'
import { AgentsPage } from './pages/Agents.tsx'
import { Turns } from './pages/Chat.tsx'
import { DevicesPage } from './pages/Devices.tsx'
import { HubPage } from './pages/Hub.tsx'
import { MemoryPage } from './pages/Memory.tsx'
import { ModelsPage } from './pages/Models.tsx'
import { SettingsPage } from './pages/Settings.tsx'
import { SkillsPage } from './pages/Skills.tsx'
import { Welcome } from './pages/Welcome.tsx'
import { ApprovalBar } from './parts/ApprovalBar.tsx'
import { Icon, IconButton } from './parts/Icon.tsx'
import { ModelPicker } from './parts/ModelPicker.tsx'
import { Sidebar, type Page } from './parts/Sidebar.tsx'
import { Star, type Mood } from './parts/Star.tsx'
import { Sheet } from './parts/controls.tsx'
import { VoiceBar, VoiceSetup } from './parts/VoiceBar.tsx'

export function App({ host }: { host: Host }) {
  const [assistant] = useState(() => new Assistant(host, skills))
  const [chat] = useState(() => new Chat(assistant, host))
  const [voice] = useState(() => new Voice(assistant, chat, host))
  const [link] = useState(() => new Link(assistant, chat, host))
  const { memories } = useSyncExternalStore(link.subscribe, link.state)
  const { phase, problem: voiceProblem } = useSyncExternalStore(voice.subscribe, voice.state)
  const [settingUp, setSettingUp] = useState(false)
  const { id: chatId, turns, busy, version, attached } = useSyncExternalStore(chat.subscribe, chat.state)
  const { models } = assistant
  const { ready, opening, cloud, problem } = useSyncExternalStore(models.subscribe, models.state)
  const model = models.current()
  const [look, setLook] = useState(savedLook)
  const [page, setPage] = useState<Page>('chat')
  const [menu, setMenu] = useState(false)
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState('')
  const [thinkLonger, setThinkLonger] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLElement>(null)
  const follow = useRef(true)
  const started = useRef(false)
  const usable = model !== null && opening === ''
  const onProblem = (error: unknown) => setNotice(textOf(error))

  useEffect(() => {
    // Strict mode runs effects twice in development.
    if (started.current) return
    started.current = true
    assistant.load().catch(onProblem).then(() => link.load()).catch(onProblem)
    voice.load().catch(onProblem)
  })

  // Agents that repeat, and skills that work in the background. They only run while Stella is open.
  useEffect(() => {
    const timer = setInterval(() => { assistant.tick().catch(onProblem) }, 30_000)
    return () => clearInterval(timer)
  }, [assistant])

  useEffect(() => {
    if (usable && !busy && page === 'chat') input.current?.focus()
  }, [usable, busy, chatId, page])

  // A new page starts at its top, the chat at its end.
  useLayoutEffect(() => {
    follow.current = true
    if (page !== 'chat') scroller.current?.scrollTo({ top: 0 })
  }, [page])

  function go(to: Page) {
    setPage(to)
    setMenu(false)
  }

  function newChat() {
    chat.clear()
    go('chat')
  }

  async function openChat(id: number) {
    setNotice('')
    try {
      await chat.open(id)
      follow.current = true
      go('chat')
    } catch (error) {
      onProblem(error)
    }
  }

  function send(event?: FormEvent) {
    event?.preventDefault()
    const question = draft.trim()
    if (!question || !usable || busy) return
    setDraft('')
    follow.current = true
    void chat.send(question, thinkLonger)
  }

  function attach(files: Iterable<File>) {
    for (const file of files) attachFile(host, file).then(chat.attach, onProblem)
  }

  function talk() {
    setSettingUp(false)
    follow.current = true
    void voice.start()
  }

  function onKeyDown(event: KeyboardEvent) {
    // While an accented or Asian character is being composed, Enter only confirms it.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) send(event as unknown as FormEvent)
  }

  const last = turns.at(-1)
  const mood: Mood = !ready || opening ? 'loading' : !busy ? 'idle' : last?.answer ? 'writing' : 'thinking'
  const shown = notice || problem || (settingUp ? '' : voiceProblem)

  return (
    <div className="app" data-menu={menu} onKeyDown={(event) => { if (event.key === 'Escape') { if (menu) setMenu(false); else if (busy) void assistant.stop() } }}>
      <Sidebar
        host={host} current={chatId} version={version} busy={busy} mood={mood} page={page} agents={assistant.agents}
        onOpen={(id) => void openChat(id)} onNew={newChat} onPage={go}
        onDeleted={(id) => { if (id === chatId) newChat() }} onProblem={onProblem}
      />
      <div className="backdrop" onClick={() => setMenu(false)} />
      <header>
        <IconButton icon="menu" label="Menu" className="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} />
        {(ready || opening) && <ModelPicker models={models} disabled={busy} onManage={() => go('models')} onProblem={onProblem} />}
        <IconButton icon="newChat" label="New chat" className="menu" disabled={busy} onClick={newChat} />
      </header>

      <main ref={scroller} tabIndex={-1} onScroll={({ currentTarget: el }) => { follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {shown && (
          <div role="alert" className="callout problem notice">
            <Icon name="alert" /><span className="grow">{shown}</span>
            <IconButton icon="close" label="Close this message" onClick={() => { setNotice(''); models.dismiss(); voice.dismiss() }} />
          </div>
        )}
        {page === 'models' ? <ModelsPage {...{ assistant, host, onProblem }} />
          : page === 'skills' ? <SkillsPage {...{ assistant, host, onProblem }} />
          : page === 'hub' ? <HubPage hub={assistant.hub} onProblem={onProblem} />
          : page === 'agents' ? <AgentsPage {...{ assistant, link, onProblem }} ready={usable} />
          : page === 'memory' ? <MemoryPage key={memories} host={host} />
          : page === 'devices' ? <DevicesPage {...{ link, host }} />
          : page === 'settings' ? <SettingsPage {...{ assistant, host, look, voice, onProblem }} onLook={(changed) => { setLook(changed); saveLook(changed) }} />
          : turns.length === 0 ? <Welcome {...{ models, host, mood, onProblem }} onModels={() => go('models')} onSuggest={(words) => { setDraft(words); input.current?.focus() }} />
          : <Turns {...{ turns, busy, scroller, follow }} onLink={(url) => void host.openLink(url)} onUndo={(turn, learned) => { chat.undo(turn, learned).catch(onProblem) }} />}
      </main>
      <p className="hidden" role="status">{busy ? 'Stella is replying' : last?.done ? 'Stella has replied' : ''}</p>

      {/* On every page, because an agent may ask while the user is elsewhere. */}
      <div className="bottom">
        <ApprovalBar assistant={assistant} onProblem={onProblem} />
        {page === 'chat' && ready && !model && turns.length > 0 && <button type="button" className="main-action choose" onClick={() => go('models')}>Choose a model to go on</button>}
        {phase !== 'off' && phase !== 'asleep' && <VoiceBar voice={voice} />}
        {page === 'chat' && model && (phase === 'off' || phase === 'asleep') && (
          <form className="composer" onSubmit={send} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); attach(event.dataTransfer.files) }}>
            {attached.length > 0 && (
              <ul className="attached" aria-label="Attached files">
                {attached.map(({ name, picture }) => (
                  <li key={name}>{picture ? <img src={picture} alt="" /> : <Icon name="file" size={18} />}<span title={name}>{name}</span><IconButton icon="close" label={`Remove ${name}`} type="button" onClick={() => chat.detach(name)} /></li>
                ))}
              </ul>
            )}
            <textarea ref={input} onPaste={(event) => { if (event.clipboardData.files.length > 0) { event.preventDefault(); attach(event.clipboardData.files) } }} rows={1} value={draft} aria-label="Message to Stella" placeholder="Message Stella" onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} />
            <div className="composer-foot">
              <input ref={picker} type="file" multiple hidden aria-label="Files to attach" onChange={(event) => { attach(event.target.files ?? []); event.target.value = '' }} />
              <IconButton icon="attach" label="Attach a file or a picture" type="button" onClick={() => picker.current?.click()} />
              {model.canThinkLonger && (
                <label className="think" title="Better answers for hard questions, but slower"><input type="checkbox" className="hidden" checked={thinkLonger} onChange={(event) => setThinkLonger(event.target.checked)} /><Icon name="think" size={18} />Think longer</label>
              )}
              {phase === 'asleep' && <p className="where-it-goes calls"><Icon name="voice" size={16} />Say "Hey Stella"</p>}
              <p className="where-it-goes">{cloud ? <><Icon name="cloud" size={16} />This chat is sent to {providerName(cloud.provider)}</> : <><Icon name="private" size={16} />Stays on this device</>}</p>
              {busy
                ? <IconButton icon="stop" label="Stop" className="main-action" onClick={() => void assistant.stop()} />
                : !draft.trim()
                ? <IconButton icon="voice" label="Talk with Stella" className="main-action" disabled={!usable} onClick={() => (voice.ready() ? talk() : setSettingUp(true))} />
                : <button type="submit" className="icon-button main-action" aria-label="Send" title="Send" disabled={!usable}><Icon name="send" /></button>}
            </div>
          </form>
        )}
      </div>
      {settingUp && (
        <Sheet title="Talk with Stella" onClose={() => setSettingUp(false)}>
          <p>Speak, and Stella answers aloud. Listening works on this device, with files that are downloaded once.</p>
          <VoiceSetup voice={voice} />
          {voice.ready() && <button type="button" className="main-action fit" onClick={talk}><Icon name="voice" size={18} />Start talking</button>}
        </Sheet>
      )}
    </div>
  )
}
