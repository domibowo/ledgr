import { app, shell, ipcMain, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

const GITHUB_REPO = 'domibowo/ledgr'

export type UpdateStatus =
  | { state: 'checking' }
  | { state: 'not-available' }
  | { state: 'available'; version: string; manual: true; releaseUrl: string }
  | { state: 'downloading'; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }

let mainWindow: BrowserWindow | null = null

function send(status: UpdateStatus) {
  mainWindow?.webContents.send('update:status', status)
}

function isNewer(latest: string, current: string) {
  const a = latest.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const na = a[i] ?? 0
    const nb = b[i] ?? 0
    if (na !== nb) return na > nb
  }
  return false
}

// Windows: NSIS installs don't require code signing to run electron-updater's
// silent background download/install flow, so we drive the full auto-update
// pipeline via electron-updater + the GitHub provider (configured in
// electron-builder.json5's `publish` block).
function setupWindowsAutoUpdate() {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false

  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }))
  autoUpdater.on('update-not-available', () => send({ state: 'not-available' }))
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => send({ state: 'downloaded', version: info.version }))
  autoUpdater.on('error', (err) => send({ state: 'error', message: err.message }))
}

// macOS/Linux: an unsigned app bundle can't use Squirrel's auto-download/install
// pipeline (it verifies code signatures before applying an update), so instead
// we just compare against GitHub's latest release tag and hand the user a link —
// no silent install.
async function checkManually() {
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`)
    if (!res.ok) throw new Error(`GitHub API mengembalikan status ${res.status}`)
    const data = await res.json() as { tag_name: string; html_url: string }
    const latest = data.tag_name.replace(/^v/, '')
    const current = app.getVersion()
    if (isNewer(latest, current)) {
      send({ state: 'available', version: latest, manual: true, releaseUrl: data.html_url })
    } else {
      send({ state: 'not-available' })
    }
  } catch (err) {
    send({ state: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

async function runCheck() {
  if (!app.isPackaged) {
    send({ state: 'error', message: 'Pengecekan update hanya tersedia pada aplikasi yang sudah di-install, bukan mode development.' })
    return
  }
  send({ state: 'checking' })
  if (process.platform === 'win32') {
    try {
      await autoUpdater.checkForUpdates()
    } catch (err) {
      send({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  } else {
    await checkManually()
  }
}

export function registerUpdateHandlers(win: BrowserWindow) {
  mainWindow = win

  if (process.platform === 'win32') setupWindowsAutoUpdate()

  ipcMain.handle('update:check', () => runCheck())
  ipcMain.handle('update:install', () => autoUpdater.quitAndInstall())
  // Only the project's own release pages: the URL comes from the renderer, so it is checked here.
  ipcMain.handle('update:open-release-page', (_e, url: string) => {
    let parsed: URL
    try { parsed = new URL(String(url)) } catch { throw new Error('Alamat rilis tidak valid.') }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || !parsed.pathname.startsWith(`/${GITHUB_REPO}/`)) {
      throw new Error('Alamat ini bukan halaman rilis Ledgr.')
    }
    return shell.openExternal(parsed.toString())
  })
  ipcMain.handle('app:get-version', () => app.getVersion())
  ipcMain.handle('app:is-packaged', () => app.isPackaged)

  if (app.isPackaged) {
    // Delay so the renderer has mounted its 'update:status' listener before we fire.
    setTimeout(() => { runCheck() }, 5000)
  }
}
