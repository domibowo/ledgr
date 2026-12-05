import { app, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

// A plain log file in the user's data folder, so a problem someone reports can be looked at afterwards.
// It never contains accounting data: only what went wrong and where. Two files of at most 1 MB are kept.

const MAX_BYTES = 1_000_000

export const logDir = () => path.join(app.getPath('userData'), 'logs')
export const logPath = () => path.join(logDir(), 'ledgr.log')

export function log(level: 'info' | 'warn' | 'error', message: string, err?: unknown) {
  // In development (and in the verification scripts) the console is where problems are looked for.
  if (!app.isPackaged && level !== 'info') console.error(`[ledgr] ${message}`, err ?? '')
  try {
    fs.mkdirSync(logDir(), { recursive: true })
    const file = logPath()
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, `${file}.1`)
    const detail = err instanceof Error ? `\n${err.stack ?? err.message}` : err !== undefined ? ` ${String(err)}` : ''
    fs.appendFileSync(file, `${new Date().toISOString()} ${level.toUpperCase()} ${message}${detail}\n`)
  } catch {
    // logging must never be the thing that breaks the app
  }
}

/** Logs crashes and unhandled errors of both processes; a main-process crash also tells the user where the log is. */
export function installCrashLogging() {
  process.on('uncaughtException', err => {
    log('error', 'uncaughtException', err)
    dialog.showErrorBox('Ledgr mengalami kesalahan', `${err.message}\n\nRincian teknis tersimpan di:\n${logPath()}`)
  })
  process.on('unhandledRejection', reason => log('error', 'unhandledRejection', reason instanceof Error ? reason : String(reason)))
  app.on('render-process-gone', (_e, _wc, details) => log('error', `render-process-gone: ${details.reason} (exit ${details.exitCode})`))
  app.on('child-process-gone', (_e, details) => log('error', `child-process-gone: ${details.type} ${details.reason}`))
}
