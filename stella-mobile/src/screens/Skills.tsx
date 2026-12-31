import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { FlatList, useWindowDimensions, View } from 'react-native'
import type { IndexedSkill } from '../../../contracts/skill.ts'
import type { Assistant } from '../../../shared/assistant.ts'
import type { AppHost } from '../../../shared/host.ts'
import { Button, Card, Field, Heading, PageHead, styles, Toggle, Words } from '../parts/ui.tsx'

const words = (name: string) => { const text = name.replaceAll('_', ' '); return text[0]!.toUpperCase() + text.slice(1) }
interface Props { assistant: Assistant; host: AppHost; onProblem(error: unknown): void }
type Row = { key: string; group: string } | { key: string; skills: IndexedSkill[] }

export function SkillsScreen({ assistant, host, onProblem }: Props) {
  const { hub } = assistant
  const { off, allowed } = useSyncExternalStore(hub.subscribe, hub.state)
  const columns = Math.max(1, Math.min(3, Math.floor(useWindowDimensions().width / 380)))
  const [search, setSearch] = useState('')
  const all = hub.all()
  const rows = useMemo(() => {
    const wanted = search.trim().toLowerCase()
    const shown = all.filter((skill) => `${words(skill.name)} ${skill.description} ${skill.keywords.join(' ')}`.toLowerCase().includes(wanted))
    return [...Map.groupBy(shown, (skill) => skill.group)].flatMap(([group, skills]): Row[] => [
      { key: group, group: words(group) },
      ...Array.from({ length: Math.ceil(skills.length / columns) }, (_, i) => skills.slice(i * columns, (i + 1) * columns)).map((part) => ({ key: `${columns} ${part[0]!.name}`, skills: part })),
    ])
  }, [all.length, search, columns])

  return (
    <FlatList data={rows} keyExtractor={({ key }) => key} initialNumToRender={8} windowSize={7} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, { gap: 10 }]} extraData={off}
      ListHeaderComponent={<View style={{ gap: 16 }}>
        <PageHead title="Skills" about="Stella picks the right skills for each message by itself. Turn off what you don't want." />
        <Field label="Search skills" hideLabel placeholder="Search skills" value={search} onChangeText={setSearch} />
        {allowed.length > 0 && <View style={styles.section}><Heading level={3}>Always allowed</Heading><Words size={14} color="soft">Stella uses these without asking.</Words>
          {allowed.map((tool) => <Card key={tool} style={styles.between}><Words>{words(tool)}</Words><Button kind="quiet" label="Ask again" onPress={() => { hub.disallow(tool).catch(onProblem) }} /></Card>)}</View>}
      </View>}
      ListEmptyComponent={<Words color="soft">No skill has these words.</Words>}
      renderItem={({ item }) => ('group' in item ? <View style={{ marginTop: 12 }}><Heading level={3}>{item.group}</Heading></View> : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {item.skills.map((skill) => (
            <Card key={skill.name} name={words(skill.name)} style={styles.grow}>
              <View style={[styles.row, { alignItems: 'flex-start' }]}>
                <View style={styles.grow}><Words strong>{words(skill.name)}</Words><Words size={14} color="soft">{skill.description}</Words></View>
                <Toggle label={words(skill.name)} on={!off.includes(skill.name)} onChange={(on) => { hub.turn(skill.name, on).catch(onProblem) }} />
              </View>
              {skill.key && <Key skill={skill} host={host} onProblem={onProblem} />}
              {skill.name === 'smart_home' && <Connect assistant={assistant} onProblem={onProblem} />}
            </Card>
          ))}
          {/* Keeps the cards of a row that is not full as wide as the others. */}
          {Array.from({ length: columns - item.skills.length }, (_, i) => <View key={i} style={styles.grow} />)}
        </View>
      ))} />
  )
}

function Key({ skill, host, onProblem }: { skill: IndexedSkill; host: AppHost; onProblem(error: unknown): void }) {
  const name = `${skill.name}.key`
  const [saved, setSaved] = useState<boolean | null>(null)
  const [value, setValue] = useState('')
  useEffect(() => { host.secret(name).then((key) => setSaved(key !== null), onProblem) }, [host, name])
  const save = (key: string | null) => { host.setSecret(name, key).then(() => { setSaved(key !== null); setValue('') }, onProblem) }
  if (saved === null) return null
  if (saved) return <View style={styles.between}><Words size={14} color="soft">The {skill.key} is saved.</Words><Button kind="quiet" label="Remove key" onPress={() => save(null)} /></View>
  return <View style={{ gap: 6 }}><Field label={skill.key!} value={value} onChangeText={setValue} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" /><Button label="Save key" disabled={!value.trim()} onPress={() => save(value.trim())} /></View>
}

interface Brand { key: string; name: string; fields: { key: string; label: string; secret?: boolean; optional?: boolean }[] }

function Connect({ assistant, onProblem }: { assistant: Assistant; onProblem(error: unknown): void }) {
  const [brands, setBrands] = useState<Brand[] | null>(null)
  const [brand, setBrand] = useState<Brand | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [say, setSay] = useState('')
  const choose = (next: Brand | null) => { setBrand(next); setValues({}); setSay('') }
  function find() {
    setBusy(true)
    setSay('Looking for devices')
    const credentials = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value))
    assistant.run('smart_home', 'connect', { brand: brand!.key, credentials }).then((result) => setSay(result.say), onProblem).finally(() => setBusy(false))
  }
  if (!brands) return <Button label="Connect a brand" onPress={() => { assistant.run('smart_home', 'brands').then((result) => { if (result.ok) setBrands(result.data as Brand[]) }, onProblem) }} />
  if (!brand) return <View style={styles.actions}>{brands.map((one) => <Button key={one.key} label={one.name} onPress={() => choose(one)} />)}</View>
  return (
    <View style={{ gap: 8 }}>
      <Words strong>{brand.name}</Words>
      {brand.fields.map(({ key, label, secret, optional }) => <Field key={key} label={optional ? `${label} (optional)` : label} secureTextEntry={secret} autoCapitalize="none" autoCorrect={false} value={values[key] ?? ''} onChangeText={(value) => setValues({ ...values, [key]: value })} />)}
      <View style={styles.actions}><Button kind="main" label="Find devices" disabled={busy || brand.fields.some(({ key, optional }) => !optional && !values[key]?.trim())} onPress={find} /><Button kind="quiet" label="Other brand" onPress={() => choose(null)} /></View>
      {!!say && <Words role="status" size={14} color="soft">{say}</Words>}
    </View>
  )
}
