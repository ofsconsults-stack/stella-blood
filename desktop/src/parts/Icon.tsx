import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { icons, type IconName } from '../../../shared/design/icons.ts'

/** Decoration. What it means is always written next to it or in the name of its button. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  )
}

export function IconButton({ icon, label, className = '', ...rest }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...rest}><Icon name={icon} /></button>
}

export function Badge({ kind = 'plain', icon, children }: { kind?: 'plain' | 'good' | 'warning' | 'problem' | 'active'; icon?: IconName; children: ReactNode }) {
  return <span className={`badge ${kind}`}>{icon && <Icon name={icon} size={14} />}{children}</span>
}
