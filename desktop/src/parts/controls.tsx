import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { IconName } from '../../../shared/design/icons.ts'
import { Icon } from './Icon.tsx'

export function Page({ title, about, actions, children }: { title: string; about: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <div className="page-head"><h2>{title}</h2>{actions}<p>{about}</p></div>
      {children}
    </div>
  )
}

/** Asks once more, in the same place, before something is gone for good. `name` is what it is about. */
export function Confirm({ name, action = 'Delete', yes = 'Delete for good', icon = 'delete', quiet, disabled, onYes }: {
  name: string; action?: string; yes?: string; icon?: IconName; /** Only the icon. */ quiet?: boolean; disabled?: boolean; onYes(): void
}) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" className={quiet ? 'icon-button' : 'quiet'} disabled={disabled} aria-label={`${action} ${name}`} title={quiet ? action : undefined} onClick={() => setAsking(true)}>
        <Icon name={icon} size={quiet ? 20 : 18} />{!quiet && action}
      </button>
    )
  }
  return (
    <span className="confirm" role="group" aria-label={`${action} ${name}?`} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setAsking(false) } }}>
      <button type="button" className="danger" autoFocus onClick={() => { setAsking(false); onYes() }}>{yes}</button>
      <button type="button" className="quiet" onClick={() => setAsking(false)}>Keep</button>
    </span>
  )
}

export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange(on: boolean): void }) {
  return <input type="checkbox" role="switch" className="switch" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
}

/** A few choices of which one is active. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string; icon?: IconName }[]; onChange(value: T): void }) {
  const name = useId()
  return (
    <fieldset className="choice">
      <legend className="hidden">{label}</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span>{option.icon && <Icon name={option.icon} size={18} />}{option.name}</span>
        </label>
      ))}
    </fieldset>
  )
}

export function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  return <progress aria-label={label} value={total > 0 ? done : undefined} max={total || 1} />
}

/** A window over the page. The browser keeps the keyboard inside and closes it with Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  // Before it leaves the page, so that the keyboard goes back to where it was.
  useLayoutEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} className="sheet" aria-label={title} onCancel={(event) => { event.preventDefault(); onClose() }}
      onKeyDown={(event) => event.stopPropagation()} onClick={(event) => { if (event.target === dialog.current) onClose() }}>
      <div className="sheet-body">
        <div className="sheet-head"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>
        {children}
      </div>
    </dialog>
  )
}
