import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { registerPwa } from './pwa'
import { I18nProvider } from './i18n'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
)

// Se um chunk lazy antigo deixar de existir após um deploy, recarrega uma vez
// (protegido contra loop durante 30s) para obter os assets mais recentes.
const PRELOAD_RELOAD_KEY = 'aldeia-viva-preload-reload'
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem(PRELOAD_RELOAD_KEY) ?? 0)
    if (Date.now() - last < 30_000) return
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()))
  } catch { /* sem sessionStorage: tenta recarregar */ }
  event.preventDefault()
  window.location.reload()
})

// PWA: instalação + atualização automática (ver src/pwa.ts)
registerPwa()
