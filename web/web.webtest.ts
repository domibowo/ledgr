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

  it('disposing of a fixed asset books the sale and the gain, stops depreciation, and can be cancelled', async () => {
    const accounts = await call<{ id: string; code: string; type: string; sub_type: string | null; is_header: number }[]>('accounts:list', C)
    const ok = (a: { is_header: number }) => a.is_header === 0
    const bank = accounts.find(a => a.sub_type === 'CASH_BANK' && ok(a))!
    const assetAcc = accounts.find(a => a.type === 'ASSET' && a.sub_type !== 'CASH_BANK' && ok(a))!
    const accumAcc = accounts.find(a => a.type === 'ASSET' && a.id !== assetAcc.id && a.sub_type !== 'CASH_BANK' && ok(a))!
    const deprAcc = accounts.find(a => a.type === 'EXPENSE' && ok(a))!
    const gainAcc = accounts.find(a => a.type === 'INCOME' && ok(a))!
    const created = await call('fixed-assets:create', { company_id: C, name: 'Mesin Uji Lepas', asset_account_id: assetAcc.id, depreciation_account_id: deprAcc.id, accum_depr_account_id: accumAcc.id, acquisition_date: '2027-01-15', acquisition_cost: 12_000_000, salvage_value: 0, useful_life_months: 12 })
    const id = created.id as string
    for (let m = 1; m <= 6; m++) await call('fixed-assets:generate-depreciation', C, m, 2027)
    const find = async () => (await call<any[]>('fixed-assets:list', C)).find(a => a.id === id)!
    expect((await find()).bookValue).toBe(6_000_000)

    // sold for 7,000,000 on 30 June: book value 6,000,000, so a gain of 1,000,000
    const res = await call('fixed-assets:dispose', id, { date: '2027-06-30', proceeds: 7_000_000, proceeds_account_id: bank.id, gain_loss_account_id: gainAcc.id })
    expect(res).toMatchObject({ ok: true, bookValue: 6_000_000, gainLoss: 1_000_000 })
    const entry = await call('journal:get', res.entry_id)
    expect(entry.is_posted).toBe(1)
    await expect(call('journal:unpost', res.entry_id)).rejects.toThrow(/dibuat otomatis/i) // owned by Aset Tetap
    expect(entry.date).toBe('2027-06-30')
    const by = (acc: string, type: string) => entry.lines.filter((l: any) => l.account_id === acc && l.type === type).reduce((s: number, l: any) => s + l.amount, 0)
    expect(by(bank.id, 'DEBIT')).toBe(7_000_000)
    expect(by(accumAcc.id, 'DEBIT')).toBe(6_000_000)
    expect(by(assetAcc.id, 'CREDIT')).toBe(12_000_000)
    expect(by(gainAcc.id, 'CREDIT')).toBe(1_000_000)

    const after = await find()
    expect(after).toMatchObject({ disposed: true, disposed_date: '2027-06-30', bookValue: 0, disposalProceeds: 7_000_000, disposalGainLoss: 1_000_000 })

    // no more depreciation, no deleting, no second disposal
    const gen = await call('fixed-assets:generate-depreciation', C, 7, 2027)
    expect(gen.generated).not.toContain('Mesin Uji Lepas')
    expect(gen.skipped.join(' ')).toMatch(/Mesin Uji Lepas \(sudah dilepas\)/)
    await expect(call('fixed-assets:delete', id)).rejects.toThrow(/dilepas/)
    await expect(call('fixed-assets:dispose', id, { date: '2027-07-01', proceeds: 0 })).rejects.toThrow(/sudah dilepas/)

    // cancel: the journal goes, the asset is live again and can be depreciated for July
    await call('fixed-assets:cancel-disposal', id)
    expect(await call('journal:get', res.entry_id)).toBeNull()
    expect(await find()).toMatchObject({ disposed: false, bookValue: 6_000_000 })
    expect((await call('fixed-assets:generate-depreciation', C, 7, 2027)).generated).toContain('Mesin Uji Lepas')
    await expect(call('fixed-assets:cancel-disposal', id)).rejects.toThrow(/belum dilepas/)
  })

  it('refuses a disposal that would be wrong: bad dates, missing accounts, depreciation booked after it, a closed period', async () => {
    const accounts = await call<{ id: string; type: string; sub_type: string | null; is_header: number }[]>('accounts:list', C)
    const ok = (a: { is_header: number }) => a.is_header === 0
    const bank = accounts.find(a => a.sub_type === 'CASH_BANK' && ok(a))!
    const assetAcc = accounts.find(a => a.type === 'ASSET' && a.sub_type !== 'CASH_BANK' && ok(a))!
    const accumAcc = accounts.find(a => a.type === 'ASSET' && a.id !== assetAcc.id && a.sub_type !== 'CASH_BANK' && ok(a))!
    const deprAcc = accounts.find(a => a.type === 'EXPENSE' && ok(a))!
    const gainAcc = accounts.find(a => a.type === 'INCOME' && ok(a))!
    const { id } = await call('fixed-assets:create', { company_id: C, name: 'Laptop Uji Tolak', asset_account_id: assetAcc.id, depreciation_account_id: deprAcc.id, accum_depr_account_id: accumAcc.id, acquisition_date: '2027-03-10', acquisition_cost: 6_000_000, salvage_value: 0, useful_life_months: 12 })
    for (const m of [3, 4, 5]) await call('fixed-assets:generate-depreciation', C, m, 2027) // 3 x 500,000

    await expect(call('fixed-assets:dispose', id, { date: '2027-02-01', proceeds: 0, gain_loss_account_id: gainAcc.id })).rejects.toThrow(/sebelum tanggal perolehan/)
    await expect(call('fixed-assets:dispose', id, { date: 'bukan-tanggal', proceeds: 0 })).rejects.toThrow(/tanggal/i)
    await expect(call('fixed-assets:dispose', id, { date: '2027-05-31', proceeds: -5 })).rejects.toThrow(/hasil/i)
    // proceeds but no account to receive them
    await expect(call('fixed-assets:dispose', id, { date: '2027-05-31', proceeds: 1_000_000, gain_loss_account_id: gainAcc.id })).rejects.toThrow(/akun penerimaan/i)
    // a difference to book (4,500,000 here) but no gain/loss account
    await expect(call('fixed-assets:dispose', id, { date: '2027-05-31', proceeds: 1_000_000, proceeds_account_id: bank.id })).rejects.toThrow(/akun laba\/rugi/i)
    // the gain/loss account must be an income or expense account; a header or foreign account is refused
    await expect(call('fixed-assets:dispose', id, { date: '2027-05-31', proceeds: 1_000_000, proceeds_account_id: bank.id, gain_loss_account_id: assetAcc.id })).rejects.toThrow(/pendapatan atau beban/i)
    await expect(call('fixed-assets:dispose', id, { date: '2027-05-31', proceeds: 1_000_000, proceeds_account_id: 'bukan-akun', gain_loss_account_id: gainAcc.id })).rejects.toThrow(/akun penerimaan/i)
    // depreciation already booked for May: a disposal in April would leave it after the disposal
    await expect(call('fixed-assets:dispose', id, { date: '2027-04-15', proceeds: 0, gain_loss_account_id: gainAcc.id })).rejects.toThrow(/setelah tanggal pelepasan/)

    // a closed period refuses it
    const p = await call('periods:create', { company_id: C, name: 'Jun 2027 uji', start_date: '2027-06-01', end_date: '2027-06-30' })
    await call('periods:close', p.id)
    await expect(call('fixed-assets:dispose', id, { date: '2027-06-10', proceeds: 0, gain_loss_account_id: gainAcc.id })).rejects.toThrow(/sudah ditutup/)
    await call('periods:reopen', p.id)
    await call('periods:delete', p.id)

    // nothing was written by the refusals; a valid one still works (loss: scrapped for nothing, book value 4,500,000)
    expect((await call<any[]>('fixed-assets:list', C)).find(a => a.id === id)!.disposed).toBe(false)
    const res = await call('fixed-assets:dispose', id, { date: '2027-05-31', proceeds: 0, gain_loss_account_id: gainAcc.id })
    expect(res.gainLoss).toBe(-4_500_000)
    expect((await call('journal:get', res.entry_id)).lines.find((l: any) => l.account_id === gainAcc.id)).toMatchObject({ type: 'DEBIT', amount: 4_500_000 })
    await call('fixed-assets:cancel-disposal', id)
  })

  // ---- inventory (persediaan) -------------------------------------------------------------
  type Acc = { id: string; code: string; type: string; sub_type: string | null; is_header: number }
  const invAccounts = async (company: string, skip: string[] = []) => {
    const accounts = await call<Acc[]>('accounts:list', company)
    const ok = (a: Acc) => a.is_header === 0 && !skip.includes(a.id)
    return {
      accounts,
      bank: accounts.find(a => a.sub_type === 'CASH_BANK' && ok(a))!,
      ap: accounts.find(a => a.sub_type === 'AP_CONTROL' && ok(a))!,
      inventory: accounts.filter(a => a.type === 'ASSET' && !a.sub_type && ok(a)),
      cogs: accounts.filter(a => a.type === 'EXPENSE' && ok(a)),
      income: accounts.find(a => a.type === 'INCOME' && ok(a))!,
      equity: accounts.find(a => a.type === 'EQUITY' && ok(a))!,
    }
  }
  const newItem = async (company: string, over: Record<string, unknown> = {}) => {
    const a = await invAccounts(company)
    const code = `BRG-${Math.random().toString(36).slice(2, 8)}`
    const res = await call('inventory:item-save', { company_id: company, code, name: 'Kertas A4', unit: 'rim', inventory_account_id: a.inventory[0].id, cogs_account_id: a.cogs[0].id, ...over })
    return { id: res.id as string, code, a }
  }

  it('inventory items: create, list, update, and refuse bad accounts and a duplicate code', async () => {
    const a = await invAccounts(C)
    const base = { company_id: C, code: 'BRG-001', name: 'Kertas A4', unit: 'rim', inventory_account_id: a.inventory[0].id, cogs_account_id: a.cogs[0].id }
    const saved = await call('inventory:item-save', base)
    expect(saved.ok).toBe(true)
    const row = (await call<any[]>('inventory:items', C)).find(i => i.id === saved.id)
    expect(row).toMatchObject({ code: 'BRG-001', name: 'Kertas A4', unit: 'rim', quantity: 0, value: 0, avgCost: 0, lastMovementDate: null, hasMovements: false })

    await call('inventory:item-save', { ...base, id: saved.id, name: 'Kertas A4 80gr' })
    expect((await call<any[]>('inventory:items', C)).find(i => i.id === saved.id).name).toBe('Kertas A4 80gr')

    await expect(call('inventory:item-save', base)).rejects.toThrow(/kode barang sudah dipakai/i)
    await expect(call('inventory:item-save', { ...base, code: 'BRG-X', name: '  ' })).rejects.toThrow(/wajib/i)
    await expect(call('inventory:item-save', { ...base, code: 'BRG-X', unit: '' })).rejects.toThrow(/wajib/i)
    await expect(call('inventory:item-save', { ...base, code: '' })).rejects.toThrow(/wajib/i)
    await expect(call('inventory:item-save', { ...base, code: 'BRG-X', cogs_account_id: a.income.id })).rejects.toThrow(/hpp/i)
    await expect(call('inventory:item-save', { ...base, code: 'BRG-X', inventory_account_id: a.cogs[0].id })).rejects.toThrow(/persediaan/i)
    await expect(call('inventory:item-save', { ...base, code: 'BRG-X', inventory_account_id: 'tidak-ada' })).rejects.toThrow(/akun/i)
    const header = a.accounts.find(x => x.is_header === 1 && x.type === 'ASSET')
    if (header) await expect(call('inventory:item-save', { ...base, code: 'BRG-X', inventory_account_id: header.id })).rejects.toThrow(/persediaan/i)
  })

  it('inventory items are per company: accounts from another company are refused, and an item can be deleted while it has no movements', async () => {
    const other = 'company-inv-b'
    await call('companies:upsert', { id: other, name: 'PT Lain', legal_name: null, npwp: null, address: null, phone: null, email: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 0.11, is_active: 1 })
    const mk = async (id: string, type: string, code: string) => { await call('accounts:upsert', { id, company_id: other, code, name: `Akun ${code}`, type, is_header: 0, normal_balance: type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT', is_active: 1 }); return id }
    const foreignInv = await mk('inv-b-asset', 'ASSET', '1-9001')
    const foreignCogs = await mk('inv-b-exp', 'EXPENSE', '5-9001')

    const mine = await invAccounts(C)
    await expect(call('inventory:item-save', { company_id: C, code: 'BRG-B1', name: 'X', unit: 'pcs', inventory_account_id: foreignInv, cogs_account_id: mine.cogs[0].id })).rejects.toThrow(/akun/i)
    await expect(call('inventory:item-save', { company_id: C, code: 'BRG-B1', name: 'X', unit: 'pcs', inventory_account_id: mine.inventory[0].id, cogs_account_id: foreignCogs })).rejects.toThrow(/akun/i)
    expect(await call('inventory:items', other)).toEqual([])
    const ok = await call('inventory:item-save', { company_id: other, code: 'BRG-B1', name: 'X', unit: 'pcs', inventory_account_id: foreignInv, cogs_account_id: foreignCogs })
    expect((await call<any[]>('inventory:items', other)).length).toBe(1)
    await call('inventory:item-delete', ok.id)
    expect(await call('inventory:items', other)).toEqual([])
    await call('companies:delete', other) // later tests expect only the demo company
  })

  const jbal = async (entryId: string) => {
    const e = await call('journal:get', entryId)
    const sum = (t: string) => Math.round(e.lines.filter((l: any) => l.type === t).reduce((x: number, l: any) => x + l.amount, 0) * 100) / 100
    return { e, debit: sum('DEBIT'), credit: sum('CREDIT') }
  }
  const lineSum = (e: any, acc: string, type: string) => e.lines.filter((l: any) => l.account_id === acc && l.type === type).reduce((x: number, l: any) => x + l.amount, 0)

  it('inventory: purchases and a sale are costed at weighted average and post balanced journals', async () => {
    const { id, a } = await newItem(C)
    const item0 = (await call<any[]>('inventory:items', C)).find(i => i.id === id)
    const vendor = (await call('parties:upsert', { company_id: C, type: 'VENDOR', name: 'CV Kertas Jaya' })).party
    const p1 = await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-02-01', quantity: 10, unit_cost: 1000, counter_account_id: a.bank.id })
    const p2 = await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-02-05', quantity: 10, unit_cost: 1200, counter_account_id: a.ap.id, party_id: vendor.id, reference: 'INV-77' })
    const sale = await call('inventory:move', { item_id: id, kind: 'OUT', date: '2027-02-10', quantity: 5 })
    expect(sale).toMatchObject({ ok: true, totalCost: 5500, unitCost: 1100, quantity_after: 15, value_after: 16_500 })
    expect(await call<any[]>('inventory:items', C).then(r => r.find(i => i.id === id))).toMatchObject({ quantity: 15, avgCost: 1100, value: 16_500, lastMovementDate: '2027-02-10', hasMovements: true })

    const s = await jbal(sale.entry_id)
    expect(s.e).toMatchObject({ is_posted: 1, entry_type: 'ADJUSTMENT', date: '2027-02-10' })
    expect(s.e.entry_number).toMatch(/^PERS-20270210-/)
    expect(lineSum(s.e, item0.cogs_account_id, 'DEBIT')).toBe(5500)
    expect(lineSum(s.e, item0.inventory_account_id, 'CREDIT')).toBe(5500)

    const cash = await jbal(p1.entry_id)
    expect(lineSum(cash.e, item0.inventory_account_id, 'DEBIT')).toBe(10_000)
    expect(lineSum(cash.e, a.bank.id, 'CREDIT')).toBe(10_000)
    const credit = await jbal(p2.entry_id)
    expect(credit.e.lines.find((l: any) => l.account_id === a.ap.id && l.type === 'CREDIT')).toMatchObject({ amount: 12_000, party_id: vendor.id })
    expect(credit.e.reference).toBe('INV-77')
    for (const j of [s, cash, credit]) expect(j.debit).toBe(j.credit)
  })

  it('inventory: adjustments value found stock at the average cost and lost stock against the chosen account', async () => {
    const { id, a } = await newItem(C)
    const inv = (await call<any[]>('inventory:items', C)).find(i => i.id === id).inventory_account_id
    const selisih = a.cogs[1]
    await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-02-01', quantity: 20, unit_cost: 1100, counter_account_id: a.bank.id })
    const lost = await call('inventory:move', { item_id: id, kind: 'ADJUST_OUT', date: '2027-02-02', quantity: 1, counter_account_id: selisih.id })
    expect(lost.totalCost).toBe(1100)
    const l = await jbal(lost.entry_id)
    expect(lineSum(l.e, selisih.id, 'DEBIT')).toBe(1100)
    expect(lineSum(l.e, inv, 'CREDIT')).toBe(1100)
    const found = await call('inventory:move', { item_id: id, kind: 'ADJUST_IN', date: '2027-02-03', quantity: 2, counter_account_id: selisih.id })
    expect(found).toMatchObject({ totalCost: 2200, quantity_after: 21, value_after: 23_100 })
    const f = await jbal(found.entry_id)
    expect(lineSum(f.e, inv, 'DEBIT')).toBe(2200)
    expect(lineSum(f.e, selisih.id, 'CREDIT')).toBe(2200)
    await expect(call('inventory:move', { item_id: id, kind: 'ADJUST_IN', date: '2027-02-04', quantity: 1 })).rejects.toThrow(/akun lawan/i)
  })

  it('inventory refuses a wrong movement and writes nothing', async () => {
    const { id, a } = await newItem(C)
    const inv = (await call<any[]>('inventory:items', C)).find(i => i.id === id).inventory_account_id
    await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-02-10', quantity: 10, unit_cost: 1000, counter_account_id: a.bank.id })
    const other = 'company-inv-c'
    await call('companies:upsert', { id: other, name: 'PT Asing', legal_name: null, npwp: null, address: null, phone: null, email: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 0.11, is_active: 1 })
    await call('accounts:upsert', { id: 'inv-c-bank', company_id: other, code: '1-9101', name: 'Kas Lain', type: 'ASSET', is_header: 0, normal_balance: 'DEBIT', is_active: 1 })

    const snapshot = async () => ({ history: (await call<any[]>('inventory:history', id)).length, journals: (await call<any[]>('journal:list', C)).length })
    const before = await snapshot()
    const ok = { item_id: id, kind: 'IN', date: '2027-02-11', quantity: 1, unit_cost: 1000, counter_account_id: a.bank.id }
    const bad = (patch: Record<string, unknown>, re: RegExp) => expect(call('inventory:move', { ...ok, ...patch })).rejects.toThrow(re)
    await bad({ date: '2027-02-09' }, /sebelum mutasi terakhir/i)
    await bad({ kind: 'OUT', quantity: 11, counter_account_id: undefined }, /stok tidak cukup/i)
    await bad({ quantity: 0 }, /jumlah/i)
    await bad({ unit_cost: undefined }, /biaya/i)
    await bad({ counter_account_id: undefined }, /akun lawan/i)
    await bad({ counter_account_id: inv }, /akun lawan/i)
    await bad({ counter_account_id: 'inv-c-bank' }, /akun/i)
    await bad({ date: 'bukan-tanggal' }, /tanggal/i)
    await bad({ date: undefined }, /tanggal/i)
    await bad({ item_id: 'tidak-ada' }, /barang/i)
    await call('inventory:item-save', { ...(await call<any[]>('inventory:items', C)).find(i => i.id === id), is_active: false })
    await bad({}, /nonaktif/i)
    expect(await snapshot()).toEqual(before)
    await call('companies:delete', other) // later tests expect only the demo company
  })

  it('inventory respects closed periods', async () => {
    const { id, a } = await newItem(C)
    const mar = await call('periods:create', { company_id: C, name: 'Mar 2027 uji', start_date: '2027-03-01', end_date: '2027-03-31' })
    await call('periods:close', mar.id)
    await expect(call('inventory:move', { item_id: id, kind: 'IN', date: '2027-03-05', quantity: 1, unit_cost: 10, counter_account_id: a.bank.id })).rejects.toThrow(/sudah ditutup/i)
    await call('periods:reopen', mar.id); await call('periods:delete', mar.id)

    const moved = await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-04-02', quantity: 2, unit_cost: 10, counter_account_id: a.bank.id })
    const apr = await call('periods:create', { company_id: C, name: 'Apr 2027 uji', start_date: '2027-04-01', end_date: '2027-04-30' })
    await call('periods:close', apr.id)
    const hist = await call<any[]>('inventory:history', id)
    await expect(call('inventory:cancel-last', hist[hist.length - 1].id)).rejects.toThrow(/sudah ditutup/i)
    expect(await call('journal:get', moved.entry_id)).not.toBeNull()
    await call('periods:reopen', apr.id); await call('periods:delete', apr.id)
  })

  it('inventory: only the latest movement can be cancelled, and an item with movements cannot be deleted or re-accounted', async () => {
    const { id, a } = await newItem(C)
    const row = async () => (await call<any[]>('inventory:items', C)).find(i => i.id === id)
    const m1 = await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-05-02', quantity: 10, unit_cost: 1000, counter_account_id: a.bank.id })
    await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-05-03', quantity: 10, unit_cost: 1200, counter_account_id: a.bank.id })
    const sale = await call('inventory:move', { item_id: id, kind: 'OUT', date: '2027-05-04', quantity: 5 })
    let hist = await call<any[]>('inventory:history', id)
    expect(hist.map(h => h.isLatest)).toEqual([false, false, true])
    expect(hist[2]).toMatchObject({ kind: 'OUT', qty_after: 15, value_after: 16_500, journal_entry_id: sale.entry_id })
    expect(hist[2].entry_number).toMatch(/^PERS-20270504-/)

    await expect(call('inventory:cancel-last', hist[0].id)).rejects.toThrow(/hanya mutasi terakhir/i)
    await expect(call('inventory:item-delete', id)).rejects.toThrow(/sudah punya mutasi/i)
    const full = await row()
    await expect(call('inventory:item-save', { ...full, inventory_account_id: a.inventory[1].id })).rejects.toThrow(/tidak bisa diubah/i)

    await call('inventory:cancel-last', hist[2].id)
    expect(await call('journal:get', sale.entry_id)).toBeNull()
    expect(await row()).toMatchObject({ quantity: 20, value: 22_000, lastMovementDate: '2027-05-03' })
    hist = await call<any[]>('inventory:history', id)
    expect(hist.length).toBe(2)
    for (const h of [...hist].reverse()) await call('inventory:cancel-last', h.id)
    expect(await call('journal:get', m1.entry_id)).toBeNull()
    expect(await row()).toMatchObject({ quantity: 0, value: 0, hasMovements: false })
    await call('inventory:item-delete', id)
    expect((await call<any[]>('inventory:items', C)).find(i => i.id === id)).toBeUndefined()
  })

  it('inventory report: values at a date and reconciles with the ledger, showing a difference when a manual journal touched the inventory account', async () => {
    const acc = 'inv-rep-asset'
    await call('accounts:upsert', { id: acc, company_id: C, code: '1-9201', name: 'Persediaan Uji Laporan', type: 'ASSET', is_header: 0, normal_balance: 'DEBIT', is_active: 1 })
    const one = await newItem(C, { inventory_account_id: acc, name: 'Kertas' })
    const two = await newItem(C, { inventory_account_id: acc, name: 'Pulpen' })
    const bank = one.a.bank.id
    await call('inventory:move', { item_id: one.id, kind: 'IN', date: '2027-02-01', quantity: 10, unit_cost: 1000, counter_account_id: bank })
    await call('inventory:move', { item_id: one.id, kind: 'IN', date: '2027-02-05', quantity: 10, unit_cost: 1200, counter_account_id: bank })
    await call('inventory:move', { item_id: one.id, kind: 'OUT', date: '2027-02-10', quantity: 5 })
    await call('inventory:move', { item_id: two.id, kind: 'IN', date: '2027-03-01', quantity: 4, unit_cost: 500, counter_account_id: bank })

    const at = async (d: string) => {
      const r = await call('inventory:report', C, d)
      return { r, row: (id: string) => r.rows.find((x: any) => x.item_id === id), acct: r.accounts.find((x: any) => x.account_id === acc) }
    }
    let rep = await at('2027-02-07')
    expect(rep.row(one.id)).toMatchObject({ quantity: 20, avgCost: 1100, value: 22_000, unit: 'rim', inventory_account_id: acc })
    expect(rep.row(two.id)).toMatchObject({ quantity: 0, value: 0, avgCost: 0 }) // nothing yet at that date
    expect(rep.acct).toMatchObject({ itemsValue: 22_000, ledgerBalance: 22_000, difference: 0 })
    expect(rep.r.totalValue).toBe(Math.round(rep.r.rows.reduce((x: number, y: any) => x + y.value, 0) * 100) / 100)

    rep = await at('2027-02-10')
    expect(rep.row(one.id)).toMatchObject({ quantity: 15, value: 16_500 })
    expect(rep.acct).toMatchObject({ itemsValue: 16_500, ledgerBalance: 16_500, difference: 0 })
    rep = await at('2027-03-31')
    expect(rep.acct).toMatchObject({ itemsValue: 18_500, ledgerBalance: 18_500, difference: 0 })

    // a manual DRAFT journal that debits the inventory account: the report shows it as a difference
    const before = (await at('2027-03-31')).r
    const id = 'je-inv-manual'
    const entry = { id, company_id: C, period_id: null, entry_number: 'JE-INV-MANUAL', date: '2027-03-15', description: 'Koreksi persediaan manual', reference: null, entry_type: 'MANUAL', is_posted: 0 }
    const line = (lid: string, account_id: string, type: string, n: number) => ({ id: lid, entry_id: id, account_id, type, amount: 1000, description: null, sort_order: n, party_id: null, due_date: null, wh: null })
    await call('journal:upsert', entry, [line('li-1', acc, 'DEBIT', 1), line('li-2', bank, 'CREDIT', 2)])
    rep = await at('2027-03-31')
    expect(rep.acct).toMatchObject({ itemsValue: 18_500, ledgerBalance: 19_500, difference: 1000 })
    expect(Math.round((rep.r.difference - before.difference) * 100) / 100).toBe(1000)
    expect((await at('2027-03-10')).acct.difference).toBe(0) // dated after the report date: not counted
    await call('journal:delete', id)
  })

  it('inventory stores the quantity the cost was worked out on (4 decimals) and a company with stock can still be deleted', async () => {
    const { id, a } = await newItem(C)
    await call('inventory:move', { item_id: id, kind: 'IN', date: '2027-06-01', quantity: 1.00004, unit_cost: 100, counter_account_id: a.bank.id })
    const [m] = await call<any[]>('inventory:history', id)
    expect(m).toMatchObject({ quantity: 1, qty_after: 1, total_cost: 100 })
    await expect(call('inventory:move', { item_id: id, kind: 'IN', date: '2027-06-02', quantity: 0.00001, unit_cost: 100, counter_account_id: a.bank.id })).rejects.toThrow(/jumlah/i)

    const other = 'company-inv-d'
    await call('companies:upsert', { id: other, name: 'PT Hapus', legal_name: null, npwp: null, address: null, phone: null, email: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 0.11, is_active: 1 })
    for (const [aid, code, type] of [['inv-d-a', '1-9301', 'ASSET'], ['inv-d-e', '5-9301', 'EXPENSE'], ['inv-d-k', '1-9302', 'ASSET']]) {
      await call('accounts:upsert', { id: aid, company_id: other, code, name: `Akun ${code}`, type, is_header: 0, normal_balance: type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT', is_active: 1 })
    }
    const item = await call('inventory:item-save', { company_id: other, code: 'D-1', name: 'Barang Hapus', unit: 'pcs', inventory_account_id: 'inv-d-a', cogs_account_id: 'inv-d-e' })
    await call('inventory:move', { item_id: item.id, kind: 'IN', date: '2027-06-01', quantity: 2, unit_cost: 50, counter_account_id: 'inv-d-k' })
    await call('companies:delete', other)
    expect(await call('inventory:items', other)).toEqual([])
    expect(await call('inventory:history', item.id)).toEqual([])
  })

  // ---- sales (penjualan) -------------------------------------------------------------------
  const newCustomer = async (company: string, over: Record<string, unknown> = {}) =>
    (await call('parties:upsert', { company_id: company, type: 'CUSTOMER', name: `Pelanggan ${Math.random().toString(36).slice(2, 7)}`, payment_terms_days: 14, ...over })).party as { id: string }
  const salesAccounts = async (company: string) => {
    const accounts = await call<Acc[]>('accounts:list', company)
    const ok = (a: Acc) => a.is_header === 0
    return {
      accounts,
      revenue: accounts.filter(a => a.type === 'INCOME' && ok(a)),
      ar: accounts.find(a => a.sub_type === 'AR_CONTROL' && ok(a))!,
      ppn: accounts.find(a => a.sub_type === 'PPN_KELUARAN' && ok(a))!,
      bank: accounts.find(a => a.sub_type === 'CASH_BANK' && ok(a))!,
    }
  }
  const draft = async (company: string, over: Record<string, unknown> = {}, lines?: Record<string, unknown>[]) => {
    const a = await salesAccounts(company)
    const customer = (over.customer_id as string | undefined) ?? (await newCustomer(company)).id
    const res = await call('sales:save', {
      company_id: company, customer_id: customer, date: '2027-07-01', tax_rate: 0.11,
      lines: lines ?? [{ description: 'Jasa konsultasi', quantity: 10, unit_price: 100_000, revenue_account_id: a.revenue[0].id }],
      ...over,
    })
    return { id: res.id as string, customer, a }
  }

  it('sales drafts: create, read back with totals, edit, and delete', async () => {
    const a = await salesAccounts(C)
    const customer = await newCustomer(C)
    const saved = await call('sales:save', { company_id: C, customer_id: customer.id, date: '2027-07-01', tax_rate: 0.11, notes: 'Termin 14 hari', lines: [{ description: 'Jasa konsultasi', quantity: 10, unit_price: 100_000, revenue_account_id: a.revenue[0].id }] })
    expect(saved.ok).toBe(true)
    const inv = await call('sales:get', saved.id)
    expect(inv).toMatchObject({ status: 'DRAFT', number: null, due_date: '2027-07-15', subtotal: 1_000_000, tax_amount: 110_000, total: 1_110_000, settled: 0, notes: 'Termin 14 hari', displayStatus: 'DRAFT', overdue: false })
    expect(inv.lines).toHaveLength(1)
    expect(inv.lines[0]).toMatchObject({ description: 'Jasa konsultasi', quantity: 10, unit_price: 100_000, taxable: true, subtotal: 1_000_000 })
    expect((await call<any[]>('sales:list', C)).find(i => i.id === saved.id)).toMatchObject({ displayStatus: 'DRAFT', total: 1_110_000, customer_name: expect.any(String) })

    await call('sales:save', { id: saved.id, company_id: C, customer_id: customer.id, date: '2027-07-01', tax_rate: 0.11, lines: [
      { description: 'Jasa A', quantity: 1, unit_price: 500_000, revenue_account_id: a.revenue[0].id },
      { description: 'Biaya materai', quantity: 1, unit_price: 10_000, revenue_account_id: a.revenue[0].id, taxable: false },
    ] })
    const edited = await call('sales:get', saved.id)
    expect(edited.lines).toHaveLength(2)
    expect(edited).toMatchObject({ subtotal: 510_000, tax_amount: 55_000, total: 565_000 })

    const noRate = await call('sales:save', { company_id: C, customer_id: customer.id, date: '2027-07-01', lines: [{ description: 'X', quantity: 1, unit_price: 1, revenue_account_id: a.revenue[0].id }] })
    expect((await call('sales:get', noRate.id)).tax_rate).toBe(0.11)

    await call('sales:delete', saved.id)
    expect(await call('sales:get', saved.id)).toBeNull()
  })

  it('sales drafts refuse bad input and write nothing', async () => {
    const a = await salesAccounts(C)
    const customer = await newCustomer(C)
    const vendor = await newCustomer(C, { type: 'VENDOR' })
    const before = (await call<any[]>('sales:list', C)).length
    const line = { description: 'Jasa', quantity: 1, unit_price: 1000, revenue_account_id: a.revenue[0].id }
    const base = { company_id: C, customer_id: customer.id, date: '2027-07-01', lines: [line] }
    const bad = (patch: Record<string, unknown>, re: RegExp) => expect(call('sales:save', { ...base, ...patch })).rejects.toThrow(re)

    await bad({ lines: [] }, /baris/i)
    await bad({ lines: [{ ...line, description: '  ' }] }, /uraian/i)
    await bad({ lines: [{ ...line, quantity: 0 }] }, /jumlah/i)
    await bad({ lines: [{ ...line, unit_price: -1 }] }, /harga/i)
    await bad({ customer_id: vendor.id }, /pelanggan/i)
    await bad({ customer_id: 'tidak-ada' }, /pelanggan/i)
    await bad({ lines: [{ ...line, revenue_account_id: a.ar.id }] }, /pendapatan/i)
    await bad({ lines: [{ ...line, revenue_account_id: 'tidak-ada' }] }, /pendapatan/i)
    await bad({ date: 'bukan-tanggal' }, /tanggal/i)
    await bad({ due_date: '2027-06-30' }, /jatuh tempo/i)
    await bad({ lines: [{ ...line, item_id: 'tidak-ada' }] }, /barang/i)
    await bad({ tax_rate: 2 }, /tarif/i)

    // a customer and revenue account from another company
    const other = 'company-sales-b'
    await call('companies:upsert', { id: other, name: 'PT Lain Jual', legal_name: null, npwp: null, address: null, phone: null, email: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 0.11, is_active: 1 })
    await call('accounts:upsert', { id: 'sales-b-rev', company_id: other, code: '4-9001', name: 'Pendapatan Lain', type: 'INCOME', is_header: 0, normal_balance: 'CREDIT', is_active: 1 })
    const foreignCustomer = await newCustomer(other)
    await bad({ customer_id: foreignCustomer.id }, /pelanggan/i)
    await bad({ lines: [{ ...line, revenue_account_id: 'sales-b-rev' }] }, /pendapatan/i)
    await call('companies:delete', other) // later tests expect only the demo company

    expect((await call<any[]>('sales:list', C)).length).toBe(before)
  })

  const issued = async (company: string, over: Record<string, unknown> = {}, lines?: Record<string, unknown>[]) => {
    const d = await draft(company, over, lines)
    const res = await call('sales:issue', d.id)
    return { ...d, ...res, invoice: await call('sales:get', d.id) }
  }
  const nextSeq = async (company: string, year: number) => {
    const nums = (await call<any[]>('sales:list', company)).map(i => i.number as string | null).filter((n): n is string => !!n && n.startsWith(`FP-${year}-`))
    return `FP-${year}-${String(Math.max(0, ...nums.map(n => Number(n.split('-')[2]))) + 1).padStart(4, '0')}`
  }
  const stockItem = async (company: string, qty = 10, cost = 1000, date = '2027-06-01') => {
    const it = await newItem(company)
    await call('inventory:move', { item_id: it.id, kind: 'IN', date, quantity: qty, unit_cost: cost, counter_account_id: it.a.bank.id })
    return it
  }
  const itemRow = async (id: string) => (await call<any[]>('inventory:items', C)).find(i => i.id === id)
  const counts = async (itemId?: string) => ({
    journals: (await call<any[]>('journal:list', C)).length,
    history: itemId ? (await call<any[]>('inventory:history', itemId)).length : 0,
  })

  it('sales: issuing posts the receivable, revenue and PPN, numbers the invoice, and shows in the receivable ledger', async () => {
    const expected = await nextSeq(C, 2027)
    const { id, a, customer, number, entry_id } = await issued(C)
    expect(number).toBe(expected)
    expect(number).toMatch(/^FP-2027-\d{4}$/)
    const j = await jbal(entry_id)
    expect(j.e).toMatchObject({ is_posted: 1, entry_type: 'ADJUSTMENT', entry_number: number, reference: number })
    expect(j.debit).toBe(1_110_000)
    expect(j.credit).toBe(1_110_000)
    const arLine = j.e.lines.find((l: any) => l.account_id === a.ar.id && l.type === 'DEBIT')
    expect(arLine).toMatchObject({ amount: 1_110_000, party_id: customer, due_date: '2027-07-15' })
    expect(lineSum(j.e, a.revenue[0].id, 'CREDIT')).toBe(1_000_000)
    expect(lineSum(j.e, a.ppn.id, 'CREDIT')).toBe(110_000)

    const inv = await call('sales:get', id)
    expect(inv).toMatchObject({ status: 'ISSUED', displayStatus: 'ISSUED', total: 1_110_000, outstanding: 1_110_000, settled: 0, number })
    const aging = await call('subledger:aging', C, 'AR', '2027-07-31')
    expect(aging.rows.find((r: any) => r.entryNumber === number)).toMatchObject({ open: 1_110_000, partyId: customer })

    const second = await issued(C)
    expect(second.number).toBe(await nextSeq(C, 2027).then(n => `FP-2027-${String(Number(n.split('-')[2]) - 1).padStart(4, '0')}`))
    expect(Number(second.number.split('-')[2])).toBe(Number(number.split('-')[2]) + 1)
  })

  it('sales: odd amounts still balance, and a rate of 0 needs no PPN account', async () => {
    const a = await salesAccounts(C)
    const odd = await issued(C, {}, [{ description: 'Barang ganjil', quantity: 3, unit_price: 33_333.33, revenue_account_id: a.revenue[0].id }])
    const j = await jbal(odd.entry_id)
    expect(j.debit).toBe(j.credit)
    expect(lineSum(j.e, a.ppn.id, 'CREDIT')).toBe(11_000)

    const ppnAcc = a.accounts.find(x => x.id === a.ppn.id) as any
    await call('accounts:upsert', { ...ppnAcc, sub_type: null })
    try {
      const taxed = await draft(C)
      await expect(call('sales:issue', taxed.id)).rejects.toThrow(/ppn keluaran/i)
      const free = await issued(C, { tax_rate: 0 })
      expect(free.invoice).toMatchObject({ total: 1_000_000, tax_amount: 0 })
      const fj = await jbal(free.entry_id)
      expect(fj.e.lines).toHaveLength(2)
      expect(fj.debit).toBe(1_000_000)
    } finally {
      await call('accounts:upsert', ppnAcc)
    }
  })

  it('sales: an invoice with stock items books the stock and HPP, and cancelling brings it back', async () => {
    const it = await stockItem(C)
    const { id, a, number, entry_id } = await issued(C, {}, [
      { description: 'Jasa pasang', quantity: 1, unit_price: 100_000, revenue_account_id: (await salesAccounts(C)).revenue[0].id },
      { description: 'Kertas A4', item_id: it.id, quantity: 4, unit_price: 5000, revenue_account_id: (await salesAccounts(C)).revenue[0].id },
    ])
    expect(await itemRow(it.id)).toMatchObject({ quantity: 6, value: 6000 })
    const hist = await call<any[]>('inventory:history', it.id)
    expect(hist).toHaveLength(2)
    expect(hist[1]).toMatchObject({ kind: 'OUT', quantity: 4, total_cost: 4000, reference: number })
    const stockJournal = await jbal(hist[1].journal_entry_id)
    expect(lineSum(stockJournal.e, (await itemRow(it.id)).cogs_account_id, 'DEBIT')).toBe(4000)
    expect(lineSum(stockJournal.e, (await itemRow(it.id)).inventory_account_id, 'CREDIT')).toBe(4000)

    await call('sales:cancel-issue', id)
    expect(await call('journal:get', entry_id)).toBeNull()
    expect(await call('journal:get', hist[1].journal_entry_id)).toBeNull()
    expect(await itemRow(it.id)).toMatchObject({ quantity: 10, value: 10_000 })
    expect(await call<any[]>('inventory:history', it.id)).toHaveLength(1)
    expect(await call('sales:get', id)).toMatchObject({ status: 'DRAFT', number, displayStatus: 'DRAFT' }) // keeps its number
    expect((await call('sales:issue', id)).number).toBe(number) // and issuing again gives the same one
    void a
  })

  it('sales: issuing is all-or-nothing', async () => {
    const a = await salesAccounts(C)
    const it = await stockItem(C, 10, 1000, '2027-07-20')
    const rev = a.revenue[0].id
    const itemLine = (qty: number) => ({ description: 'Kertas', item_id: it.id, quantity: qty, unit_price: 5000, revenue_account_id: rev })

    const attempt = async (over: Record<string, unknown>, lines: Record<string, unknown>[] | undefined, re: RegExp, setup?: () => Promise<() => Promise<void>>) => {
      const d = await draft(C, over, lines)
      const before = await counts(it.id)
      const undo = setup ? await setup() : null
      try {
        await expect(call('sales:issue', d.id)).rejects.toThrow(re)
      } finally {
        if (undo) await undo()
      }
      expect(await counts(it.id)).toEqual(before)
      expect(await call('sales:get', d.id)).toMatchObject({ status: 'DRAFT', number: null })
    }

    await attempt({ date: '2027-07-25' }, [itemLine(11)], /stok tidak cukup/i) // more than on hand
    await attempt({ date: '2027-07-25' }, [{ description: 'Jasa', quantity: 1, unit_price: 0, revenue_account_id: rev }], /total/i)
    await attempt({ date: '2027-07-05' }, [itemLine(1)], /sebelum mutasi terakhir/i) // before the item's latest movement
    const arAcc = a.accounts.find(x => x.id === a.ar.id) as any
    await attempt({ date: '2027-07-25' }, undefined, /piutang usaha/i, async () => {
      await call('accounts:upsert', { ...arAcc, sub_type: null })
      return async () => { await call('accounts:upsert', arAcc) }
    })
    await attempt({ date: '2027-08-10' }, undefined, /sudah ditutup/i, async () => {
      const p = await call('periods:create', { company_id: C, name: 'Agu 2027 uji', start_date: '2027-08-01', end_date: '2027-08-31' })
      await call('periods:close', p.id)
      return async () => { await call('periods:reopen', p.id); await call('periods:delete', p.id) }
    })

    // no number was consumed by any of the failures
    const expected = await nextSeq(C, 2027)
    expect((await issued(C, { date: '2027-07-25' })).number).toBe(expected)
  })

  it('sales: cancelling an issue is refused when it would break something', async () => {
    const a = await salesAccounts(C)
    const it = await stockItem(C, 10, 1000, '2027-07-01')
    const rev = a.revenue[0].id
    const inv = await issued(C, { date: '2027-07-02' }, [{ description: 'Kertas', item_id: it.id, quantity: 2, unit_price: 5000, revenue_account_id: rev }])
    const unchanged = async () => {
      expect(await call('sales:get', inv.id)).toMatchObject({ status: 'ISSUED', number: inv.number })
      expect(await call('journal:get', inv.entry_id)).not.toBeNull()
      expect(await itemRow(it.id)).toMatchObject({ quantity: 8 })
    }

    // a later movement of one of its items
    await call('inventory:move', { item_id: it.id, kind: 'IN', date: '2027-07-20', quantity: 1, unit_cost: 1000, counter_account_id: a.bank.id })
    await expect(call('sales:cancel-issue', inv.id)).rejects.toThrow(/mutasi/i)
    const hist = await call<any[]>('inventory:history', it.id)
    await call('inventory:cancel-last', hist[hist.length - 1].id)

    // a hand-made allocation against its receivable line
    const j = await call('journal:get', inv.entry_id)
    const arLine = j.lines.find((l: any) => l.account_id === a.ar.id)
    const receipt = { id: 'je-sales-manual-receipt', company_id: C, period_id: null, entry_number: 'JE-SALES-RCPT', date: '2027-07-10', description: 'Terima manual', reference: null, entry_type: 'MANUAL', is_posted: 1 }
    const rl = (lid: string, account_id: string, type: string, party: string | null) => ({ id: lid, entry_id: receipt.id, account_id, type, amount: 5000, description: null, sort_order: 1, party_id: party, due_date: null, wh: null })
    await call('journal:upsert', receipt, [rl('rl-1', a.bank.id, 'DEBIT', null), rl('rl-2', a.ar.id, 'CREDIT', inv.customer)])
    await call('subledger:allocate', [{ originLineId: arLine.id, settlingLineId: 'rl-2', amount: 5000 }])
    await expect(call('sales:cancel-issue', inv.id)).rejects.toThrow(/dibayar|dialokasikan/i)
    await unchanged()
  })

  it('sales: cancelling an issue in a closed period is refused', async () => {
    const inv = await issued(C, { date: '2027-09-02' })
    const p = await call('periods:create', { company_id: C, name: 'Sep 2027 uji', start_date: '2027-09-01', end_date: '2027-09-30' })
    await call('periods:close', p.id)
    try {
      await expect(call('sales:cancel-issue', inv.id)).rejects.toThrow(/sudah ditutup/i)
      expect(await call('sales:get', inv.id)).toMatchObject({ status: 'ISSUED', number: inv.number })
      expect(await call('journal:get', inv.entry_id)).not.toBeNull()
    } finally {
      await call('periods:reopen', p.id); await call('periods:delete', p.id)
    }
    await call('sales:cancel-issue', inv.id) // fine once the period is open again
  })

  it('sales: only drafts can be edited or deleted, and only issued invoices cancel', async () => {
    const inv = await issued(C)
    await expect(call('sales:issue', inv.id)).rejects.toThrow(/sudah terbit/i)
    await expect(call('sales:save', { id: inv.id, company_id: C, customer_id: inv.customer, date: '2027-07-01', lines: [{ description: 'x', quantity: 1, unit_price: 1, revenue_account_id: inv.a.revenue[0].id }] })).rejects.toThrow(/tidak bisa diubah/i)
    await expect(call('sales:delete', inv.id)).rejects.toThrow(/sudah terbit/i)
    const d = await draft(C)
    await expect(call('sales:cancel-issue', d.id)).rejects.toThrow(/belum terbit/i)
  })

  const settledOn = (lineId: string) =>
    (getDb().prepare('SELECT COALESCE(SUM(amount), 0) AS v FROM settlements WHERE origin_line_id = ?').get(lineId) as { v: number }).v
  const settlementCount = () => (getDb().prepare('SELECT COUNT(*) AS n FROM settlements').get() as { n: number }).n
  const pay = (id: string, over: Record<string, unknown>) => call('sales:pay', id, over)

  it('sales: partial payments settle the invoice exactly and show in the receivable ledger', async () => {
    const inv = await issued(C)
    const { a, customer, number } = inv
    const first = await pay(inv.id, { date: '2027-07-10', amount: 500_000, account_id: a.bank.id, reference: 'TF-001' })
    expect(first).toMatchObject({ ok: true, outstanding: 610_000 })
    let got = await call('sales:get', inv.id)
    expect(got).toMatchObject({ displayStatus: 'PARTIAL', settled: 500_000, outstanding: 610_000 })
    expect(got.payments).toHaveLength(1)
    const pj = await jbal(first.entry_id)
    expect(pj.e).toMatchObject({ is_posted: 1, entry_type: 'ADJUSTMENT', reference: number })
    expect(pj.e.entry_number).toMatch(/^TRM-20270710-/)
    expect(pj.debit).toBe(500_000)
    expect(pj.credit).toBe(500_000)
    expect(lineSum(pj.e, a.bank.id, 'DEBIT')).toBe(500_000)
    const credit = pj.e.lines.find((l: any) => l.account_id === a.ar.id)
    expect(credit).toMatchObject({ type: 'CREDIT', amount: 500_000, party_id: customer })

    const second = await pay(inv.id, { date: '2027-07-12', amount: 610_000, account_id: a.bank.id })
    expect(second.outstanding).toBe(0)
    got = await call('sales:get', inv.id)
    expect(got).toMatchObject({ displayStatus: 'PAID', outstanding: 0, settled: 1_110_000 })
    expect(settledOn(inv.invoice.ar_line_id ?? (await call('journal:get', inv.entry_id)).lines.find((l: any) => l.account_id === a.ar.id).id)).toBe(1_110_000)
    const aging = await call('subledger:aging', C, 'AR', '2027-07-31')
    expect(aging.rows.filter((r: any) => r.partyId === customer && r.open !== 0)).toHaveLength(0)
  })

  it('sales: a deduction settles part of the invoice', async () => {
    const inv = await issued(C)
    const { a } = inv
    const asset = a.accounts.find((x: any) => x.type === 'ASSET' && x.is_header === 0 && x.id !== a.bank.id && x.id !== a.ar.id)!
    const res = await pay(inv.id, { date: '2027-07-10', amount: 1_087_800, account_id: a.bank.id, deduction_amount: 22_200, deduction_account_id: asset.id })
    expect(res.outstanding).toBe(0)
    expect(await call('sales:get', inv.id)).toMatchObject({ displayStatus: 'PAID', settled: 1_110_000 })
    const j = await jbal(res.entry_id)
    expect(j.debit).toBe(1_110_000)
    expect(j.credit).toBe(1_110_000)
    expect(lineSum(j.e, a.bank.id, 'DEBIT')).toBe(1_087_800)
    expect(lineSum(j.e, asset.id, 'DEBIT')).toBe(22_200)
    expect(lineSum(j.e, a.ar.id, 'CREDIT')).toBe(1_110_000)
  })

  it('sales: refuses a wrong payment and writes nothing', async () => {
    const inv = await issued(C)
    const { a } = inv
    const asset = a.accounts.find((x: any) => x.type === 'ASSET' && x.is_header === 0 && x.id !== a.bank.id && x.id !== a.ar.id)!
    const header = { id: 'sales-pay-header' }
    await call('accounts:upsert', { id: header.id, company_id: C, code: '1-9990', name: 'Header uji penjualan', type: 'ASSET', is_header: 1, normal_balance: 'DEBIT', is_active: 1 })
    const other = 'company-sales-pay'
    await call('companies:upsert', { id: other, name: 'PT Lain Bayar', legal_name: null, npwp: null, address: null, phone: null, email: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 11, is_active: 1 })
    await call('accounts:upsert', { id: 'sales-pay-bank', company_id: other, code: '1-9001', name: 'Kas Lain', type: 'ASSET', is_header: 0, normal_balance: 'DEBIT', is_active: 1 })
    const ok = { date: '2027-07-10', amount: 1000, account_id: a.bank.id }
    const jBefore = (await call<any[]>('journal:list', C)).length
    const sBefore = settlementCount()
    const bad = (patch: Record<string, unknown>, re: RegExp, id = inv.id) => expect(pay(id, { ...ok, ...patch })).rejects.toThrow(re)

    await bad({ amount: 1_110_000.01 }, /melebihi/i)
    await bad({ amount: 0 }, /jumlah/i)
    await bad({ amount: -5 }, /jumlah/i)
    await bad({ date: '2027-06-30' }, /tanggal/i)
    await bad({ date: 'besok' }, /tanggal/i)
    await bad({ account_id: 'sales-pay-bank' }, /akun/i)
    await bad({ account_id: a.ar.id }, /akun/i)
    await bad({ account_id: header.id }, /akun/i)
    await bad({ deduction_amount: 100 }, /akun potongan/i)
    await bad({ deduction_amount: 100, deduction_account_id: a.ar.id }, /akun potongan/i)
    await bad({ amount: 1_110_000, deduction_amount: 1, deduction_account_id: asset.id }, /melebihi/i)
    const d = await draft(C)
    await bad({}, /belum terbit/i, d.id)
    const p = await call('periods:create', { company_id: C, name: 'Okt 2027 uji', start_date: '2027-10-01', end_date: '2027-10-31' })
    await call('periods:close', p.id)
    try { await bad({ date: '2027-10-15' }, /sudah ditutup/i) } finally { await call('periods:reopen', p.id); await call('periods:delete', p.id) }
    await pay(inv.id, { ...ok, amount: 1_110_000 })
    await bad({ amount: 1 }, /melebihi/i) // already fully paid

    await call('companies:delete', other)
    await call('accounts:delete', header.id)
    expect((await call<any[]>('journal:list', C)).length).toBe(jBefore + 1) // only the one valid payment
    expect(settlementCount()).toBe(sBefore + 1)
  })

  it('sales: cancelling a payment reopens the invoice; an invoice with a payment cannot have its issue cancelled', async () => {
    const inv = await issued(C)
    const { a } = inv
    const res = await pay(inv.id, { date: '2027-07-10', amount: 400_000, account_id: a.bank.id })
    await expect(call('sales:cancel-issue', inv.id)).rejects.toThrow(/dibayar|dialokasikan/i)
    const payment = (await call('sales:get', inv.id)).payments[0]

    const p = await call('periods:create', { company_id: C, name: 'Jul 2027 bayar', start_date: '2027-07-01', end_date: '2027-07-31' })
    await call('periods:close', p.id)
    try { await expect(call('sales:cancel-payment', payment.id)).rejects.toThrow(/sudah ditutup/i) } finally { await call('periods:reopen', p.id); await call('periods:delete', p.id) }
    expect(await call('journal:get', res.entry_id)).not.toBeNull()

    await call('sales:cancel-payment', payment.id)
    expect(await call('journal:get', res.entry_id)).toBeNull()
    expect(await call('sales:get', inv.id)).toMatchObject({ displayStatus: 'ISSUED', outstanding: 1_110_000, settled: 0, payments: [] })
    await call('sales:cancel-issue', inv.id) // now allowed
    expect(await call('sales:get', inv.id)).toMatchObject({ status: 'DRAFT' })
  })

  it('sales: overdue is flagged for unpaid invoices past their due date', async () => {
    const old = await issued(C, { date: '2020-01-01', due_date: '2020-01-31' }).catch(() => null)
    // 2020 may sit in a closed period of the demo company: fall back to an issue date far in the past that is open
    const inv = old ?? await issued(C, { date: '2027-01-05', due_date: '2027-01-20' })
    expect((await call<any[]>('sales:list', C)).find(i => i.id === inv.id)).toMatchObject({ overdue: true, displayStatus: 'ISSUED' })
    await pay(inv.id, { date: '2027-02-01', amount: 1_110_000, account_id: inv.a.bank.id })
    expect((await call<any[]>('sales:list', C)).find(i => i.id === inv.id)).toMatchObject({ overdue: false, displayStatus: 'PAID' })
    const d = await draft(C, { date: '2027-01-05', due_date: '2027-01-20' })
    expect((await call<any[]>('sales:list', C)).find(i => i.id === d.id)).toMatchObject({ overdue: false })
  })

  it('sales: an issued invoice can be saved as PDF, a draft cannot', async () => {
    const d = await draft(C)
    await expect(call('sales:print', d.id)).rejects.toThrow(/belum terbit/i)
    const inv = await issued(C)
    downloads.length = 0; printed.length = 0
    const res = await call('sales:print', inv.id)
    expect(res.ok).toBe(true)
    expect(printed).toHaveLength(1)
    expect(printed[0]).toContain(inv.number)
    expect(printed[0]).toContain('1.110.000')
  })

  it('sales: a company with issued and paid invoices can be deleted', async () => {
    const other = 'company-sales-del'
    await call('companies:upsert', { id: other, name: 'PT Hapus Jual', legal_name: null, npwp: null, address: null, phone: null, email: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 11, is_active: 1 })
    const acc = (id: string, code: string, name: string, type: string, nb: string, sub_type: string | null = null) =>
      call('accounts:upsert', { id, company_id: other, code, name, type, sub_type, is_header: 0, normal_balance: nb, is_active: 1 })
    await acc('sd-bank', '1-1000', 'Bank', 'ASSET', 'DEBIT', 'CASH_BANK')
    await acc('sd-ar', '1-1100', 'Piutang Usaha', 'ASSET', 'DEBIT', 'AR_CONTROL')
    await acc('sd-ppn', '2-1200', 'PPN Keluaran', 'LIABILITY', 'CREDIT', 'PPN_KELUARAN')
    await acc('sd-rev', '4-1000', 'Pendapatan', 'INCOME', 'CREDIT')
    const customer = await newCustomer(other)
    const saved = await call('sales:save', { company_id: other, customer_id: customer.id, date: '2027-07-01', tax_rate: 0.11, lines: [{ description: 'Jasa', quantity: 1, unit_price: 100_000, revenue_account_id: 'sd-rev' }] })
    await call('sales:issue', saved.id)
    await call('sales:pay', saved.id, { date: '2027-07-05', amount: 50_000, account_id: 'sd-bank' })
    await call('companies:delete', other)
    expect(await call('sales:get', saved.id)).toBeNull()
    expect(await call<any[]>('companies:list')).toHaveLength(1)
  })

  // ---- review follow-ups ----------------------------------------------------------------------
  it('review: an invoice\'s stock movement cannot be cancelled from Persediaan, but un-issuing still works', async () => {
    const it = await stockItem(C)
    const a = await salesAccounts(C)
    const inv = await issued(C, {}, [{ description: 'Kertas', item_id: it.id, quantity: 3, unit_price: 5000, revenue_account_id: a.revenue[0].id }])
    const hist = await call<any[]>('inventory:history', it.id)
    await expect(call('inventory:cancel-last', hist[hist.length - 1].id)).rejects.toThrow(/faktur/i)
    expect(await itemRow(it.id)).toMatchObject({ quantity: 7 })
    expect(await call('journal:get', hist[hist.length - 1].journal_entry_id)).not.toBeNull()
    await call('sales:cancel-issue', inv.id)
    expect(await itemRow(it.id)).toMatchObject({ quantity: 10 })
    expect(await call<any[]>('inventory:history', it.id)).toHaveLength(1)
  })

  it('review: journals made by Penjualan and Persediaan cannot be unposted, edited or deleted from the Journal page', async () => {
    const it = await stockItem(C)
    const a = await salesAccounts(C)
    const inv = await issued(C, {}, [{ description: 'Kertas', item_id: it.id, quantity: 2, unit_price: 5000, revenue_account_id: a.revenue[0].id }])
    const paid = await pay(inv.id, { date: '2027-07-05', amount: 1000, account_id: a.bank.id })
    const stockEntry = (await call<any[]>('inventory:history', it.id))[1].journal_entry_id
    for (const id of [inv.entry_id, paid.entry_id, stockEntry]) {
      await expect(call('journal:unpost', id)).rejects.toThrow(/dibuat otomatis/i)
    }
    // belt and braces: even if one were unposted behind the app's back, delete and edit stay refused
    getDb().prepare('UPDATE journal_entries SET is_posted = 0 WHERE id = ?').run(inv.entry_id)
    try {
      await expect(call('journal:delete', inv.entry_id)).rejects.toThrow(/dibuat otomatis/i)
      const e = await call('journal:get', inv.entry_id)
      await expect(call('journal:upsert', { ...e, lines: undefined }, e.lines)).rejects.toThrow(/dibuat otomatis/i)
    } finally {
      getDb().prepare('UPDATE journal_entries SET is_posted = 1 WHERE id = ?').run(inv.entry_id)
    }
    expect(await call('journal:get', inv.entry_id)).not.toBeNull()
  })

  it('review: an invoice number is never reused, and a taken number is skipped', async () => {
    const inv = await issued(C)
    await call('sales:cancel-issue', inv.id)
    await expect(call('sales:delete', inv.id)).rejects.toThrow(/pernah terbit/i) // deleting would free the number
    const line = [{ description: 'x', quantity: 1, unit_price: 1000, revenue_account_id: inv.a.revenue[0].id }]
    await expect(call('sales:save', { id: inv.id, company_id: C, customer_id: inv.customer, date: '2028-01-05', lines: line })).rejects.toThrow(/tahun/i)
    await call('sales:save', { id: inv.id, company_id: C, customer_id: inv.customer, date: '2027-12-30', lines: line }) // same year is fine
    expect((await call('sales:issue', inv.id)).number).toBe(inv.number)

    // a manual/imported journal already uses the next number: issuing must skip it instead of failing
    const taken = await nextSeq(C, 2027)
    await call('journal:upsert',
      { id: 'je-taken-fp', company_id: C, period_id: null, entry_number: taken, date: '2027-07-01', description: 'Nomor dipakai', reference: null, entry_type: 'MANUAL', is_posted: 0 },
      [{ id: 'jl-taken-1', entry_id: 'je-taken-fp', account_id: inv.a.bank.id, type: 'DEBIT', amount: 1, description: null, sort_order: 0, party_id: null, due_date: null, wh: null },
       { id: 'jl-taken-2', entry_id: 'je-taken-fp', account_id: inv.a.revenue[0].id, type: 'CREDIT', amount: 1, description: null, sort_order: 1, party_id: null, due_date: null, wh: null }])
    const next = await issued(C)
    expect(next.number).not.toBe(taken)
    expect(next.number).toMatch(/^FP-2027-\d{4}$/)
    await call('journal:delete', 'je-taken-fp')
  })

  it('review: a payment of only a deduction is allowed, and a bad payment account gives a readable message', async () => {
    const inv = await issued(C)
    const { a } = inv
    const asset = a.accounts.find((x: any) => x.type === 'ASSET' && x.is_header === 0 && x.id !== a.bank.id && x.id !== a.ar.id)!
    const res = await pay(inv.id, { date: '2027-07-05', amount: 0, account_id: '', deduction_amount: 5000, deduction_account_id: asset.id })
    expect(res.outstanding).toBe(1_105_000)
    const j = await jbal(res.entry_id)
    expect(j.e.lines).toHaveLength(2)
    expect(j.debit).toBe(5000)
    expect(j.credit).toBe(5000)
    await expect(pay(inv.id, { date: '2027-07-05', amount: 1000, account_id: '' })).rejects.toThrow(/akun/i)
    await expect(pay(inv.id, { date: '2027-07-05', amount: 1000, account_id: a.bank.id, deduction_amount: 10, deduction_account_id: a.ppn.id })).rejects.toThrow(/akun potongan/i)
  })

  it('review: a customer or item used by a draft invoice cannot be deleted, with a readable message', async () => {
    const it = await newItem(C)
    const a = await salesAccounts(C)
    const d = await draft(C, {}, [{ description: 'Kertas', item_id: it.id, quantity: 1, unit_price: 1000, revenue_account_id: a.revenue[0].id }])
    await expect(call('parties:delete', d.customer)).rejects.toThrow(/faktur/i)
    await expect(call('inventory:item-delete', it.id)).rejects.toThrow(/faktur/i)
    await call('sales:delete', d.id)
    await call('inventory:item-delete', it.id) // free again
    await call('parties:delete', d.customer)
  })

  it('review: unit prices are stored in whole cents so that printed lines multiply', async () => {
    const a = await salesAccounts(C)
    const d = await draft(C, {}, [{ description: 'Harga aneh', quantity: 3, unit_price: 33_333.333, revenue_account_id: a.revenue[0].id }])
    const inv = await call('sales:get', d.id)
    expect(inv.lines[0]).toMatchObject({ unit_price: 33_333.33, subtotal: 99_999.99 })
  })

  it('review: issuing re-checks the customer and revenue account, and payments need a live receivable account', async () => {
    const a = await salesAccounts(C)
    const d = await draft(C)
    const revAcc = a.accounts.find(x => x.id === a.revenue[0].id) as any
    await call('accounts:upsert', { ...revAcc, is_active: 0 })
    try { await expect(call('sales:issue', d.id)).rejects.toThrow(/pendapatan/i) } finally { await call('accounts:upsert', revAcc) }
    await call('parties:set-active', d.customer, false)
    try { await expect(call('sales:issue', d.id)).rejects.toThrow(/pelanggan/i) } finally { await call('parties:set-active', d.customer, true) }

    const inv = await issued(C)
    const arAcc = a.accounts.find(x => x.id === a.ar.id) as any
    await call('accounts:upsert', { ...arAcc, sub_type: null })
    try { await expect(pay(inv.id, { date: '2027-07-05', amount: 1000, account_id: a.bank.id })).rejects.toThrow(/piutang/i) } finally { await call('accounts:upsert', arAcc) }
  })

  it('review: cancelling a payment is refused when its receipt was re-allocated to another invoice', async () => {
    const first = await issued(C)
    const customer = first.customer
    const second = await issued(C, { customer_id: customer })
    const res = await pay(first.id, { date: '2027-07-05', amount: 100_000, account_id: first.a.bank.id })
    const creditLine = (await call('journal:get', res.entry_id)).lines.find((l: any) => l.type === 'CREDIT')
    const arLineOf = async (id: string) => (await call('journal:get', id)).lines.find((l: any) => l.account_id === first.a.ar.id && l.type === 'DEBIT')
    const settle = getDb().prepare('SELECT id FROM settlements WHERE settling_line_id = ?').get(creditLine.id) as { id: string }
    await call('subledger:unallocate', settle.id)
    await call('subledger:allocate', [{ originLineId: (await arLineOf(second.entry_id)).id, settlingLineId: creditLine.id, amount: 100_000 }])
    const payment = (await call('sales:get', first.id)).payments[0]
    await expect(call('sales:cancel-payment', payment.id)).rejects.toThrow(/faktur lain|alokasi/i)
    expect(await call('journal:get', res.entry_id)).not.toBeNull()
    expect((await call('sales:get', second.id)).settled).toBe(100_000)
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
