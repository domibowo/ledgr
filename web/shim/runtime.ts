// State shared by the browser stand-ins for Electron, Node and better-sqlite3. The worker entry fills it in once
// SQLite has started; the shims read it lazily, so they can be imported before that happens.
import type { SAHPoolUtil } from '@sqlite.org/sqlite-wasm'

type Sqlite3 = Awaited<ReturnType<typeof import('@sqlite.org/sqlite-wasm').default>>

/** What the shims need from the host: the thread that owns the page (downloads, file pickers, reload). */
export type Host = {
  /** Offer bytes to the user as a file download. */
  download(name: string, bytes: Uint8Array): void
  /** Ask the user to pick a file; resolves to null when they cancel. */
  pick(opts: { accept?: string[] }): Promise<{ name: string; bytes: Uint8Array } | null>
  /** Open an HTML document in a print view (used for "PDF" exports: the user saves it from the print dialog). */
  printHtml(html: string): void
  reload(): void
}

export const runtime: {
  sqlite3: Sqlite3 | null
  pool: SAHPoolUtil | null
  host: Host
  /** Where the app thinks the database file is (app.getPath('userData') + data/ledgr.db). */
  dbPath: string
  /** Database bytes waiting to replace the stored database (set by a restore, applied before the reload). */
  pendingImport: Uint8Array | null
  /** The open main database, if any (lets the file shim export its current bytes). */
  live: import('@sqlite.org/sqlite-wasm').Database | null
} = {
  sqlite3: null,
  pool: null,
  host: {
    download() { throw new Error('Unduhan tidak tersedia di lingkungan ini.') },
    async pick() { return null },
    printHtml() { throw new Error('Cetak tidak tersedia di lingkungan ini.') },
    reload() { /* nothing to reload in tests */ },
  },
  dbPath: '',
  pendingImport: null,
  live: null,
}

export const USER_DATA = '/ledgr'
export const POOL_DB_NAME = '/ledgr.db'

export function sqlite(): Sqlite3 {
  if (!runtime.sqlite3) throw new Error('SQLite belum siap.')
  return runtime.sqlite3
}
