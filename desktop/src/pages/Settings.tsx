import { useEffect, useState } from 'react'
import { findUpdate, PARTS, VERSION, type Update } from '../../../shared/about.ts'
import type { Appearance } from '../../../shared/design/theme.ts'
import { sizeOf } from '../../../shared/models/library.ts'
import type { Assistant } from '../../../shared/assistant.ts'
import { Choice, Page } from '../parts/controls.tsx'
import type { Host } from '../host.ts'
import type { Look } from '../look.ts'
import type { Voice } from '../../../shared/voice/voice.ts'
import { Confirm } from '../parts/controls.tsx'
import { VoiceSetup } from '../parts/VoiceBar.tsx'

export function SettingsPage({ assistant, host, look, voice, onLook, onProblem }: { assistant: Assistant; host: Host; look: Look; voice: Voice; onLook(look: Look): void; onProblem(error: unknown): void }) {
  const [files, setFiles] = useState<number | null>(null)
  useEffect(() => { host.files().then((all) => setFiles(all.length), onProblem) }, [host])
  const { local } = assistant.models.state()
  const own = local.filter((model) => model.own)
  return (
    <Page title="Settings" about="How Stella looks, and what it keeps on this device.">
      <section aria-label="Look">
        <h3>Look</h3>
        <div className="setting"><span>Colors</span><Choice<Appearance> label="Colors" value={look.appearance} onChange={(appearance) => onLook({ ...look, appearance })}
          options={[{ value: 'system', name: 'System', icon: 'system' }, { value: 'light', name: 'Light', icon: 'light' }, { value: 'dark', name: 'Dark', icon: 'dark' }]} /></div>
        <div className="setting"><span>Text size</span><Choice<Look['text']> label="Text size" value={look.text} onChange={(text) => onLook({ ...look, text })}
          options={[{ value: 'normal', name: 'Normal' }, { value: 'large', name: 'Large' }, { value: 'largest', name: 'Largest' }]} /></div>
      </section>
      <section aria-label="Voice">
        <h3>Voice</h3>
        <VoiceSetup voice={voice} />
        {voice.ready() && <Confirm name="the files for voice" onYes={() => { voice.remove().catch(onProblem) }} />}
      </section>
      <section aria-label="On this device">
        <h3>On this device</h3>
        <dl className="facts">
          <div><dt>Chats and memories</dt><dd>Kept in a database that only Stella uses</dd></div>
          <div><dt>Models</dt><dd>{own.length === 0 ? 'None' : `${own.length}, ${sizeOf(own.reduce((sum, model) => sum + model.size, 0))}`}</dd></div>
          <div><dt>Files that skills can use</dt><dd>{files ?? '…'} in the folder Documents/Stella</dd></div>
          <div><dt>Keys</dt><dd>In the key store of this computer</dd></div>
        </dl>
        <p className="hint">Stella has no account and no server of its own. It goes online only for downloads, for skills that need it, and for the providers and servers that you add.</p>
      </section>
      <section aria-label="About">
        <h3>About</h3>
        <About host={host} />
      </section>
    </Page>
  )
}

function About({ host }: { host: Host }) {
  const [update, setUpdate] = useState<Update | null>(null)
  const [busy, setBusy] = useState(false)
  const [libraries, setLibraries] = useState<Record<string, string[]> | null>(null)
  async function check() {
    setBusy(true)
    setUpdate(await findUpdate(host).catch((error: unknown) => ({ text: error instanceof Error ? error.message : String(error) })))
    setBusy(false)
  }
  return (
    <>
      <div className="setting">
        <span>Stella {VERSION}<br /><span className="hint" role="status">{update?.text ?? 'Stella looks for a new version only when you ask.'}</span></span>
        {update?.page ? <button type="button" className="main-action fit" onClick={() => void host.openLink(update.page!)}>Open download page</button>
          : <button type="button" className="secondary" disabled={busy} onClick={() => void check()}>{busy ? 'Looking…' : 'Check for updates'}</button>}
      </div>
      <details onToggle={(event) => { if (event.currentTarget.open) void import('../../../shared/licences.json').then((file) => setLibraries(file.default)) }}>
        <summary>Licences</summary>
        <ul className="licences">
          {PARTS.map(([part, licence]) => <li key={part}>{part}: {licence}</li>)}
          {libraries && Object.entries(libraries).map(([licence, names]) => <li key={licence}><strong>{licence}</strong><br />{names.join(', ')}</li>)}
        </ul>
      </details>
    </>
  )
}
