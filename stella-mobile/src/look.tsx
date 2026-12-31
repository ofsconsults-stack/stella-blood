import { createContext, useContext, useState, type ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { dark, light, type Appearance, type Theme } from '../../shared/design/theme.ts'
import type { AppHost } from '../../shared/host.ts'

export interface Look { appearance: Appearance; text: 'normal' | 'large' | 'largest' }
export const SIZES: Record<Look['text'], number> = { normal: 1, large: 1.125, largest: 1.25 }
export const DEFAULT: Look = { appearance: 'system', text: 'normal' }

interface Shown { look: Look; colors: Theme; isDark: boolean; /** On top of the text size that is set in the system. */ scale: number; change(look: Look): void }
const Context = createContext<Shown>({ look: DEFAULT, colors: light, isDark: false, scale: 1, change() {} })
export const useLook = () => useContext(Context)

export function LookProvider({ saved, host, children }: { saved: Look; host: AppHost | null; children: ReactNode }) {
  const [look, setLook] = useState(saved)
  const system = useColorScheme()
  const isDark = look.appearance === 'dark' || (look.appearance === 'system' && system === 'dark')
  const change = (next: Look) => { setLook(next); host?.setSetting('app', 'look', next).catch(() => {}) }
  return <Context value={{ look, isDark, colors: isDark ? dark : light, scale: SIZES[look.text], change }}>{children}</Context>
}
