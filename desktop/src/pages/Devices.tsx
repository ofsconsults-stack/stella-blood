import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { SHARE, type LinkedDevice } from '../../../shared/host.ts'
import type { Link } from '../../../shared/link/link.ts'
import type { Host } from '../host.ts'
import { Confirm, Page, Sheet, Switch } from '../parts/controls.tsx'
import { Badge, Icon } from '../parts/Icon.tsx'

const KINDS: [keyof typeof SHARE, string][] = [['memory', 'Memory'], ['chats', 'Chats'], ['tasks', 'Tasks for agents'], ['files', 'Files and texts']]

export function DevicesPage({ link, host }: { link: Link; host: Host }) {
  const { on, name, devices, received, problem, news } = useSyncExternalStore(link.subscribe, link.state)
  const [sending, setSending] = useState<LinkedDevice | null>(null)
  return (
    <Page title="Devices" about="Link your own computers and phones. They keep the same memory and chats, and can work for each other. They talk directly, encrypted, and without a server.">
      <div className="card">
        <div className="setting"><span><strong>Device link</strong><br /><span className="hint">Your linked devices can reach this one while Stella is open. Both must be in the same network.</span></span><Switch label="Device link" checked={on} onChange={(wanted) => void (wanted ? link.turnOn() : link.turnOff())} /></div>
        <NameField key={name} name={name} onSave={(changed) => void link.rename(changed)} />
      </div>
      {problem && <p role="alert" className="callout problem"><Icon name="alert" />{problem}</p>}
      {news && <p role="status" className="callout"><Icon name="check" />{news}</p>}
      {on && <section aria-label="Link a device"><h3>Link a device</h3><div className="grid"><ShowCode link={link} /><EnterCode link={link} /></div></section>}
      {devices.length > 0 && (
        <section aria-label="Linked devices">
          <div className="section-head"><h3>Linked devices</h3>{on && <button type="button" className="quiet" onClick={() => void link.sync()}><Icon name="refresh" size={18} />Update now</button>}</div>
          <ul className="grid">{devices.map((device) => (
            <li key={device.id} className="card" aria-label={device.name}>
              <div className="card-head"><strong>{device.name}</strong><Badge kind={device.online ? 'good' : 'plain'}>{device.online ? 'Connected' : 'Not reachable'}</Badge></div>
              {KINDS.map(([kind, label]) => (
                <div key={kind} className="setting slim">
                  <span>{label}{(device.share & SHARE[kind]) > 0 && (device.theirs & SHARE[kind]) === 0 && <><br /><span className="hint">Switched off on {device.name}</span></>}</span>
                  <Switch label={`Share with ${device.name}: ${label}`} checked={(device.share & SHARE[kind]) > 0} onChange={(yes) => void link.share(device.id, yes ? device.share | SHARE[kind] : device.share & ~SHARE[kind])} />
                </div>
              ))}
              <div className="actions">
                <button type="button" className="secondary" disabled={!device.online || (device.share & device.theirs & SHARE.files) === 0} onClick={() => setSending(device)}><Icon name="send" size={18} />Send</button>
                <Confirm name={device.name} action="Unlink" yes="Unlink now" icon="unload" onYes={() => void link.unlink(device.id)} />
              </div>
            </li>
          ))}</ul>
          <p className="hint">Keys and passwords never leave a device. After unlinking, a device keeps what it has already copied.</p>
        </section>
      )}
      {received.length > 0 && (
        <section aria-label="Received">
          <div className="section-head"><h3>Received</h3><button type="button" className="quiet" onClick={() => void link.clearReceived()}>Clear list</button></div>
          <ul className="stack">{received.map(({ from, when, text, path }) => (
            <li key={when} className="card row-card">
              <span className="grow">{text ?? path}<br /><span className="hint">{from}, {new Date(when).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}{path && ', in Stella\'s folder'}</span></span>
              {text && <button type="button" className="quiet" onClick={() => void navigator.clipboard.writeText(text)}><Icon name="copy" size={18} />Copy</button>}
            </li>
          ))}</ul>
        </section>
      )}
      {sending && <SendSheet device={sending} link={link} host={host} onClose={() => setSending(null)} />}
    </Page>
  )
}

function NameField({ name, onSave }: { name: string; onSave(name: string): void }) {
  const [draft, setDraft] = useState(name)
  return (
    <form className="setting" onSubmit={(event) => { event.preventDefault(); onSave(draft) }}>
      <label htmlFor="device-name">Name of this device</label>
      <span className="inline"><input id="device-name" value={draft} maxLength={40} onChange={(event) => setDraft(event.target.value)} />{draft.trim() !== name && <button type="submit" className="secondary" disabled={!draft.trim()}>Save</button>}</span>
    </form>
  )
}

function ShowCode({ link }: { link: Link }) {
  const { code, address } = useSyncExternalStore(link.subscribe, link.state)
  const [, setNow] = useState(0)
  useEffect(() => {
    if (!code) return
    const timer = setInterval(() => (Date.now() > code.until ? void link.hideCode() : setNow(Date.now())), 1000)
    return () => clearInterval(timer)
  }, [code, link])
  const left = code ? Math.max(0, Math.round((code.until - Date.now()) / 1000)) : 0
  return (
    <div className="card">
      <strong>Show a code here</strong>
      {code ? (
        <>
          <output className="code" aria-label="Code">{code.text}</output>
          <p>Enter it on the other device within {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}. It works once.</p>
          {address && <p>If this device isn't found, also enter its address: <span className="address">{address}</span></p>}
          <div className="actions"><button type="button" className="quiet" onClick={() => void link.hideCode()}>Cancel</button></div>
        </>
      ) : (
        <>
          <p>Then enter it in Stella on your other device, under Devices.</p>
          <div className="card-foot"><button type="button" className="main-action" onClick={() => void link.showCode()}>Show code</button></div>
        </>
      )}
    </div>
  )
}

function EnterCode({ link }: { link: Link }) {
  const { joining } = useSyncExternalStore(link.subscribe, link.state)
  const [code, setCode] = useState('')
  const [address, setAddress] = useState('')
  async function join(event: FormEvent) {
    event.preventDefault()
    if (await link.join(code, address)) { setCode(''); setAddress('') }
  }
  return (
    <form className="card" onSubmit={(event) => void join(event)}>
      <strong>Enter a code from another device</strong>
      <label className="field">Code<input value={code} onChange={(event) => setCode(event.target.value)} placeholder="ABCDE-12345" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={14} /></label>
      <details><summary>The device isn't found?</summary><label className="field">Its address<input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="192.168.1.20" autoComplete="off" spellCheck={false} /></label></details>
      <div className="card-foot"><button type="submit" className="main-action" disabled={code.replace(/\W/g, '').length < 10 || joining}>{joining ? 'Linking…' : 'Link device'}</button></div>
    </form>
  )
}

function SendSheet({ device, link, host, onClose }: { device: LinkedDevice; link: Link; host: Host; onClose(): void }) {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<{ path: string; size: number }[]>([])
  const [busy, setBusy] = useState(false)
  const { problem } = useSyncExternalStore(link.subscribe, link.state)
  useEffect(() => { host.files().then(setFiles, () => {}) }, [host])
  async function send(work: Promise<boolean>) {
    setBusy(true)
    if (await work) onClose()
    setBusy(false)
  }
  return (
    <Sheet title={`Send to ${device.name}`} onClose={onClose}>
      <form className="fields" onSubmit={(event) => { event.preventDefault(); void send(link.sendText(device.id, text)) }}>
        <label>Text or link<textarea rows={3} value={text} onChange={(event) => setText(event.target.value)} /></label>
        <button type="submit" className="main-action fit" disabled={!text.trim() || busy}>Send text</button>
      </form>
      {problem && <p role="alert" className="callout problem">{problem}</p>}
      <h3>Files in Stella's folder</h3>
      {files.length === 0 ? <p className="hint">There are none yet. Files that Stella writes for you appear here.</p>
        : <div className="picker-list">{files.map(({ path }) => <button key={path} type="button" className="option" disabled={busy} onClick={() => void send(link.sendFile(device.id, path))}><span>{path}</span><span>Send</span></button>)}</div>}
    </Sheet>
  )
}
