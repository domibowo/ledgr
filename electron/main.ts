import { app, BrowserWindow } from 'electron'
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
import { registerPayrollHandlers } from './ipc/payroll'
import { registerSptMasaHandlers } from './ipc/sptMasa'
import { registerUnifikasiHandlers } from './ipc/unifikasi'
import { registerFixedAssetHandlers } from './ipc/fixedAssets'
import { registerBudgetHandlers } from './ipc/budgets'
import { registerBankReconciliationHandlers } from './ipc/bankReconciliation'
import { registerReportHandlers } from './ipc/reports'
import { registerEmailHandlers } from './ipc/email'
import { registerDashboardHandlers } from './ipc/dashboard'
import { registerBackupHandlers } from './ipc/backup'
import { registerUpdateHandlers } from './updater'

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

function createWindow() {
  win = new BrowserWindow({
    icon: path.join(process.env.VITE_PUBLIC, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
    },
  })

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
  registerPayrollHandlers()
  registerSptMasaHandlers()
  registerUnifikasiHandlers()
  registerFixedAssetHandlers()
  registerBudgetHandlers()
  registerBankReconciliationHandlers()
  registerReportHandlers()
  registerEmailHandlers()
  registerDashboardHandlers()
  registerBackupHandlers()
  createWindow()
  if (win) registerUpdateHandlers(win)
})
