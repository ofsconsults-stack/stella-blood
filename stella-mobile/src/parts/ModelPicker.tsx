import { useState, useSyncExternalStore } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import type { CloudModel } from '../../../shared/host.ts'
import { sizeOf } from '../../../shared/models/library.ts'
import { providerName, type Models } from '../../../shared/models/models.ts'
import { useLook } from '../look.tsx'
import { Badge, Busy, Button, Field, Icon, styles, Words } from './ui.tsx'
import { Sheet } from './Sheet.tsx'

/** Shows which model answers and where, and changes it. */
export function ModelPicker({ models, disabled, onManage, onProblem }: { models: Models; disabled: boolean; onManage(): void; onProblem(error: unknown): void }) {
  const { opening, cloud } = useSyncExternalStore(models.subscribe, models.state)
  const [open, setOpen] = useState(false)
  if (opening) return <Busy>Opening the model</Busy>
  const name = models.current()?.name ?? 'Choose a model'
  return (
    <>
      <Pressable role="button" aria-label={`Model: ${name}`} disabled={disabled} onPress={() => setOpen(true)} style={({ pressed }) => [styles.row, { minHeight: 48, paddingHorizontal: 8, gap: 6, flexShrink: 1, opacity: pressed || disabled ? 0.6 : 1 }]}>
        <Icon name={cloud ? 'cloud' : 'device'} size={18} /><Words strong numberOfLines={1} style={styles.shrink}>{name}</Words><Icon name="down" size={16} />
      </Pressable>
      {open && <Picker models={models} onClose={() => setOpen(false)} onManage={() => { setOpen(false); onManage() }} onProblem={onProblem} />}
    </>
  )
}

function Option({ title, about, free, active, onPress }: { title: string; about: string; free?: boolean; active: boolean; onPress(): void }) {
  const { colors } = useLook()
  return (
    <Pressable role="button" aria-label={title} aria-selected={active} onPress={onPress} android_ripple={{ color: colors.tint }} style={[styles.row, { minHeight: 56, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 }, active && { backgroundColor: colors.tint }]}>
      <View style={styles.grow}><Words strong={active} color={active ? 'violet' : 'ink'}>{title}</Words><Words size={13} color="soft" numberOfLines={1}>{about}</Words></View>
      {free && <Badge kind="good">Free</Badge>}{active && <Icon name="check" color="violet" />}
    </Pressable>
  )
}

function Picker({ models, onClose, onManage, onProblem }: { models: Models; onClose(): void; onManage(): void; onProblem(error: unknown): void }) {
  const { local, loaded, cloud, connected } = useSyncExternalStore(models.subscribe, models.state)
  const pick = (work: Promise<void>) => { onClose(); work.catch(onProblem) }
  const here = local.filter(({ partial }) => !partial)
  return (
    <Sheet title="Choose a model" onClose={onClose}>
      {here.map((model) => (
        <Option key={model.id} title={model.name.replace(/\.gguf$/, '')} about={`${sizeOf(model.size)}, on this device${loaded?.id === model.id ? ', in memory' : ''}`} active={!cloud && loaded?.id === model.id}
          onPress={() => pick(loaded?.id === model.id ? models.useLocal() : models.open(model))} />
      ))}
      {Object.keys(connected).length > 0 ? <CloudList models={models} onPick={pick} /> : here.length === 0 && <Words color="soft">You have no models yet.</Words>}
      <Button icon="models" label="Get and manage models" onPress={onManage} />
    </Sheet>
  )
}

/** Providers can have hundreds of models, so only those on the screen are drawn. */
export function CloudList({ models, only, onPick }: { models: Models; only?: string; onPick(work: Promise<void>): void }) {
  const { connected, cloud } = useSyncExternalStore(models.subscribe, models.state)
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const all = Object.entries(connected).filter(([id]) => !only || id === only).flatMap(([provider, list]) => list.map((model): { provider: string; model: CloudModel } => ({ provider, model })))
  const shown = all.filter(({ provider, model }) => `${model.name} ${model.id} ${providerName(provider)}`.toLowerCase().includes(wanted))
  return (
    <>
      <Field label="Search cloud models" hideLabel placeholder="Search cloud models" value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} />
      <FlatList data={shown} style={{ flexShrink: 1, minHeight: 170 }} keyboardShouldPersistTaps="handled" keyExtractor={({ provider, model }) => `${provider} ${model.id}`} initialNumToRender={10}
        ListEmptyComponent={<Words color="soft">No model has these words.</Words>}
        renderItem={({ item: { provider, model } }) => <Option title={model.name} about={`${providerName(provider)}, ${model.id}${model.canUseTools ? '' : ', no skills'}`} free={model.free} active={cloud?.provider === provider && cloud.model.id === model.id} onPress={() => onPick(models.use(provider, model))} />} />
    </>
  )
}
