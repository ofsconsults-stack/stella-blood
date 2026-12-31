import { useEffect, useId, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react'
import { BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLook } from '../look.tsx'
import { Heading, IconButton, styles } from './ui.tsx'

interface Shown { id: string; title: string; scrolls: boolean; onClose(): void; children: ReactNode }

/** The open sheets, the newest last. The app draws them in its own window: in one of its own, as `Modal` has, the keyboard would cover them. */
let open: Shown[] = []
const listeners = new Set<() => void>()
const change = (next: Shown[]) => { open = next; for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useSheetOpen = () => useSyncExternalStore(subscribe, () => open.length > 0)

/** `scrolls`: for what doesn't scroll by itself, and may not fit above a keyboard. */
export function Sheet({ title, onClose, scrolls = false, children }: { title: string; onClose(): void; scrolls?: boolean; children: ReactNode }) {
  const id = useId()
  useLayoutEffect(() => {
    // The field behind it is no longer in use.
    Keyboard.dismiss()
    return () => { Keyboard.dismiss(); change(open.filter((sheet) => sheet.id !== id)) }
  }, [id])
  useLayoutEffect(() => {
    const sheet = { id, title, onClose, scrolls, children }
    change(open.some((other) => other.id === id) ? open.map((other) => (other.id === id ? sheet : other)) : [...open, sheet])
  })
  return null
}

/** Where the sheets appear. It belongs at the end of a view that ends above the keyboard. */
export function Sheets() {
  const sheets = useSyncExternalStore(subscribe, () => open)
  return sheets.map((sheet) => <Open key={sheet.id} {...sheet} />)
}

function Open({ title, onClose, scrolls, children }: Shown) {
  const { colors } = useLook()
  const { top, right, bottom, left } = useSafeAreaInsets()
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => listener.remove()
  }, [onClose])
  return (
    <View role="dialog" aria-modal aria-label={title} style={StyleSheet.absoluteFill}>
      <Pressable style={styles.shade} onPress={onClose} aria-hidden tabIndex={-1} />
      <View pointerEvents="box-none" style={[styles.sheetPlace, { paddingTop: top + 24, paddingLeft: left, paddingRight: right }]}>
        <View style={[styles.sheet, { backgroundColor: colors.ground, borderColor: colors.line, paddingBottom: bottom + 16 }]}>
          <View style={styles.sectionHead}><Heading level={3}>{title}</Heading><IconButton icon="close" name="Close" onPress={onClose} /></View>
          {scrolls ? <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
        </View>
      </View>
    </View>
  )
}
