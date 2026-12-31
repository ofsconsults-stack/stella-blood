import { dark, light, type Appearance, type Theme } from '../../shared/design/theme.ts'

export interface Look { appearance: Appearance; text: 'normal' | 'large' | 'largest' }

const SIZES: Record<Look['text'], string> = { normal: '100%', large: '112.5%', largest: '125%' }

/** Kept in the window's own storage, so that it is there before the first picture. */
export function savedLook(): Look {
  try {
    return { appearance: 'system', text: 'normal', ...JSON.parse(localStorage.getItem('look') ?? '{}') as Partial<Look> }
  } catch {
    return { appearance: 'system', text: 'normal' }
  }
}

export function applyLook(look: Look) {
  const { style } = document.documentElement
  for (const name of Object.keys(light) as (keyof Theme)[]) style.setProperty(`--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, `light-dark(${light[name]}, ${dark[name]})`)
  style.colorScheme = look.appearance === 'system' ? 'light dark' : look.appearance
  style.fontSize = SIZES[look.text]
}

export function saveLook(look: Look) {
  applyLook(look)
  localStorage.setItem('look', JSON.stringify(look))
}
