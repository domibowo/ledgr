/* eslint-disable @typescript-eslint/no-explicit-any */
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { beforeAll, describe, expect, it } from 'vitest'
import './polyfill'
import { registerWebHandlers } from './handlers'
import { getDb, getDbPath, closeDb } from '../electron/db'
import Database from './shim/better-sqlite3'
import { invoke, hasHandler } from './shim/electron'
import { runtime } from './shim/runtime'
import { resetFs } from './shim/fs'

const downloads: { name: string; bytes: Uint8Array }[] = []
const printed: string[] = []
let reloads = 0
let nextPick: { name: string; bytes: Uint8Array } | null = null

beforeAll(async () => {
  runtime.sqlite3 = await sqlite3InitModule()
  runtime.pool = null
  runtime.dbPath = getDbPath()
  runtime.host = {
    download: (name, bytes) => { downloads.push({ name, bytes: new Uint8Array(bytes) }) },
    pick: async () => nextPick,
    printHtml: html => { printed.push(html) },
    reload: () => { reloads++ },
  }
  resetFs()
  registerWebHandlers()
})

const call = <T = any>(ch: string, ...a: unknown[]) => invoke(ch, a) as Promise<T>
let C = ''

describe('SQLite WebAssembly adapter (the better-sqlite3 contract the handlers rely on)', () => {
  const db = () => new Database(':memory:x')
  it('matches better-sqlite3 binding rules', () => {
    runtime.dbPath = '/ledgr/data/ledgr.db'
    const d = new Database(runtime.dbPath)
    d.exec('CREATE TABLE t(a INTEGER, b TEXT, c REAL, d BLOB)')
    const ins = d.prepare('INSERT INTO t VALUES (@a, @b, ?, ?)')
    expect(() => ins.run({ a: 1 }, 2, Buffer.from('x'))).toThrow(/Missing named parameter "b"/)
    expect(() => d.prepare('INSERT INTO t VALUES (?, ?, ?, ?)').run(1, 'x', 2.5)).toThrow(/Too few/)
    expect(() => d.prepare('INSERT INTO t VALUES (?, ?, ?, ?)').run(1, 'x', 2.5, null, 5)).toThrow(/Too many/)
    expect(() => d.prepare('INSERT INTO t VALUES (?, ?, ?, ?)').run(true, 'x', 1, null)).toThrow(/can only bind/)
    expect(() => d.prepare('INSERT INTO t VALUES (?, ?, ?, ?)').run(undefined, 'x', 1, null)).toThrow(/can only bind/)
    const r = d.prepare('INSERT INTO t VALUES (@a, @b, ?, ?)').run({ a: 7, b: 'hi' }, 1.5, Buffer.from([1, 2]))
    expect(r.changes).toBe(1)
    expect(r.lastInsertRowid).toBe(1)
    const row = d.prepare('SELECT * FROM t').get() as Record<string, unknown>
    expect(row).toMatchObject({ a: 7, b: 'hi', c: 1.5 })
    expect(Buffer.isBuffer(row.d)).toBe(true)
    expect(d.prepare('SELECT * FROM t WHERE a = 99').get()).toBeUndefined()
    expect(d.prepare('SELECT a FROM t').all()).toEqual([{ a: 7 }])
    d.close()
    void db
  })
  it('transactions commit, roll back, and nest as savepoints', () => {
    const d = new Database('/some/other.db')
    d.exec('CREATE TABLE n(x INTEGER)')
    const add = d.prepare('INSERT INTO n VALUES (?)')
    d.transaction(() => { add.run(1); add.run(2) })()
    expect(() => d.transaction(() => { add.run(3); throw new Error('boom') })()).toThrow('boom')
    d.transaction(() => {
      add.run(4)
      expect(() => d.transaction(() => { add.run(5); throw new Error('inner') })()).toThrow('inner')
      add.run(6)
    })()
    expect(d.prepare('SELECT x FROM n ORDER BY x').all().map(r => r.x)).toEqual([1, 2, 4, 6])
    expect(d.pragma('foreign_keys = ON')).toBeDefined()
    expect(d.pragma('foreign_keys', { simple: true })).toBe(1)
    d.close()
  })
})

describe('handlers on the web adapter', () => {
  it('starts empty and unavailable features say so', async () => {
    expect(await call('companies:list')).toEqual([])
    expect(await call('app:is-packaged')).toBe(true)
    expect(await call('attachments:list', 'x')).toEqual([])
    expect(hasHandler('attachments:add')).toBe(false)
    await expect(call('attachments:add', 'x', 'y')).rejects.toThrow(/belum tersedia di edisi web/)
    await expect(call('documents:read')).rejects.toThrow(/belum tersedia di edisi web/)
    await expect(call('email:send', {})).rejects.toThrow(/belum tersedia di edisi web/)
  })

  it('seeds the sample company and its books balance', async () => {
    const seeded = await call('demo:seed')
    C = seeded.companyId
    expect(seeded).toMatchObject({ ok: true, accounts: 34, employees: 10, payrollRuns: 11 })
    const bad = getDb().prepare(`SELECT e.id FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id
      WHERE e.company_id = ? GROUP BY e.id HAVING ROUND(SUM(CASE WHEN l.type = 'DEBIT' THEN l.amount ELSE -l.amount END), 2) <> 0`).all(C)
    expect(bad).toEqual([])
    const bs = await call('reports:balance-sheet', C, 11, 2026)
    expect(JSON.stringify(bs)).toContain('currentAssets')
    const tb = await call('reports:trial-balance-summary', C, 11, 2026)
    expect(tb).toBeTruthy()
    expect(await call('companies:list')).toHaveLength(1)
    await expect(call('demo:seed')).rejects.toThrow(/sudah ada/)
  })

  it('saves a journal entry whose optional fields (reference, line description) were left blank', async () => {
    const accounts = await call<{ id: string }[]>('accounts:list', C)
    const [a, b] = accounts
    const id = 'je-blank-optionals'
    // The form sends `undefined` for blank optional fields, as the page does; SQLite can only bind null for "no value".
    const entry = { id, company_id: C, period_id: null, entry_number: 'JE-BLANK-001', date: '2026-11-20', description: 'Uji kolom kosong', reference: undefined, entry_type: 'MANUAL', is_posted: 0 }
    const line = (lid: string, account_id: string, type: string, n: number) => ({ id: lid, entry_id: id, account_id, type, amount: 1000, description: undefined, sort_order: n, party_id: null, due_date: null, wh: null })
    await call('journal:upsert', entry, [line('l1', a.id, 'DEBIT', 1), line('l2', b.id, 'CREDIT', 2)])
    const saved = await call('journal:get', id)
    expect(saved).toMatchObject({ entry_number: 'JE-BLANK-001', reference: null })
    expect(saved.lines.map((l: { description: unknown }) => l.description)).toEqual([null, null])
  })

  it('a draft entry can be edited and deleted; the PPh details survive an edit, a posted or locked entry is refused', async () => {
    const accounts = await call<{ id: string; sub_type: string | null }[]>('accounts:list', C)
    const pph = accounts.find(a => a.sub_type === 'PPH_PAYABLE')!
    const bank = accounts.find(a => a.sub_type === 'CASH_BANK')!
    const types = await call<{ id: string; rate: number | null; is_active: number }[]>('withholding:types', C)
    const type = types.find(x => x.is_active === 1 && x.rate === 2)!
    const id = 'je-edit-1'
    const entry = (over: Record<string, unknown> = {}) => ({ id, company_id: C, period_id: null, entry_number: 'JE-EDIT-001', date: '2026-12-05', description: 'Bayar jasa', reference: 'REF-1', entry_type: 'MANUAL', is_posted: 0, ...over })
    const line = (lid: string, account_id: string, type: string, amount: number, n: number, extra: Record<string, unknown> = {}) => ({ id: lid, entry_id: id, account_id, type, amount, description: undefined, sort_order: n, party_id: null, due_date: null, ...extra })
    await call('journal:upsert', entry(), [line('le-1', bank.id, 'DEBIT', 20_000, 1), line('le-2', pph.id, 'CREDIT', 20_000, 2, { wh: { type_id: type.id, base: 1_000_000, party_id: null } })])

    // what the edit form loads: the line carries its PPh details
    const loaded = await call('journal:get', id)
    expect(loaded.lines[1].wh).toEqual({ type_id: type.id, base: 1_000_000, party_id: null })
    expect(loaded.lines[0].wh).toBeNull()

    // give the PPh record a proof number, then save the entry again unchanged: the number must be kept
    const rec = (await call<{ id: string; entry_id: string }[]>('withholding:list', C, 'WITHHELD', null)).find(r => r.entry_id === id)!
    await call('withholding:set-proof', rec.id, 'BPPU-123', '2026-12-06')
    await call('journal:upsert', entry({ description: 'Bayar jasa (diubah)' }), [line('le-1', bank.id, 'DEBIT', 20_000, 1), line('le-2', pph.id, 'CREDIT', 20_000, 2, loaded.lines[1].wh ? { wh: loaded.lines[1].wh } : {})])
    expect((await call('journal:get', id)).description).toBe('Bayar jasa (diubah)')
    const after = (await call<{ entry_id: string; proof_number: string | null }[]>('withholding:list', C, 'WITHHELD', null)).filter(r => r.entry_id === id)
    expect(after).toHaveLength(1)
    expect(after[0].proof_number).toBe('BPPU-123')

    // delete: the entry and its PPh record go; a posted entry is refused
    await call('journal:post', id)
    await expect(call('journal:delete', id)).rejects.toThrow(/sudah diposting/)
    await call('journal:unpost', id)
    await call('journal:delete', id)
    expect(await call('journal:get', id)).toBeNull()
    expect((await call<{ entry_id: string }[]>('withholding:list', C, 'WITHHELD', null)).filter(r => r.entry_id === id)).toEqual([])

    // an entry in a closed period can be neither edited nor deleted
    const p = await call('periods:create', { company_id: C, name: 'Jan 2027', start_date: '2027-01-01', end_date: '2027-01-31' })
    await call('journal:upsert', entry({ id: 'je-edit-2', entry_number: 'JE-EDIT-002', date: '2027-01-15' }), [line('lc-1', bank.id, 'DEBIT', 5, 1, { entry_id: 'je-edit-2' }), line('lc-2', accounts[0].id === bank.id ? accounts[1].id : accounts[0].id, 'CREDIT', 5, 2, { entry_id: 'je-edit-2' })])
    await call('periods:close', p.id)
    await expect(call('journal:delete', 'je-edit-2')).rejects.toThrow(/sudah ditutup/)
    await call('periods:reopen', p.id)
    await call('journal:delete', 'je-edit-2')
    await call('periods:delete', p.id)
  })

  it('an Excel import saved as drafts can be reviewed, edited, deleted or posted; the default stays posted', async () => {
    const accounts = await call<{ id: string; sub_type: string | null }[]>('accounts:list', C)
    const bank = accounts.find(a => a.sub_type === 'CASH_BANK')!
    const other = accounts.find(a => a.id !== bank.id && a.sub_type !== 'CASH_BANK')!
    const entry = (id: string, no: string, is_posted: number) => ({ id, company_id: C, period_id: null, entry_number: no, date: '2026-12-07', description: 'Impor ' + no, entry_type: 'IMPORT', is_posted })
    const lines = (id: string) => [
      { id: id + '-a', entry_id: id, account_id: bank.id, type: 'DEBIT', amount: 750, description: null, sort_order: 0, party_id: null, due_date: null },
      { id: id + '-b', entry_id: id, account_id: other.id, type: 'CREDIT', amount: 750, description: null, sort_order: 1, party_id: null, due_date: null },
    ]
    await call('journal:bulk-insert', [entry('imp-draft', 'IMP-D', 0), entry('imp-posted', 'IMP-P', 1)], [...lines('imp-draft'), ...lines('imp-posted')])
    expect((await call('journal:get', 'imp-draft')).is_posted).toBe(0)
    expect((await call('journal:get', 'imp-posted')).is_posted).toBe(1)

    // the draft can be corrected through the normal edit path, then posted
    await call('journal:upsert', { ...entry('imp-draft', 'IMP-D', 0), reference: null, description: 'Impor diperbaiki' }, lines('imp-draft'))
    expect((await call('journal:get', 'imp-draft')).description).toBe('Impor diperbaiki')
    await call('journal:post', 'imp-draft')
    expect((await call('journal:get', 'imp-draft')).is_posted).toBe(1)

    // a posted import is refused for delete; a draft one can go
    await expect(call('journal:delete', 'imp-posted')).rejects.toThrow(/sudah diposting/)
    await call('journal:bulk-insert', [entry('imp-draft2', 'IMP-D2', 0)], lines('imp-draft2'))
    await call('journal:delete', 'imp-draft2')
    expect(await call('journal:get', 'imp-draft2')).toBeNull()
    await call('journal:unpost', 'imp-posted'); await call('journal:delete', 'imp-posted')
    await call('journal:unpost', 'imp-draft'); await call('journal:delete', 'imp-draft')
  })

  it('an Excel import row without a reference (the UI sends it as undefined) is saved, not rejected', async () => {
    const accounts = await call<{ id: string; sub_type: string | null }[]>('accounts:list', C)
    const bank = accounts.find(a => a.sub_type === 'CASH_BANK')!
    const other = accounts.find(a => a.id !== bank.id && a.sub_type !== 'CASH_BANK')!
    const id = 'imp-noref'
    const entry = { id, company_id: C, period_id: null, entry_number: 'IMP-NOREF', date: '2026-12-08', description: 'Tanpa referensi', reference: undefined, entry_type: 'IMPORT', is_posted: 0 }
    const lines = [
      { id: id + '-a', entry_id: id, account_id: bank.id, type: 'DEBIT', amount: 100, sort_order: 0, party_id: null, due_date: null },
      { id: id + '-b', entry_id: id, account_id: other.id, type: 'CREDIT', amount: 100, description: undefined, sort_order: 1, party_id: null, due_date: null },
    ]
    await call('journal:bulk-insert', [entry], lines)
    const saved = await call('journal:get', id)
    expect(saved.entry_number).toBe('IMP-NOREF')
    expect(saved.reference ?? null).toBeNull()
    expect(saved.lines).toHaveLength(2)
    await call('journal:delete', id)
  })

  it('exports Excel as a download (a real xlsx archive)', async () => {
    downloads.length = 0
    const res = await call('reports:export', C, 'PROFIT_LOSS', 'November 2026', 11, 2026, 'xlsx')
    expect(res.ok).toBe(true)
    expect(downloads).toHaveLength(1)
    expect(downloads[0].name).toMatch(/\.xlsx$/)
    expect([...downloads[0].bytes.slice(0, 2)]).toEqual([0x50, 0x4b]) // "PK": a zip
  })

  it('"PDF" export hands the HTML to the print view instead of downloading', async () => {
    downloads.length = 0; printed.length = 0
    const res = await call('reports:export', C, 'BALANCE_SHEET', 'November 2026', 11, 2026, 'pdf')
    expect(res.ok).toBe(true)
    expect(downloads).toHaveLength(0)
    expect(printed).toHaveLength(1)
    expect(printed[0]).toContain('<html')
  })

  it('payroll and withholding queries run', async () => {
    const runs = await call('payroll:runs', C)
    expect(runs.length).toBeGreaterThan(0)
    const types = await call('withholding:types', C)
    expect(types.length).toBeGreaterThan(0)
    const list = await call('withholding:list', C, 'WITHHELD', null)
    expect(Array.isArray(list)).toBe(true)
  })

  it('backup downloads a valid database, and restoring it brings the data back', async () => {
    downloads.length = 0
    const out = await call('backup:export')
    expect(out.ok).toBe(true)
    expect(downloads[0].name).toMatch(/^ledgr-backup-.*\.db$/)
    const backup = downloads[0].bytes
    expect(new TextDecoder().decode(backup.slice(0, 15))).toBe('SQLite format 3')

    // wipe the data, then restore from the backup file
    await call('companies:delete', C)
    expect(await call('companies:list')).toEqual([])
    nextPick = { name: 'ledgr-backup.db', bytes: backup }
    reloads = 0
    const res = await call('backup:restore')
    expect(res).toEqual({ ok: true })
    expect(reloads).toBe(1)
    expect(await call('companies:list')).toHaveLength(1)
    closeDb()
  })

  it('refuses a restore file that is not a Ledgr database', async () => {
    nextPick = { name: 'junk.db', bytes: new TextEncoder().encode('this is not sqlite at all, just text'.repeat(40)) }
    const res = await call('backup:restore')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/bukan|tidak bisa dibaca/)
    nextPick = null
    expect(await call('backup:restore')).toEqual({ ok: false })
  })
})
