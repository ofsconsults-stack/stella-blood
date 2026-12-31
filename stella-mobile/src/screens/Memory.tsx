import { useEffect, useState } from 'react'
import { Keyboard, View } from 'react-native'
import { textOf } from '../../../shared/chat.ts'
import type { AppHost, Memory } from '../../../shared/host.ts'
import { Button, Callout, Card, Field, IconButton, Page, styles, Words } from '../parts/ui.tsx'

export function MemoryScreen({ host, onBack }: { host: AppHost; onBack(): void }) {
  const [memories, setMemories] = useState<Memory[] | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<Memory | null>(null)
  const [forgotten, setForgotten] = useState<Memory | null>(null)
  const [message, setMessage] = useState('')
  async function run(work: () => Promise<unknown>) {
    setMessage('')
    try {
      await work()
      setMemories(await host.memories())
    } catch (error) {
      setMessage(textOf(error))
    }
  }
  useEffect(() => { void run(async () => {}) }, [])
  const add = () => { Keyboard.dismiss(); void run(async () => { if (await host.addMemory(draft.trim()) === null) setMessage('Stella already remembers this.'); setDraft('') }) }
  return (
    <Page title="Memory" about="Stella uses this in every chat. It is stored only on this device, so keep passwords out of it." onBack={onBack}>
      <View style={{ gap: 8 }}>
        <Field label="Something to remember" placeholder="I am allergic to peanuts" value={draft} onChangeText={setDraft} maxLength={300} problem={message} />
        <Button kind="main" label="Remember" disabled={!draft.trim()} onPress={add} />
      </View>
      {forgotten && <Callout action={<Button kind="quiet" label="Undo" onPress={() => { setForgotten(null); void run(() => host.addMemory(forgotten.text)) }} />}>Forgotten: {forgotten.text}</Callout>}
      {memories?.length === 0 && <Words color="soft">Nothing yet. Add something here, or say "Remember that…" in a chat.</Words>}
      <View role="list" style={{ gap: 10 }}>
        {memories?.map((memory) => (
          <Card key={memory.id} name={memory.text}>
            {editing?.id === memory.id ? (
              <>
                <Field label="Change this memory" value={editing.text} onChangeText={(text) => setEditing({ ...editing, text })} maxLength={300} autoFocus />
                <View style={styles.actions}><Button kind="main" label="Save" disabled={!editing.text.trim()} onPress={() => { setEditing(null); void run(() => host.editMemory(editing.id, editing.text.trim())) }} /><Button kind="quiet" label="Cancel" onPress={() => setEditing(null)} /></View>
              </>
            ) : (
              <View style={styles.row}>
                <Words style={styles.grow}>{memory.text}</Words>
                <IconButton icon="edit" name={`Change: ${memory.text}`} onPress={() => setEditing(memory)} />
                <IconButton icon="delete" name={`Forget: ${memory.text}`} onPress={() => void run(async () => { await host.forget(memory.id); setForgotten(memory) })} />
              </View>
            )}
          </Card>
        ))}
      </View>
    </Page>
  )
}
