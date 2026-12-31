import { Exo2_400Regular } from '@expo-google-fonts/exo-2/400Regular'
import { Exo2_600SemiBold } from '@expo-google-fonts/exo-2/600SemiBold'
import { useFonts } from 'expo-font'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { textOf } from '../../shared/chat.ts'
import type { AppHost } from '../../shared/host.ts'
import { App } from './App.tsx'
import { getHost } from './host.ts'
import { DEFAULT, LookProvider, useLook, type Look } from './look.tsx'
import { Star } from './parts/Star.tsx'
import { Heading, Words } from './parts/ui.tsx'

export function Root() {
  const [fonts, fontProblem] = useFonts({ Exo2_400Regular, Exo2_600SemiBold })
  const [host, setHost] = useState<AppHost | null>(null)
  const [look, setLook] = useState<Look>(DEFAULT)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    getHost().then(async (found) => {
      setLook({ ...DEFAULT, ...(await found.setting('app', 'look').catch(() => null) as Partial<Look> | null) })
      setHost(found)
    }).catch((error) => setProblem(textOf(error)))
  }, [])
  const ready = host !== null && (fonts || fontProblem !== null)
  return (
    <SafeAreaProvider>
      <LookProvider key={String(ready)} saved={look} host={host}>
        <Bar />
        {ready ? <App host={host} /> : <Start problem={problem} />}
      </LookProvider>
    </SafeAreaProvider>
  )
}

function Bar() { return <StatusBar style={useLook().isDark ? 'light' : 'dark'} /> }

function Start({ problem }: { problem: string }) {
  const { colors } = useLook()
  return (
    <View style={{ flex: 1, backgroundColor: colors.ground, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
      <Star size={96} working={!problem} />
      {!!problem && <ScrollView style={{ flexGrow: 0 }}><Heading>Stella could not start</Heading><Words role="alert" color="problem" selectable>{problem}</Words></ScrollView>}
    </View>
  )
}
