import { ipcMain, dialog, app, shell } from 'electron'
import { getDb } from '../db'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

export const MAX_SIZE_BYTES = 10 * 1024 * 1024 // 10MB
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

    const added: string[] = []
    const rejected: string[] = []

    for (const src of filePaths) {
      const res = saveAttachment(src, entryId, companyId)
      if (res.ok) added.push(res.name)
      else rejected.push(`${path.basename(src)} (${res.reason})`)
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

// Copies `src` into the app's attachments folder and records it for `entryId`.
// Shared by the file-picker flow above and by documents:attach (a PDF that was
// already read via documents:read and is now being saved as evidence).
export function saveAttachment(
  src: string,
  entryId: string,
  companyId: string,
): { ok: true; name: string } | { ok: false; reason: string } {
  const ext = path.extname(src).toLowerCase()
  if (!ALLOWED_EXT.has(ext)) return { ok: false, reason: 'format tidak didukung' }
  const stat = fs.statSync(src)
  if (stat.size > MAX_SIZE_BYTES) return { ok: false, reason: 'lebih dari 10MB' }

  const dir = attachmentsDir(entryId)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

  const id = randomUUID()
  const destPath = path.join(dir, `${id}${ext}`)
  fs.copyFileSync(src, destPath)

  getDb().prepare(`
    INSERT INTO attachments (id, entry_id, company_id, file_name, stored_path, mime_type, size_bytes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, entryId, companyId, path.basename(src), destPath, mimeFor(ext), stat.size)
  return { ok: true, name: path.basename(src) }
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
