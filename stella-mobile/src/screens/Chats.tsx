import { useEffect, useState, useSyncExternalStore } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { dayOf, type Chat } from '../../../shared/chat.ts'
import type { AppHost, SavedChat } from '../../../shared/host.ts'
import { useLook } from '../look.tsx'
import { Button, Confirm, Field, IconButton, styles, Words } from '../parts/ui.tsx'

/** The saved chats, in a sheet on phones and next to the chat on large screens. */
export function Chats({ chat, host, onOpen, onProblem }: { chat: Chat; host: AppHost; onOpen(): void; onProblem(error: unknown): void }) {
  const { colors } = useLook()
  const { id: current, version, busy } = useSyncExternalStore(chat.subscribe, chat.state)
  const [search, setSearch] = useState('')
  const [chats, setChats] = useState<SavedChat[]>([])
  const [own, setOwn] = useState(0)
  const [editing, setEditing] = useState<SavedChat | null>(null)
  useEffect(() => {
    // An older, slower answer must not replace a newer one.
    let stale = false
    host.chats(search).then((found) => { if (!stale) setChats(found) }, onProblem)
    return () => { stale = true }
  }, [host, search, version, own])
  const change = (work: Promise<void>) => { setEditing(null); work.then(() => setOwn((n) => n + 1), onProblem) }

  return (
    <FlatList data={chats} keyExtractor={({ id }) => String(id)} keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 2, paddingBottom: 12 }}
      ListHeaderComponent={<Field label="Search chats" hideLabel placeholder="Search chats" value={search} onChangeText={setSearch} />}
      ListEmptyComponent={<Words color="soft" style={{ padding: 12 }}>{search.trim() ? 'No chat has these words.' : 'Your chats will appear here.'}</Words>}
      renderItem={({ item, index }) => {
        const day = dayOf(item.updated)
        return (
          <View>
            {(index === 0 || dayOf(chats[index - 1]!.updated) !== day) && <Words size={13} strong color="soft" style={{ paddingHorizontal: 12, paddingTop: 14, paddingBottom: 4 }}>{day}</Words>}
            {editing?.id === item.id ? (
              <View style={{ gap: 6, padding: 6 }}>
                <Field label="Name of this chat" value={editing.title} onChangeText={(title) => setEditing({ ...editing, title })} maxLength={120} autoFocus />
                <View style={styles.actions}>
                  <Button kind="main" label="Save" disabled={!editing.title.trim()} onPress={() => change(host.renameChat(item.id, editing.title.trim()))} />
                  <Confirm name={item.title} onYes={() => { change(host.deleteChat(item.id)); if (item.id === current) chat.clear() }} />
                  <Button kind="quiet" label="Cancel" onPress={() => setEditing(null)} />
                </View>
              </View>
            ) : (
              <View style={[styles.row, { gap: 0, borderRadius: 12 }, item.id === current && { backgroundColor: colors.tint }]}>
                <Pressable role="button" aria-label={item.title} aria-selected={item.id === current} disabled={busy} android_ripple={{ color: colors.tint }} style={[styles.grow, { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }]}
                  onPress={() => { chat.open(item.id).then(onOpen, onProblem) }}><Words numberOfLines={1}>{item.title}</Words></Pressable>
                <IconButton icon="more" name={`Rename or delete ${item.title}`} disabled={busy} onPress={() => setEditing(item)} />
              </View>
            )}
          </View>
        )
      }} />
  )
}
