// Mounts the app; sets the theme from the persisted store before the first frame, so a light theme never flashes dark.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/global.css'

try {
  const t = JSON.parse(localStorage.getItem('csb') || '{}')?.state?.theme
  if (t) document.documentElement.dataset.theme = t
} catch { /* no storage: default theme */ }

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

// dev only: the store for scripted checks (B78 evidence); not in dist/
if (import.meta.env.DEV) (window as unknown as { __csb: unknown }).__csb = (await import('./store')).useStore
