import { BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * Prints an HTML document to PDF with Chromium's own print engine (the page size and orientation come from the
 * document's @page rule), so no extra library is needed and the
 * text stays selectable. The HTML is written to a temporary file and loaded in a window that is never shown,
 * has no scripts and cannot reach the network.
 */
export async function htmlToPdf(html: string, opts: { footerLeft?: string } = {}): Promise<Buffer> {
  const file = path.join(os.tmpdir(), `ledgr-report-${randomUUID()}.html`)
  fs.writeFileSync(file, html, 'utf8')
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, webSecurity: true } })
  try {
    await win.loadFile(file)
    const left = (opts.footerLeft ?? 'Ledgr').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    return await win.webContents.printToPDF({
      pageSize: 'A4', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true,
      margins: { top: 0.55, bottom: 0.7, left: 0.55, right: 0.55 },
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:8px;color:#7b8794;padding:0 40px;display:flex;justify-content:space-between;font-family:Helvetica,Arial,sans-serif"><span>${left}</span><span>Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></span></div>`,
    })
  } finally {
    win.destroy()
    try { fs.unlinkSync(file) } catch { /* the temp file is only a convenience; the OS cleans it up */ }
  }
}
