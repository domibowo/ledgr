import { app, BrowserWindow, dialog } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { getDb } from './db'
import { registerCompanyHandlers } from './ipc/companies'
import { registerAccountHandlers } from './ipc/accounts'
import { registerJournalHandlers } from './ipc/journal'
import { registerPeriodHandlers } from './ipc/periods'
import { registerAttachmentHandlers } from './ipc/attachments'
import { registerDocumentHandlers } from './ipc/documents'
import { registerPartyHandlers } from './ipc/parties'
import { registerSubledgerHandlers } from './ipc/subledger'
import { registerImportRepairHandlers } from './ipc/importRepair'
import { registerRecurringHandlers } from './ipc/recurring'
import { registerWithholdingHandlers } from './ipc/withholding'
import { registerDemoHandlers } from './ipc/demo'
import { registerHandbookHandlers } from './ipc/handbook'
import { registerPayrollHandlers } from './ipc/payroll'
import { registerSptMasaHandlers } from './ipc/sptMasa'
import { registerUnifikasiHandlers } from './ipc/unifikasi'
import { registerFixedAssetHandlers } from './ipc/fixedAssets'
import { registerInventoryHandlers } from './ipc/inventory'
import { registerSalesHandlers } from './ipc/sales'
import { registerBudgetHandlers } from './ipc/budgets'
import { registerBankReconciliationHandlers } from './ipc/bankReconciliation'
import { registerReportHandlers } from './ipc/reports'
import { registerEmailHandlers } from './ipc/email'
import { registerDashboardHandlers } from './ipc/dashboard'
import { registerBackupHandlers } from './ipc/backup'
import { registerUpdateHandlers } from './updater'
import { installCrashLogging, log, logPath } from './log'

// Must run before `ready` — drives the app menu bar title, "About"/"Quit" labels,
// and notifications. Packaged builds get this from electron-builder's `productName`
// automatically; `npm run dev` runs the raw Electron binary, which needs it set here.
app.setName('Ledgr')

// Separate data directories for dev vs. a real packaged install — otherwise both
// resolve to the same ~/Library/Application Support/Ledgr folder (since they share
// the app name above), so testing in `npm run dev` on a machine that also has the
// installed app would silently mix dev/test data into a real user's database.
// `npm run dev` keeps Electron's default resolution untouched (preserves existing
// dev data); only a packaged build is redirected to its own clean directory.
if (app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Ledgr-App'))
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The built directory structure
//
// ├─┬─┬ dist
// │ │ └── index.html
// │ │
// │ ├─┬ dist-electron
// │ │ ├── main.js
// │ │ └── preload.mjs
//
process.env.APP_ROOT = path.join(__dirname, '..')

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST  = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

let win: BrowserWindow | null

// The books live in one local SQLite file: a second copy of the app writing to it at the same time is a risk,
// so a second launch just brings the first window forward.
const gotInstanceLock = app.requestSingleInstanceLock()
if (!gotInstanceLock) app.quit()
installCrashLogging()
app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

function createWindow() {
  win = new BrowserWindow({
    icon: path.join(process.env.VITE_PUBLIC, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })

  // The app never opens web pages in its own window: no pop-ups, and no navigation away from the app itself.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (!VITE_DEV_SERVER_URL || !url.startsWith(VITE_DEV_SERVER_URL)) event.preventDefault()
  })
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  // No camera, microphone, location, notifications … are ever needed.
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', (new Date).toLocaleString())
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
    win = null
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.whenReady().then(() => {
  if (!gotInstanceLock) return
  try {
    startApp()
  } catch (err) {
    // A failure this early (the database cannot be opened or migrated …) must not leave a blank window behind.
    log('error', 'startup failed', err)
    if (!app.isPackaged) throw err
    dialog.showErrorBox('Ledgr tidak bisa dimulai', `${err instanceof Error ? err.message : String(err)}\n\nRincian teknis tersimpan di:\n${logPath()}`)
    app.quit()
  }
})

function startApp() {
  log('info', `Ledgr ${app.getVersion()} starting (${process.platform} ${process.arch}, Electron ${process.versions.electron}); log file ${logPath()}`)
  // macOS derives the Dock icon from the running executable, not BrowserWindow's
  // `icon` option — during `npm run dev` that's Electron's own icon unless set here.
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(path.join(process.env.VITE_PUBLIC, 'icon.png'))
  }
  getDb()
  registerCompanyHandlers()
  registerAccountHandlers()
  registerJournalHandlers()
  registerPeriodHandlers()
  registerAttachmentHandlers()
  registerDocumentHandlers()
  registerPartyHandlers()
  registerSubledgerHandlers()
  registerImportRepairHandlers()
  registerRecurringHandlers()
  registerWithholdingHandlers()
  registerDemoHandlers()
  registerHandbookHandlers()
  registerPayrollHandlers()
  registerSptMasaHandlers()
  registerUnifikasiHandlers()
  registerFixedAssetHandlers()
  registerInventoryHandlers()
  registerSalesHandlers()
  registerBudgetHandlers()
  registerBankReconciliationHandlers()
  registerReportHandlers()
  registerEmailHandlers()
  registerDashboardHandlers()
  registerBackupHandlers()
  createWindow()
  if (win) registerUpdateHandlers(win)
}
