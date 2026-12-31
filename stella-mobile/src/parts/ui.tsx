import { useState, type ReactNode } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { icons, type IconName } from '../../../shared/design/icons.ts'
import type { Theme } from '../../../shared/design/theme.ts'
import { useLook } from '../look.tsx'

/** The smallest height of what a finger can hit. */
export const TOUCH = 48
const FONT = { normal: 'Exo2_400Regular', strong: 'Exo2_600SemiBold', code: 'monospace' }

export function Words({ children, size = 16, color = 'ink', strong, code, style, ...rest }: {
  children: ReactNode; size?: number; color?: keyof Theme; strong?: boolean; code?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number; role?: 'heading' | 'alert' | 'status'; 'aria-level'?: number; selectable?: boolean; testID?: string; onPress?(): void
}) {
  const { colors, scale } = useLook()
  return <Text {...rest} style={[{ color: colors[color], fontFamily: code ? FONT.code : strong ? FONT.strong : FONT.normal, fontSize: size * scale, lineHeight: size * scale * 1.45 }, style]}>{children}</Text>
}

export function Heading({ children, level = 2, center }: { children: ReactNode; level?: 2 | 3; center?: boolean }) {
  return <Words style={center && { textAlign: 'center' }} role="heading" aria-level={level} strong={level === 3} size={level === 2 ? 26 : 17}>{children}</Words>
}

/** Decoration. What it means is always written next to it or in the name of its button. */
export function Icon({ name, size = 22, color = 'ink' }: { name: IconName; size?: number; color?: keyof Theme }) {
  const { colors } = useLook()
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <Path d={icons[name]} fill="none" stroke={colors[color]} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  )
}

type Kind = 'main' | 'secondary' | 'quiet' | 'danger'
interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> { label: string; kind?: Kind; icon?: IconName; /** For screen readers, if the words alone are not clear. */ name?: string; style?: StyleProp<ViewStyle> }

export function Button({ label, kind = 'secondary', icon, name, disabled, style, ...rest }: ButtonProps) {
  const { colors } = useLook()
  const back = { main: colors.violet, secondary: colors.raised, quiet: 'transparent', danger: colors.problem }[kind]
  const color = ({ main: 'onViolet', secondary: 'ink', quiet: 'soft', danger: 'ground' } as const)[kind]
  return (
    <Pressable role="button" aria-label={name ?? label} disabled={disabled} android_ripple={{ color: colors.tint }} {...rest}
      style={({ pressed }) => [styles.button, { backgroundColor: back, borderColor: kind === 'secondary' ? colors.edge : 'transparent', opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }, style]}>
      {icon && <Icon name={icon} size={18} color={color} />}
      <Words color={color} strong={kind === 'main' || kind === 'danger'} style={styles.shrink}>{label}</Words>
    </Pressable>
  )
}

export function IconButton({ icon, name, color = 'soft', back, disabled, ...rest }: { icon: IconName; name: string; color?: keyof Theme; back?: keyof Theme } & Omit<PressableProps, 'children' | 'style'>) {
  const { colors } = useLook()
  return (
    <Pressable role="button" aria-label={name} disabled={disabled} android_ripple={{ color: colors.tint, borderless: !back }} {...rest}
      style={({ pressed }) => [styles.iconButton, back && { backgroundColor: colors[back] }, { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 }]}>
      <Icon name={icon} color={color} />
    </Pressable>
  )
}

const BADGES = { plain: ['sunken', 'soft'], good: ['greenTint', 'green'], active: ['tint', 'violet'], warning: ['warningTint', 'warning'], problem: ['problemTint', 'problem'] } as const
export type BadgeKind = keyof typeof BADGES
export function Badge({ kind = 'plain', children }: { kind?: BadgeKind; children: string }) {
  const { colors } = useLook()
  const [back, color] = BADGES[kind]
  return <View style={[styles.badge, { backgroundColor: colors[back] }]}><Words size={13} strong color={color}>{children}</Words></View>
}

export function Card({ name, active, children, style }: { name?: string; active?: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useLook()
  return <View role={name ? 'listitem' : undefined} aria-label={name} style={[styles.card, { backgroundColor: colors.raised, borderColor: active ? colors.violet : colors.line }, style]}>{children}</View>
}

export function Callout({ icon, kind = 'plain', children, action }: { icon?: IconName; kind?: 'plain' | 'problem'; children: ReactNode; action?: ReactNode }) {
  const { colors } = useLook()
  const color = kind === 'problem' ? 'problem' : 'ink'
  return (
    <View role={kind === 'problem' ? 'alert' : undefined} style={[styles.callout, { backgroundColor: kind === 'problem' ? colors.problemTint : colors.tint }]}>
      {icon && <Icon name={icon} color={color} />}
      <Words color={color} size={15} style={styles.grow}>{children}</Words>
      {action}
    </View>
  )
}

export function Field({ label, hideLabel, problem, style, ...rest }: { label: string; hideLabel?: boolean; problem?: string } & TextInputProps) {
  const { colors, scale } = useLook()
  const [focused, setFocused] = useState(false)
  return (
    <View style={[styles.field, style as StyleProp<ViewStyle>]}>
      {!hideLabel && <Words size={14} strong>{label}</Words>}
      <TextInput aria-label={label} placeholderTextColor={colors.soft} selectionColor={colors.violet} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} {...rest}
        style={[styles.input, { color: colors.ink, fontSize: 16 * scale, backgroundColor: colors.raised, borderColor: problem ? colors.problem : focused ? colors.violet : colors.edge }, focused && styles.focused, rest.multiline && styles.lines]} />
      {!!problem && <Words role="alert" size={14} color="problem">{problem}</Words>}
    </View>
  )
}

/** A few choices of which one is active. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string; icon?: IconName }[]; onChange(value: T): void }) {
  const { colors } = useLook()
  return (
    <View role="radiogroup" aria-label={label} style={[styles.choice, { backgroundColor: colors.sunken, borderColor: colors.line }]}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <Pressable key={option.value} role="radio" aria-label={option.name} aria-checked={active} onPress={() => onChange(option.value)} style={[styles.option, active && { backgroundColor: colors.raised }]}>
            {option.icon && <Icon name={option.icon} size={18} color={active ? 'violet' : 'soft'} />}
            <Words strong={active} color={active ? 'violet' : 'soft'}>{option.name}</Words>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  const { colors } = useLook()
  return (
    <Pressable role="switch" aria-label={label} aria-checked={on} onPress={() => onChange(!on)} style={styles.toggle}>
      <View style={[styles.track, { backgroundColor: on ? colors.violet : colors.sunken, borderColor: on ? colors.violet : colors.edge }]}>
        <View style={[styles.knob, { backgroundColor: on ? colors.onViolet : colors.edge, transform: [{ translateX: on ? 20 : 0 }] }]} />
      </View>
    </Pressable>
  )
}

export function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const { colors } = useLook()
  const part = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
  return (
    <View role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={part} style={[styles.progress, { backgroundColor: colors.sunken }]}>
      <View style={{ width: `${part}%`, height: '100%', borderRadius: 4, backgroundColor: colors.violet }} />
    </View>
  )
}

/** Asks once more, in the same place, before something is gone for good. */
export function Confirm({ name, action = 'Delete', yes = 'Delete for good', icon = 'delete', quiet, disabled, onYes }: { name: string; action?: string; yes?: string; icon?: IconName; /** Only the icon. */ quiet?: boolean; disabled?: boolean; onYes(): void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return quiet ? <IconButton icon={icon} name={`${action} ${name}`} disabled={disabled} onPress={() => setAsking(true)} />
      : <Button kind="quiet" icon={icon} label={action} name={`${action} ${name}`} disabled={disabled} onPress={() => setAsking(true)} />
  }
  return (
    <View style={styles.actions}>
      <Button kind="danger" label={yes} onPress={() => { setAsking(false); onYes() }} />
      <Button kind="quiet" label="Keep" onPress={() => setAsking(false)} />
    </View>
  )
}

/** A scrolling page with a title. */
export function Page({ title, about, onBack, children }: { title: string; about: string; onBack?(): void; children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <PageHead {...{ title, about, onBack }} />
      {children}
    </ScrollView>
  )
}
export function PageHead({ title, about, onBack }: { title: string; about: string; onBack?(): void }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.titleRow}>{onBack && <IconButton icon="back" name="Back" onPress={onBack} />}<Heading>{title}</Heading></View>
      <Words color="soft">{about}</Words>
    </View>
  )
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return <View role="region" aria-label={title} style={styles.section}><View style={styles.sectionHead}><Heading level={3}>{title}</Heading>{right}</View>{children}</View>
}

/** Comes up from the edge on phones, and stands in the middle of larger screens. The back button closes it. */
export function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const { colors } = useLook()
  const { bottom, top } = useSafeAreaInsets()
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent aria-label={title}>
      <Pressable style={styles.shade} onPress={onClose} aria-hidden tabIndex={-1} />
      <View pointerEvents="box-none" style={[styles.sheetPlace, { paddingTop: top + 24 }]}>
        <View style={[styles.sheet, { backgroundColor: colors.ground, borderColor: colors.line, paddingBottom: bottom + 16 }]}>
          <View style={styles.sectionHead}><Heading level={3}>{title}</Heading><IconButton icon="close" name="Close" onPress={onClose} /></View>
          {children}
        </View>
      </View>
    </Modal>
  )
}

export function Busy({ children }: { children: string }) {
  const { colors } = useLook()
  return <View role="status" style={styles.titleRow}><ActivityIndicator color={colors.violet} /><Words color="soft" style={styles.shrink}>{children}</Words></View>
}

/** Cards next to each other where there is room. */
export function Cards({ children }: { children: ReactNode }) { return <View role="list" style={styles.cards}>{children}</View> }
export const wideCard: ViewStyle = { flexGrow: 1, flexBasis: 280, maxWidth: 520 }

export const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  button: { minHeight: TOUCH, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, overflow: 'hidden' },
  iconButton: { width: TOUCH, height: TOUCH, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  badge: { borderRadius: 12, paddingHorizontal: 9, paddingVertical: 2, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  callout: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  field: { gap: 4 },
  // The width of the border never changes: Android would drop the padding then.
  input: { minHeight: TOUCH, borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontFamily: FONT.normal },
  lines: { minHeight: 84, textAlignVertical: 'top' },
  focused: { outlineWidth: 0 },
  choice: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'flex-start', borderWidth: 1, borderRadius: 14, padding: 3, gap: 3 },
  option: { minHeight: TOUCH - 4, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 11 },
  toggle: { width: 60, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  track: { width: 48, height: 28, borderRadius: 14, borderWidth: 1, padding: 3 },
  knob: { width: 20, height: 20, borderRadius: 10 },
  progress: { height: 8, borderRadius: 4, overflow: 'hidden', width: '100%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  between: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  page: { width: '100%', maxWidth: 1080, alignSelf: 'center', padding: 16, paddingBottom: 40, gap: 22 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  section: { gap: 10 },
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  shade: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(10, 8, 24, 0.55)' },
  sheetPlace: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '88%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 10 },
  line: { height: 1 },
})
