import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Seiten werden einzeln nachgeladen. Wurde die App inzwischen neu veröffentlicht, gibt es die
// alten Dateien nicht mehr – dann einmal neu laden (höchstens alle 10 Sekunden, keine Endlosschleife).
window.addEventListener('vite:preloadError', (e) => {
  try {
    const last = Number(sessionStorage.getItem('schaetzpoker:neu-geladen') ?? 0)
    if (Date.now() - last < 10_000) return
    sessionStorage.setItem('schaetzpoker:neu-geladen', String(Date.now()))
  } catch {
    /* ohne Speicher trotzdem neu laden */
  }
  e.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
