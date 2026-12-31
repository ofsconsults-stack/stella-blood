import { useEffect, useState, useSyncExternalStore } from 'react'
import type { IndexedSkill } from '../../../contracts/skill.ts'
import type { Assistant } from '../../../shared/assistant.ts'
import type { Host } from '../host.ts'
import { Page, Switch } from '../parts/controls.tsx'

const words = (name: string) => { const text = name.replaceAll('_', ' '); return text[0]!.toUpperCase() + text.slice(1) }

export function SkillsPage({ assistant, host, onProblem }: { assistant: Assistant; host: Host; onProblem(error: unknown): void }) {
  const { hub } = assistant
  const { off, allowed } = useSyncExternalStore(hub.subscribe, hub.state)
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const shown = hub.all().filter((skill) => `${words(skill.name)} ${skill.description} ${skill.keywords.join(' ')}`.toLowerCase().includes(wanted))
  return (
    <Page title="Skills" about="Stella picks the right skills for each message by itself. Turn off what you don't want.">
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search skills" placeholder="Search skills" />
      {[...Map.groupBy(shown, (skill) => skill.group)].map(([group, skills]) => (
        <section key={group} aria-label={words(group)}>
          <h3>{words(group)}</h3>
          <ul className="grid">
            {skills.map((skill) => (
              <li key={skill.name} className="card">
                <div className="row-card">
                  <div className="grow"><strong>{words(skill.name)}</strong><p>{skill.description}</p></div>
                  <Switch label={words(skill.name)} checked={!off.includes(skill.name)} onChange={(on) => { hub.turn(skill.name, on).catch(onProblem) }} />
                </div>
                  {skill.key && <Key skill={skill} host={host} onProblem={onProblem} />}
                  {skill.name === 'smart_home' && <Connect assistant={assistant} onProblem={onProblem} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {shown.length === 0 && <p>No skill has these words.</p>}
      {allowed.length > 0 && (
        <section aria-label="Always allowed">
          <h3>Always allowed</h3>
          <p className="hint">Stella uses these without asking.</p>
          <ul className="stack">{allowed.map((tool) => <li key={tool} className="card row-card"><span className="grow">{words(tool)}</span><button type="button" className="quiet" onClick={() => { hub.disallow(tool).catch(onProblem) }}>Ask again</button></li>)}</ul>
        </section>
      )}
      {shown.length === 0 && <p className="hint">No skill has these words.</p>}
    </Page>
  )
}

function Key({ skill, host, onProblem }: { skill: IndexedSkill; host: Host; onProblem(error: unknown): void }) {
  const name = `${skill.name}.key`
  const [saved, setSaved] = useState<boolean | null>(null)
  const [value, setValue] = useState('')
  useEffect(() => { host.secret(name).then((key) => setSaved(key !== null), onProblem) }, [host, name])
  const save = (key: string | null) => { host.setSecret(name, key).then(() => { setSaved(key !== null); setValue('') }, onProblem) }
  if (saved === null) return null
  if (saved) return <p className="hint">The {skill.key} is saved. <button type="button" className="quiet" onClick={() => save(null)}>Remove key</button></p>
  return (
    <form className="inline" onSubmit={(event) => { event.preventDefault(); save(value.trim()) }}>
      <input type="password" autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} aria-label={skill.key} placeholder={skill.key} />
      <button type="submit" className="secondary" disabled={!value.trim()}>Save key</button>
    </form>
  )
}

interface Brand { key: string; name: string; fields: { key: string; label: string; secret?: boolean; optional?: boolean }[] }

function Connect({ assistant, onProblem }: { assistant: Assistant; onProblem(error: unknown): void }) {
  const [brands, setBrands] = useState<Brand[]>([])
  const [brand, setBrand] = useState<Brand | null>(null)
  const [busy, setBusy] = useState(false)
  const [say, setSay] = useState('')
  useEffect(() => { assistant.run('smart_home', 'brands').then((result) => { if (result.ok) setBrands(result.data as Brand[]) }, onProblem) }, [assistant])
  return (
    <>
      <label className="field">Connect <select value={brand?.key ?? ''} onChange={(event) => { setBrand(brands.find((b) => b.key === event.target.value) ?? null); setSay('') }}>
        <option value="">Choose a brand</option>
        {brands.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      {brand && (
        <form className="fields" key={brand.key} onSubmit={(event) => {
          event.preventDefault()
          const credentials = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value))
          setBusy(true)
          setSay('Looking for devices')
          assistant.run('smart_home', 'connect', { brand: brand.key, credentials }).then((result) => setSay(result.say), onProblem).finally(() => setBusy(false))
        }}>
          {brand.fields.map(({ key, label, secret, optional }) => <label key={key}>{label}{optional && ' (optional)'}<input name={key} type={secret ? 'password' : 'text'} autoComplete="off" required={!optional} /></label>)}
          <button type="submit" className="main-action" disabled={busy}>Find devices</button>
        </form>
      )}
      {say && <p role="status" className="hint">{say}</p>}
    </>
  )
}
