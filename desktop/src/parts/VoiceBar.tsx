import { useSyncExternalStore } from 'react'
import { sizeOf } from '../../../shared/models/library.ts'
import type { Voice, VoiceState } from '../../../shared/voice/voice.ts'
import { Progress, Switch } from './controls.tsx'
import { Icon } from './Icon.tsx'
import { Star, type Mood } from './Star.tsx'

const SAYS: Record<VoiceState['phase'], string> = { off: '', asleep: '', starting: 'Getting ready', waiting: 'Say something', hearing: 'Listening', thinking: 'Thinking', speaking: 'Speaking' }
const MOODS: Record<VoiceState['phase'], Mood> = { off: 'idle', asleep: 'idle', starting: 'loading', waiting: 'idle', hearing: 'idle', thinking: 'thinking', speaking: 'writing' }

/** Takes the place of the message box during a conversation by voice. */
export function VoiceBar({ voice }: { voice: Voice }) {
  const { phase, words } = useSyncExternalStore(voice.subscribe, voice.state)
  return (
    <section className="voice-bar" aria-label="Voice chat" data-phase={phase}>
      <Star mood={MOODS[phase]} size={40} />
      <div className="voice-text"><p role="status"><strong>{SAYS[phase]}</strong></p>{words && <p className="voice-words">{words}</p>}</div>
      {(phase === 'thinking' || phase === 'speaking') && <button type="button" className="secondary" onClick={voice.skip}>Skip</button>}
      <button type="button" className="main-action" onClick={() => void voice.stop()}>End</button>
    </section>
  )
}

/** The language, its files and how to talk. In Settings, and before the first voice chat. */
export function VoiceSetup({ voice }: { voice: Voice }) {
  const { languages, language, headphones, byName, download, problem } = useSyncExternalStore(voice.subscribe, voice.state)
  const size = languages.find(({ code }) => code === language)?.size ?? 0
  return (
    <>
      <div className="setting">
        <label htmlFor="voice-language">Language you speak</label>
        <select id="voice-language" value={language} disabled={download !== null} onChange={(event) => void voice.choose(event.target.value)}>
          {languages.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>
      <div className="setting">
        <span>I use headphones<small>Then you can interrupt Stella by talking. Without them, it would hear itself.</small></span>
        <Switch label="I use headphones" checked={headphones} onChange={(on) => void voice.setHeadphones(on)} />
      </div>
      {size === 0 && (
        <div className="setting">
          <span>Listen for "Hey Stella"<small>The microphone then stays on while Stella is open. What it hears stays on this device, and is forgotten unless you call Stella.</small></span>
          <Switch label="Listen for Hey Stella" checked={byName} onChange={(on) => void voice.setByName(on)} />
        </div>
      )}
      {download ? (
        <div className="voice-files">
          <Progress label="Download for voice" done={download.done} total={download.total} />
          <span className="grow">{sizeOf(download.done)} of {sizeOf(download.total)}</span>
          <button type="button" className="secondary" onClick={() => void voice.stopDownload()}>Pause</button>
        </div>
      ) : size > 0 ? (
        <button type="button" className="main-action fit" onClick={() => void voice.download()}><Icon name="download" size={18} />Download voice ({sizeOf(size)})</button>
      ) : <p className="hint">Voice is ready in this language. Your voice never leaves this device.</p>}
      {problem && <p role="alert" className="callout problem"><Icon name="alert" /><span>{problem}</span></p>}
    </>
  )
}
