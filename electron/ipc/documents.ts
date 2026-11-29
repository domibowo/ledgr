import { ipcMain, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { extractPdfText, PdfReadError } from '../pdfText'
import { parseDocumentText, type ParsedDocument } from '../documentParser'
import { saveAttachment, MAX_SIZE_BYTES } from './attachments'

type ReadResult =
  | { ok: true; token: string; fileName: string; pageCount: number; lines: string[]; parsed: ParsedDocument }
  | { ok: false; canceled?: boolean; fileName?: string; error?: 'too_large' | 'no_text' | 'password' | 'invalid' }

// A document that has been read stays "pending" so the renderer can later attach the
// original PDF to the journal entry it ended up creating — by opaque token rather than
// by file path, so the renderer never gets to name an arbitrary file to copy.
const MAX_PENDING = 5
const pending = new Map<string, { filePath: string; fileName: string }>()

function remember(filePath: string): string {
  const token = randomUUID()
  pending.set(token, { filePath, fileName: path.basename(filePath) })
  if (pending.size > MAX_PENDING) {
    const oldest = pending.keys().next().value
    if (oldest) pending.delete(oldest)
  }
  return token
}

// Below this many non-space characters a PDF is treated as having no text layer
// (a scan or a photo saved as PDF) — we have no OCR, so there is nothing to read.
const MIN_TEXT_CHARS = 20

export function registerDocumentHandlers() {
  ipcMain.handle('documents:read', async (): Promise<ReadResult> => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'Pilih Dokumen untuk Dibaca',
      filters: [{ name: 'Dokumen PDF', extensions: ['pdf'] }],
      properties: ['openFile'],
    })
    if (canceled || filePaths.length === 0) return { ok: false, canceled: true }

    const filePath = filePaths[0]
    const fileName = path.basename(filePath)

    let bytes: Buffer
    try {
      if (fs.statSync(filePath).size > MAX_SIZE_BYTES) return { ok: false, fileName, error: 'too_large' }
      bytes = fs.readFileSync(filePath)
    } catch {
      // Picked, then moved/deleted or unreadable (permissions) before we got to it.
      return { ok: false, fileName, error: 'invalid' }
    }

    try {
      const { lines, pageCount } = await extractPdfText(new Uint8Array(bytes))
      if (lines.join('').replace(/\s/g, '').length < MIN_TEXT_CHARS) {
        return { ok: false, fileName, error: 'no_text' }
      }
      return {
        ok: true,
        token: remember(filePath),
        fileName,
        pageCount,
        lines,
        parsed: parseDocumentText(lines),
      }
    } catch (err) {
      if (err instanceof PdfReadError) return { ok: false, fileName, error: err.code }
      throw err
    }
  })

  ipcMain.handle('documents:attach', (_e, token: string, entryId: string, companyId: string) => {
    const doc = pending.get(token)
    if (!doc) return { ok: false }
    const res = saveAttachment(doc.filePath, entryId, companyId)
    if (res.ok) pending.delete(token)
    return { ok: res.ok }
  })
}
