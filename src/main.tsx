import React from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'

async function start() {
  // The web edition has no preload script: install the database bridge before anything reads `window.db`.
  if (__LEDGR_WEB__) await (await import('../web/bridge')).installWebBridge()
  const { default: App } = await import('./App.tsx')
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
  // Use contextBridge
  window.ipcRenderer?.on('main-process-message', (_event, message) => {
    console.log(message)
  })
}

void start()
