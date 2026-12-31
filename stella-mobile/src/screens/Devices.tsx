import { useEffect, useState, useSyncExternalStore } from 'react'
import { Share, View } from 'react-native'
import { SHARE, type AppHost, type LinkedDevice } from '../../../shared/host.ts'
import type { Link } from '../../../shared/link/link.ts'
import { More } from '../parts/Steps.tsx'
import { Badge, Button, Callout, Card, Cards, Confirm, Field, Page, Section, styles, Toggle, wideCard, Words } from '../parts/ui.tsx'
import { Sheet } from '../parts/Sheet.tsx'

const KINDS: [keyof typeof SHARE, string][] = [['memory', 'Memory'], ['chats', 'Chats'], ['tasks', 'Tasks for agents'], ['files', 'Files and texts']]

export function DevicesScreen({ link, host, onBack }: { link: Link; host: AppHost; onBack(): void }) {
  const { on, name, devices, received, problem, news } = useSyncExternalStore(link.subscribe, link.state)
  const [draft, setDraft] = useState(name)
  const [sending, setSending] = useState<LinkedDevice | null>(null)
  return (
    <Page title="Devices" about="Link your own phones and computers. They keep the same memory and chats, and can work for each other. They talk directly, encrypted, and without a server." onBack={onBack}>
      <Card>
        <View style={styles.row}>
          <View style={styles.grow}><Words strong>Device link</Words><Words size={14} color="soft">Your linked devices can reach this one while Stella is open. Both must be in the same network.</Words></View>
          <Toggle label="Device link" on={on} onChange={(wanted) => { void (wanted ? link.turnOn() : link.turnOff()) }} />
        </View>
        <Field label="Name of this device" value={draft} maxLength={40} onChangeText={setDraft} onEndEditing={() => { if (draft.trim()) void link.rename(draft); else setDraft(name) }} />
      </Card>
      {!!problem && <Callout kind="problem" icon="alert">{problem}</Callout>}
      {!!news && <View role="status"><Callout icon="check">{news}</Callout></View>}
      {on && <Section title="Link a device"><Cards><ShowCode link={link} /><EnterCode link={link} /></Cards></Section>}
      {devices.length > 0 && (
        <Section title="Linked devices" right={on && <Button kind="quiet" icon="refresh" label="Update now" onPress={() => { void link.sync() }} />}>
          <Cards>{devices.map((device) => (
            <Card key={device.id} name={device.name} style={wideCard}>
              <View style={styles.between}><Words strong style={styles.shrink}>{device.name}</Words><Badge kind={device.online ? 'good' : 'plain'}>{device.online ? 'Connected' : 'Not reachable'}</Badge></View>
              {KINDS.map(([kind, label]) => (
                <View key={kind} style={styles.row}>
                  <View style={styles.grow}><Words>{label}</Words>{(device.share & SHARE[kind]) > 0 && (device.theirs & SHARE[kind]) === 0 && <Words size={14} color="soft">Switched off on {device.name}</Words>}</View>
                  <Toggle label={`Share with ${device.name}: ${label}`} on={(device.share & SHARE[kind]) > 0} onChange={(yes) => { void link.share(device.id, yes ? device.share | SHARE[kind] : device.share & ~SHARE[kind]) }} />
                </View>
              ))}
              <View style={styles.actions}>
                <Button icon="send" label="Send" name={`Send to ${device.name}`} disabled={!device.online || (device.share & device.theirs & SHARE.files) === 0} onPress={() => setSending(device)} />
                <Confirm name={device.name} action="Unlink" yes="Unlink now" icon="unload" onYes={() => { void link.unlink(device.id) }} />
              </View>
            </Card>
          ))}</Cards>
          <Words size={14} color="soft">Keys and passwords never leave a device. After unlinking, a device keeps what it has already copied.</Words>
        </Section>
      )}
      {received.length > 0 && (
        <Section title="Received" right={<Button kind="quiet" label="Clear list" onPress={() => { void link.clearReceived() }} />}>
          {received.map(({ from, when, text, path }) => (
            <Card key={when}>
              <Words selectable>{text ?? path}</Words>
              <View style={styles.between}>
                <Words size={14} color="soft" style={styles.shrink}>{from}, {new Date(when).toLocaleString()}{path ? ', in Stella\'s folder' : ''}</Words>
                {!!text && <Button kind="quiet" label="Share" onPress={() => { void Share.share({ message: text }) }} />}
              </View>
            </Card>
          ))}
        </Section>
      )}
      {sending && <SendSheet device={sending} link={link} host={host} onClose={() => setSending(null)} />}
    </Page>
  )
}

function ShowCode({ link }: { link: Link }) {
  const { code, address } = useSyncExternalStore(link.subscribe, link.state)
  const [, setNow] = useState(0)
  useEffect(() => {
    if (!code) return
    const timer = setInterval(() => { if (Date.now() > code.until) void link.hideCode(); else setNow(Date.now()) }, 1000)
    return () => clearInterval(timer)
  }, [code, link])
  const left = code ? Math.max(0, Math.round((code.until - Date.now()) / 1000)) : 0
  return (
    <Card style={wideCard}>
      <Words strong>Show a code here</Words>
      {code ? (
        <>
          <Words code strong size={25} color="violet" selectable>{code.text}</Words>
          <Words size={15} color="soft">Enter it on the other device within {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}. It works once.</Words>
          {!!address && <Words size={15} color="soft">If this device isn't found, also enter its address: {address}</Words>}
          <Button kind="quiet" label="Cancel" onPress={() => { void link.hideCode() }} />
        </>
      ) : (
        <>
          <Words size={15} color="soft">Then enter it in Stella on your other device, under Devices.</Words>
          <Button kind="main" label="Show code" onPress={() => { void link.showCode() }} />
        </>
      )}
    </Card>
  )
}

function EnterCode({ link }: { link: Link }) {
  const { joining } = useSyncExternalStore(link.subscribe, link.state)
  const [code, setCode] = useState('')
  const [address, setAddress] = useState('')
  const join = async () => { if (await link.join(code, address)) { setCode(''); setAddress('') } }
  return (
    <Card style={wideCard}>
      <Words strong>Enter a code from another device</Words>
      <Field label="Code" placeholder="ABCDE-12345" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={14} />
      <More title="The device isn't found?"><Field label="Its address" placeholder="192.168.1.20" value={address} onChangeText={setAddress} autoCorrect={false} autoCapitalize="none" /></More>
      <Button kind="main" label={joining ? 'Linking…' : 'Link device'} disabled={code.replace(/\W/g, '').length < 10 || joining} onPress={() => { void join() }} />
    </Card>
  )
}

function SendSheet({ device, link, host, onClose }: { device: LinkedDevice; link: Link; host: AppHost; onClose(): void }) {
  const { problem } = useSyncExternalStore(link.subscribe, link.state)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<{ path: string }[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { host.files().then(setFiles, () => {}) }, [host])
  const send = async (work: Promise<boolean>) => { setBusy(true); if (await work) onClose(); setBusy(false) }
  return (
    <Sheet scrolls title={`Send to ${device.name}`} onClose={onClose}>
      <Field label="Text or link" multiline value={text} onChangeText={setText} />
      <Button kind="main" label="Send text" disabled={!text.trim() || busy} onPress={() => { void send(link.sendText(device.id, text)) }} />
      {!!problem && <Callout kind="problem">{problem}</Callout>}
      <Words strong>Files in Stella's folder</Words>
      {files.length === 0 && <Words size={14} color="soft">There are none yet. Files that Stella writes for you appear here.</Words>}
      {files.slice(0, 30).map(({ path }) => <Button key={path} label={path} name={`Send ${path}`} disabled={busy} onPress={() => { void send(link.sendFile(device.id, path)) }} />)}
    </Sheet>
  )
}
