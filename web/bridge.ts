// The page side of the web edition: starts the worker that owns the database and exposes the same `window.db`
// the desktop preload script does, so the renderer cannot tell the difference. Also performs what the handlers
// ask of the page: file downloads, file pickers, the print view and reloads.
import { createDbBridge } from '../electron/bridge'
import type { FromWorker, ToWorker } from './protocol'

const LOCK = 'ledgr-database'

/** A plain message in place of the app, for failures before React exists (no OPFS, database open elsewhere…). */
function fatal(title: string, body: string): never {
  const root = document.getElementById('root') ?? document.body
  root.innerHTML = ''
  const box = document.createElement('div')
  box.style.cssText = 'max-width:520px;margin:12vh auto;padding:24px;font:14px/1.6 system-ui,sans-serif;color:#1a252f;border:1px solid #d5d8dc;border-radius:12px;background:#fff'
  const h = document.createElement('h1'); h.textContent = title; h.style.cssText = 'font-size:18px;margin:0 0 8px'
  const p = document.createElement('p'); p.textContent = body; p.style.margin = '0'
  box.append(h, p); root.append(box)
  throw new Error(`${title}: ${body}`)
}

function download(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]))
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

function pickFile(accept: string[]): Promise<{ name: string; bytes: Uint8Array } | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    if (accept.length) input.accept = accept.join(',')
    input.onchange = async () => {
      const f = input.files?.[0]
      resolve(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

/** Opens the report in the browser's print view, where "Save as PDF" is one of the destinations. */
function printHtml(html: string) {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.srcdoc = html
  frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print() }
  document.body.append(frame)
  setTimeout(() => frame.remove(), 5 * 60_000)
}

export async function installWebBridge(): Promise<void> {
  if (!('storage' in navigator) || typeof navigator.storage.getDirectory !== 'function' || typeof Worker === 'undefined') {
    fatal('Browser tidak didukung', 'Edisi web Ledgr menyimpan data di penyimpanan pribadi browser (OPFS). Gunakan Chrome, Edge, Firefox, atau Safari versi terbaru, bukan mode penyamaran/privat.')
  }

  // One tab at a time: the database file can only be opened by one place.
  const free = await new Promise<boolean>(resolve => {
    void navigator.locks.request(LOCK, { ifAvailable: true }, lock => { resolve(!!lock); return lock ? new Promise<void>(() => {}) : undefined })
  })
  if (!free) fatal('Ledgr sudah terbuka di tab lain', 'Data hanya bisa dibuka oleh satu tab dalam satu waktu. Tutup tab lainnya, lalu muat ulang halaman ini.')

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  let seq = 0

  const ready = new Promise<void>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      switch (m.type) {
        case 'ready': resolve(); break
        case 'init-error': reject(Object.assign(new Error(m.message), { kind: m.kind })); break
        case 'result': {
          const p = pending.get(m.id); pending.delete(m.id)
          if (!p) break
          if (m.ok) p.resolve(m.value); else p.reject(new Error(m.message))
          break
        }
        case 'download': download(m.name, m.bytes); break
        case 'print': printHtml(m.html); break
        case 'reload': location.reload(); break
        case 'pick':
          void pickFile(m.accept).then(file => worker.postMessage({ type: 'picked', id: m.id, file } satisfies ToWorker))
          break
      }
    }
    worker.onerror = e => reject(new Error(e.message || 'Worker gagal dimuat.'))
  })

  try { await ready } catch (err) {
    const kind = (err as { kind?: string }).kind
    if (kind === 'locked') fatal('Ledgr sudah terbuka di tab lain', 'Data hanya bisa dibuka oleh satu tab dalam satu waktu. Tutup tab lainnya, lalu muat ulang halaman ini.')
    if (kind === 'unsupported') fatal('Browser tidak didukung', 'Browser ini tidak mengizinkan penyimpanan pribadi (OPFS) yang dibutuhkan edisi web. Coba Chrome, Edge, Firefox, atau Safari versi terbaru, di luar mode privat.')
    fatal('Database tidak bisa dibuka', (err as Error).message)
  }

  // Ask the browser not to evict the data when storage is tight (best effort; some browsers decide on their own).
  void navigator.storage.persist?.()

  // Handlers report where they "saved" a file; in the browser that is a download, so say so instead of a fake path.
  const humanise = (value: unknown): unknown => {
    const v = value as { filePath?: unknown } | null
    if (v && typeof v === 'object' && typeof v.filePath === 'string' && v.filePath.startsWith('/__dl/')) {
      return { ...v, filePath: `${v.filePath.slice('/__dl/'.length)} (folder Unduhan browser / Downloads)` }
    }
    return value
  }

  const ipc = {
    invoke: (channel: string, ...args: unknown[]) => new Promise<unknown>((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve: v => resolve(humanise(v)), reject })
      worker.postMessage({ type: 'invoke', id, channel, args } satisfies ToWorker)
    }),
    on: () => undefined,
    off: () => undefined,
  }
  const w = window as unknown as { db: unknown; ipcRenderer: unknown }
  w.db = createDbBridge(ipc)
  w.ipcRenderer = { ...ipc, send: () => undefined }
}
