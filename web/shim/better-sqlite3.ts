// A browser stand-in for the part of better-sqlite3 that Ledgr's handlers use, running on SQLite compiled to
// WebAssembly. It copies better-sqlite3's behaviour where the handlers could notice: synchronous calls,
// rows as plain objects, numbers for integers, strict binding rules (no booleans/undefined), named
// parameters without their prefix, nested transactions as savepoints, and its error messages for bad binding.
import type { Database as WasmDb, PreparedStatement } from '@sqlite.org/sqlite-wasm'
import { Buffer } from 'buffer'
import fs, { writeFileSync } from './fs'
import { POOL_DB_NAME, runtime, sqlite } from './runtime'

type Bindable = number | string | bigint | Uint8Array | null
type Row = Record<string, unknown>

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Uint8Array) && !(v instanceof Date)

function coerce(v: unknown): Bindable {
  if (v === null) return null
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint' || v instanceof Uint8Array) return v
  throw new TypeError('SQLite3 can only bind numbers, strings, bigints, buffers, and null')
}

function fromSqlite(v: unknown): unknown {
  if (typeof v === 'bigint') return Number(v)
  if (v instanceof Uint8Array) return Buffer.from(v)
  return v
}

// Statements are garbage-collected in better-sqlite3; here a registry finalizes the ones nobody references any more.
const registry = new FinalizationRegistry<PreparedStatement>(stmt => { try { if (stmt.pointer) stmt.finalize() } catch { /* the database is already closed */ } })

class Statement {
  private stmt: PreparedStatement
  constructor(private db: Database, readonly source: string, stmt: PreparedStatement) {
    this.stmt = stmt
    registry.register(this, stmt)
  }

  private bindAll(args: unknown[]) {
    const stmt = this.stmt
    const capi = sqlite().capi
    const count = stmt.parameterCount
    stmt.clearBindings()
    const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as unknown[]) : args
    const named = flat.find(isPlainObject)
    const positional = flat.filter(a => !isPlainObject(a))
    let next = 1
    for (let i = 1; i <= count; i++) {
      const name = capi.sqlite3_bind_parameter_name(stmt, i)
      if (name && /^[:@$]/.test(name)) {
        const key = name.slice(1)
        if (!named || !(key in named)) throw new RangeError(`Missing named parameter "${key}"`)
        stmt.bind(i, coerce(named[key]))
      } else {
        if (next > positional.length) throw new RangeError('Too few parameter values were provided')
        stmt.bind(i, coerce(positional[next - 1]))
        next++
      }
    }
    if (next - 1 < positional.length) throw new RangeError('Too many parameter values were provided')
  }

  private row(): Row {
    const stmt = this.stmt
    const out: Row = {}
    for (let i = 0; i < stmt.columnCount; i++) out[stmt.getColumnName(i)] = fromSqlite(stmt.get(i))
    return out
  }

  get(...args: unknown[]): Row | undefined {
    this.bindAll(args)
    try { return this.stmt.step() ? this.row() : undefined } finally { this.stmt.reset(true) }
  }
  all(...args: unknown[]): Row[] {
    this.bindAll(args)
    const rows: Row[] = []
    try { while (this.stmt.step()) rows.push(this.row()) } finally { this.stmt.reset(true) }
    return rows
  }
  run(...args: unknown[]): { changes: number; lastInsertRowid: number } {
    this.bindAll(args)
    try { while (this.stmt.step()) { /* a statement that returns rows is run to the end */ } } finally { this.stmt.reset(true) }
    const raw = this.db.raw
    return { changes: raw.changes(), lastInsertRowid: Number(sqlite().capi.sqlite3_last_insert_rowid(raw)) }
  }
}

let savepointSeq = 0

export class Database {
  raw: WasmDb
  readonly name: string
  open = true
  private depth = 0

  constructor(path: string, opts: { readonly?: boolean; fileMustExist?: boolean } = {}) {
    const s = sqlite()
    this.name = path
    if (path === runtime.dbPath) {
      if (runtime.pool) this.raw = new runtime.pool.OpfsSAHPoolDb(POOL_DB_NAME)
      else {
        this.raw = new s.oo1.DB(':memory:', 'c')
        if (fs.existsSync(path)) deserializeInto(this.raw, fs.readFileSync(path))
      }
      runtime.live = this.raw
      return
    }
    // Any other path is a database file the user supplied (restore check): read it from the virtual file system.
    if (!fs.existsSync(path)) {
      if (opts.fileMustExist) throw new Error(`unable to open database file`)
      this.raw = new s.oo1.DB(':memory:', 'c')
      return
    }
    this.raw = new s.oo1.DB(':memory:', 'c')
    deserializeInto(this.raw, fs.readFileSync(path))
    if (opts.readonly) this.raw.exec('PRAGMA query_only = ON')
  }

  prepare(sql: string): Statement {
    return new Statement(this, sql, this.raw.prepare(sql))
  }

  exec(sql: string): this {
    this.raw.exec(sql)
    return this
  }

  pragma(source: string, opts: { simple?: boolean } = {}): unknown {
    const rows = this.prepare(`PRAGMA ${source}`).all()
    if (opts.simple) return rows[0] ? Object.values(rows[0])[0] : undefined
    return rows
  }

  transaction<A extends unknown[], R>(fn: (...args: A) => R) {
    const run = (...args: A): R => {
      const nested = this.depth > 0
      const sp = `sp_${++savepointSeq}`
      this.raw.exec(nested ? `SAVEPOINT ${sp}` : 'BEGIN')
      this.depth++
      try {
        const out = fn(...args)
        this.depth--
        this.raw.exec(nested ? `RELEASE ${sp}` : 'COMMIT')
        return out
      } catch (err) {
        this.depth--
        try { this.raw.exec(nested ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK') } catch { /* already rolled back */ }
        throw err
      }
    }
    return Object.assign(run, { default: run, deferred: run, immediate: run, exclusive: run })
  }

  async backup(dest: string): Promise<{ totalPages: number; remainingPages: number }> {
    writeFileSync(dest, sqlite().capi.sqlite3_js_db_export(this.raw))
    return { totalPages: 0, remainingPages: 0 }
  }

  get inTransaction() { return this.depth > 0 }

  close(): this {
    if (!this.open) return this
    this.open = false
    if (runtime.live === this.raw) runtime.live = null
    this.raw.close()
    return this
  }
}

function deserializeInto(db: WasmDb, input: Uint8Array) {
  const s = sqlite()
  const bytes = new Uint8Array(input) // a plain copy: Buffer subclasses confuse the allocator
  const ptr = s.wasm.allocFromTypedArray(bytes)
  const rc = s.capi.sqlite3_deserialize(db, 'main', ptr, bytes.length, bytes.length, s.capi.SQLITE_DESERIALIZE_FREEONCLOSE | s.capi.SQLITE_DESERIALIZE_RESIZEABLE)
  if (rc !== 0) throw new Error(`Database tidak bisa dibaca (sqlite rc=${rc}).`)
}

export default Database
