import '@fontsource-variable/exo-2'
import './styles/base.css'
import './styles/controls.css'
import './styles/layout.css'
import './styles/chat.css'
import './styles/pages.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { getHost } from './host.ts'
import { applyLook, savedLook } from './look.ts'

applyLook(savedLook())
const host = await getHost()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App host={host} />
  </StrictMode>,
)
