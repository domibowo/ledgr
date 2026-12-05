// An in-memory file system for the handlers that read and write files. Three places are special:
//   /__dl/…   writing a file here offers it to the user as a download (what the save dialog returns)
//   /__up/…   files the user picked in the open dialog are placed here
//   the database path   reading/copying it reads/replaces the stored database
import { Buffer } from 'buffer'
import { dirname, join } from './path'
import { runtime, sqlite } from './runtime'

export const DL = '/__dl'
export const UP = '/__up'
/** Bytes starting with this are HTML that the handler "printed to PDF"; see shim/electron.ts. */
export const PRINT_MARKER = '%LEDGR-PRINT-HTML%\n'

const files = new Map<string, Uint8Array>()
const dirs = new Set<string>(['/'])

const enoent = (p: string, op: string) => Object.assign(new Error(`ENOENT: no such file or directory, ${op} '${p}'`), { code: 'ENOENT' })
const toBytes = (data: string | Uint8Array | ArrayBufferView): Uint8Array =>
  typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array((data as ArrayBufferView).buffer)

function exportMainDb(): Uint8Array | null {
  const live = runtime.live
  if (live) return sqlite().capi.sqlite3_js_db_export(live)
  if (runtime.pool) { try { return runtime.pool.exportFile('/ledgr.db') } catch { return null } }
  return files.get(runtime.dbPath) ?? null
}
const isDb = (p: string) => p === runtime.dbPath

function put(p: string, bytes: Uint8Array) {
  if (p.startsWith(DL + '/')) {
    const name = p.slice(DL.length + 1)
    const head = new TextDecoder().decode(bytes.subarray(0, PRINT_MARKER.length))
    if (head === PRINT_MARKER) runtime.host.printHtml(new TextDecoder().decode(bytes.subarray(PRINT_MARKER.length)))
    else runtime.host.download(name, bytes)
    return
  }
  if (isDb(p)) { runtime.pendingImport = bytes; if (!runtime.pool) files.set(p, bytes); return }
  mkdirp(dirname(p))
  files.set(p, bytes)
}
function mkdirp(p: string) {
  let cur = ''
  for (const seg of p.split('/').filter(Boolean)) { cur += '/' + seg; dirs.add(cur) }
}

export const existsSync = (p: string) => files.has(p) || dirs.has(p) || (isDb(p) && exportMainDb() !== null)
export const mkdirSync = (p: string) => { mkdirp(p); return undefined }
export function readFileSync(p: string): Buffer
export function readFileSync(p: string, enc: string): string
export function readFileSync(p: string, enc?: string): Buffer | string {
  const bytes = isDb(p) ? exportMainDb() : files.get(p)
  if (!bytes) throw enoent(p, 'open')
  return enc ? new TextDecoder().decode(bytes) : Buffer.from(bytes)
}
export const writeFileSync = (p: string, data: string | Uint8Array) => put(p, toBytes(data))
export const copyFileSync = (src: string, dest: string) => {
  const bytes = isDb(src) ? exportMainDb() : files.get(src)
  if (!bytes) throw enoent(src, 'copyfile')
  put(dest, new Uint8Array(bytes))
}
export const statSync = (p: string) => {
  const bytes = isDb(p) ? exportMainDb() : files.get(p)
  if (bytes) return { size: bytes.length, mtimeMs: Date.now(), isFile: () => true, isDirectory: () => false }
  if (dirs.has(p)) return { size: 0, mtimeMs: Date.now(), isFile: () => false, isDirectory: () => true }
  throw enoent(p, 'stat')
}
export const readdirSync = (p: string): string[] => {
  const prefix = p.endsWith('/') ? p : p + '/'
  const out = new Set<string>()
  for (const f of [...files.keys(), ...dirs]) if (f.startsWith(prefix) && f !== p) out.add(f.slice(prefix.length).split('/')[0])
  return [...out].filter(Boolean)
}
export const unlinkSync = (p: string) => { if (!files.delete(p)) throw enoent(p, 'unlink') }
export const rmSync = (p: string, o?: { force?: boolean }) => { if (!files.delete(p) && !dirs.delete(p) && !o?.force) throw enoent(p, 'rm') }

export const promises = {
  readFile: async (p: string, enc?: string) => (enc ? readFileSync(p, enc) : readFileSync(p)),
  writeFile: async (p: string, data: string | Uint8Array) => writeFileSync(p, data),
  copyFile: async (a: string, b: string) => copyFileSync(a, b),
  mkdir: async (p: string) => mkdirSync(p),
  stat: async (p: string) => statSync(p),
  unlink: async (p: string) => unlinkSync(p),
  rm: async (p: string, o?: { force?: boolean }) => rmSync(p, o),
}

/** Used by the open-dialog shim: keeps a picked file where the handler will read it. */
export function stagePicked(name: string, bytes: Uint8Array): string {
  const p = join(UP, name)
  mkdirp(UP)
  files.set(p, bytes)
  return p
}
/** Drops everything that is not the database (tests; a fresh session). */
export function resetFs() { files.clear(); dirs.clear(); dirs.add('/') }

export default { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync, readdirSync, unlinkSync, rmSync, promises }
