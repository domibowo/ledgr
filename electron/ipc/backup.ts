import { ipcMain, dialog, app } from 'electron'
import fs from 'node:fs'
import Database from 'better-sqlite3'
import { getDb, getDbPath, closeDb } from '../db'

export function registerBackupHandlers() {
  ipcMain.handle('backup:export', async () => {
    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'Buat Backup Database',
      defaultPath: `ledgr-backup-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'Ledgr Database', extensions: ['db'] }],
    })
    if (canceled || !filePath) return { ok: false }

    // better-sqlite3's .backup() reads via SQLite's own backup API, which
    // produces a consistent snapshot even with WAL mode active — a plain
    // fs.copyFile of the live db could copy a half-checkpointed file.
    await getDb().backup(filePath)
    return { ok: true, filePath }
  })

  ipcMain.handle('backup:restore', async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'Pulihkan dari Backup',
      filters: [{ name: 'Ledgr Database', extensions: ['db'] }],
      properties: ['openFile'],
    })
    if (canceled || !filePaths[0]) return { ok: false }

    const sourcePath = filePaths[0]

    let check: Database.Database | null = null
    try {
      check = new Database(sourcePath, { readonly: true, fileMustExist: true })
      const tables = new Set(
        (check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[])
          .map(r => r.name)
      )
      if (!tables.has('companies') || !tables.has('journal_entries') || !tables.has('migrations')) {
        return { ok: false, error: 'File yang dipilih bukan file backup Ledgr yang valid.' }
      }
    } catch {
      return { ok: false, error: 'File yang dipilih tidak bisa dibaca sebagai database SQLite.' }
    } finally {
      check?.close()
    }

    const target = getDbPath()

    // Safety net: snapshot the current db before overwriting it, in case the
    // chosen backup turns out to be from an incompatible or older schema.
    try {
      await getDb().backup(target.replace(/\.db$/, `.before-restore-${Date.now()}.db`))
    } catch {
      // best-effort only — don't block the restore if this fails
    }

    closeDb()
    fs.copyFileSync(sourcePath, target)
    // Drop stale WAL/SHM sidecar files so the copied db is read as-is, not
    // merged with leftover write-ahead frames from the previous database.
    for (const ext of ['-wal', '-shm']) {
      const p = target + ext
      if (fs.existsSync(p)) fs.rmSync(p)
    }

    app.relaunch()
    app.exit(0)
    return { ok: true }
  })
}
