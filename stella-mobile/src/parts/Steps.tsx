import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { Step } from '../../../shared/agent/work.ts'
import { useLook } from '../look.tsx'
import { Icon, Words } from './ui.tsx'

/** Words that open when they are touched. */
export function More({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useLook()
  const [open, setOpen] = useState(false)
  return (
    <View>
      <Pressable role="button" aria-expanded={open} onPress={() => setOpen(!open)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, alignSelf: 'flex-start', opacity: pressed ? 0.6 : 1 })}>
        <Icon name={open ? 'down' : 'right'} size={16} color="soft" /><Words size={14} color="soft">{title}</Words>
      </Pressable>
      {open && <View style={{ borderLeftWidth: 2, borderLeftColor: colors.violet, paddingLeft: 12, gap: 4 }}>{children}</View>}
    </View>
  )
}

const words = (name: string) => name.replaceAll('_', ' ')
export function Steps({ steps }: { steps: Step[] }) {
  return steps.map((step, i) => (
    <More key={i} title={`${step.ok ? 'Used' : 'Tried'} ${words(step.skill || step.operation)}${step.ok ? '' : ', which failed'}`}>
      <Words size={14} color="soft">{Object.entries(step.arguments).map(([key, value]) => `${words(key)}: ${String(value)}`).join(', ')}</Words>
      <Words size={14} color="soft" selectable>{step.say}</Words>
    </More>
  ))
}
