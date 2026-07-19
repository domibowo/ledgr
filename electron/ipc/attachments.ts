import { ipcMain, dialog, app, shell } from 'electron'
import { getDb } from '../db'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const MAX_SIZE_BYTES = 10 * 1024 * 1024 // 10MB
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.pdf', '.webp'])

function attachmentsDir(entryId: string) {
  return path.join(app.getPath('userData'), 'attachments', entryId)
}

export function registerAttachmentHandlers() {
  const db = () => getDb()

  ipcMain.handle('attachments:list', (_e, entryId: string) => {
    return db().prepare('SELECT * FROM attachments WHERE entry_id = ? ORDER BY uploaded_at DESC').all(entryId)
  })

  ipcMain.handle('attachments:add', async (_e, entryId: string, companyId: string) => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'Pilih Lampiran Bukti Transaksi',
      filters: [{ name: 'Gambar & PDF', extensions: ['jpg', 'jpeg', 'png', 'webp', 'pdf'] }],
      properties: ['openFile', 'multiSelections'],
    })
    if (canceled || filePaths.length === 0) return { ok: false }

    const dir = attachmentsDir(entryId)
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

    const added: string[] = []
    const rejected: string[] = []

    for (const src of filePaths) {
      const ext = path.extname(src).toLowerCase()
      if (!ALLOWED_EXT.has(ext)) { rejected.push(`${path.basename(src)} (format tidak didukung)`); continue }
      const stat = fs.statSync(src)
      if (stat.size > MAX_SIZE_BYTES) { rejected.push(`${path.basename(src)} (lebih dari 10MB)`); continue }

      const id = randomUUID()
      const storedName = `${id}${ext}`
      const destPath = path.join(dir, storedName)
      fs.copyFileSync(src, destPath)

      db().prepare(`
        INSERT INTO attachments (id, entry_id, company_id, file_name, stored_path, mime_type, size_bytes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, entryId, companyId, path.basename(src), destPath, mimeFor(ext), stat.size)
      added.push(path.basename(src))
    }

    return { ok: true, added, rejected }
  })

  ipcMain.handle('attachments:remove', (_e, id: string) => {
    const row = db().prepare('SELECT * FROM attachments WHERE id = ?').get(id) as { stored_path: string } | undefined
    if (!row) return { ok: true }
    db().prepare('DELETE FROM attachments WHERE id = ?').run(id)
    try { fs.unlinkSync(row.stored_path) } catch { /* file already gone — not fatal */ }
    return { ok: true }
  })

  ipcMain.handle('attachments:open', (_e, id: string) => {
    const row = db().prepare('SELECT * FROM attachments WHERE id = ?').get(id) as { stored_path: string } | undefined
    if (!row) throw new Error('Lampiran tidak ditemukan.')
    return shell.openPath(row.stored_path)
  })
}

function mimeFor(ext: string): string {
  switch (ext) {
    case '.jpg': case '.jpeg': return 'image/jpeg'
    case '.png': return 'image/png'
    case '.webp': return 'image/webp'
    case '.pdf': return 'application/pdf'
    default: return 'application/octet-stream'
  }
}
