import { ipcMain, dialog } from 'electron'
import { getDb } from '../db'
import ExcelJS from 'exceljs'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { newSheet, addTitleBlock, addColumnHeaders, addItem, addGrandTotal } from '../excel-style'
import { assertNotLocked, findLockingPeriod } from './periods'
import { CONTROL_SUB_TYPES, isIsoDate } from '../subledger'
import { syncWithholdings } from './withholding'

// A key sent as `undefined` (the Excel import leaves the optional ones out that way) would override a default of `null`
// in a spread and then fail to bind ("SQLite3 can only bind numbers, strings, …"): leave such keys out.
const withoutUndefined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

function idr(n: number) {
  return new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n)
}

type Db = ReturnType<typeof getDb>
type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'POST' | 'UNPOST'

export function snapshotEntry(db: Db, id: string) {
  const entry = db.prepare('SELECT * FROM journal_entries WHERE id = ?').get(id)
  if (!entry) return null
  const lines = db.prepare('SELECT * FROM journal_lines WHERE entry_id = ? ORDER BY sort_order').all(id)
  return { entry, lines }
}

export function logAudit(db: Db, params: {
  companyId: string; entityId: string; entryNumber?: string | null
  action: AuditAction; before: unknown; after: unknown
}) {
  db.prepare(`
    INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
    VALUES (?, ?, 'journal_entry', ?, ?, ?, ?, ?)
  `).run(
    randomUUID(), params.companyId, params.entityId, params.entryNumber ?? null, params.action,
    params.before !== null && params.before !== undefined ? JSON.stringify(params.before) : null,
    params.after !== null && params.after !== undefined ? JSON.stringify(params.after) : null,
  )
}

// Enforces double-entry integrity: every journal entry's lines must sum to
// equal debit and credit, and must contain actual amounts (not a vacuous 0=0 entry).
export function assertBalanced(lines: { type: string; amount: unknown }[], label: string) {
  const debit  = lines.filter(l => l.type === 'DEBIT').reduce((s, l) => s + (Number(l.amount) || 0), 0)
  const credit = lines.filter(l => l.type === 'CREDIT').reduce((s, l) => s + (Number(l.amount) || 0), 0)
  if (debit === 0 && credit === 0) {
    throw new Error(`Entri ${label} kosong: minimal harus ada satu baris debit dan satu baris kredit.`)
  }
  if (Math.abs(debit - credit) > 0.01) {
    throw new Error(`Entri ${label} tidak seimbang: Debit Rp ${idr(debit)} ≠ Kredit Rp ${idr(credit)}.`)
  }
}

// True when any line of the entry is part of a receivable/payable allocation (settlement).
// Journals that Penjualan, Persediaan and Aset Tetap post on their own are tied to a document (invoice, payment, stock
// movement, disposal). Changing or deleting them from the Journal page would leave that document pointing at nothing.
export function autoJournalOwner(db: Db, entryId: string): { module: string; menu: string } | null {
  const sales = db.prepare('SELECT 1 FROM sales_invoices WHERE journal_entry_id = ? UNION ALL SELECT 1 FROM sales_payments WHERE journal_entry_id = ? LIMIT 1').get(entryId, entryId)
  if (sales) return { module: 'Penjualan', menu: 'Penjualan' }
  if (db.prepare('SELECT 1 FROM inventory_movements WHERE journal_entry_id = ? LIMIT 1').get(entryId)) return { module: 'Persediaan', menu: 'Persediaan' }
  if (db.prepare('SELECT 1 FROM fixed_assets WHERE disposal_journal_id = ? LIMIT 1').get(entryId)) return { module: 'Aset Tetap', menu: 'Aset Tetap' }
  return null
}

function assertNotAutoJournal(db: Db, entryId: unknown, entryNumber: unknown) {
  const owner = typeof entryId === 'string' ? autoJournalOwner(db, entryId) : null
  if (owner) {
    throw new Error(`Entri ${entryNumber} dibuat otomatis oleh ${owner.module}, jadi tidak bisa diubah, di-unpost, atau dihapus dari Jurnal. Batalkan lewat menu ${owner.menu}.`)
  }
}

export function entryHasAllocations(db: Db, entryId: string): boolean {
  return !!db.prepare(`
    SELECT 1 FROM settlements s
    JOIN journal_lines jl ON jl.id IN (s.origin_line_id, s.settling_line_id)
    WHERE jl.entry_id = ? LIMIT 1
  `).get(entryId)
}

// Party tagging is only meaningful on receivable/payable control accounts. Anything the
// renderer sends for other lines is dropped here rather than trusted, so a line whose
// account was changed after a party was picked can't leave a stray party behind. Parties
// must belong to the entry's own company.
export function resolveLineParties<T extends Record<string, unknown>>(db: Db, companyId: string, lines: T[]): (T & { party_id: string | null; due_date: string | null })[] {
  const controlIds = new Set(
    (db.prepare(`
      SELECT id FROM accounts WHERE company_id = ? AND sub_type IN (${CONTROL_SUB_TYPES.map(() => '?').join(',')})
    `).all(companyId, ...CONTROL_SUB_TYPES) as { id: string }[]).map(r => r.id)
  )
  const partyOk = new Map<string, boolean>()
  const getParty = db.prepare('SELECT company_id FROM parties WHERE id = ?')

  return lines.map(l => {
    if (!controlIds.has(String(l.account_id))) return { ...l, party_id: null, due_date: null }

    const partyId = l.party_id ? String(l.party_id) : null
    if (partyId) {
      if (!partyOk.has(partyId)) {
        const p = getParty.get(partyId) as { company_id: string } | undefined
        partyOk.set(partyId, !!p && p.company_id === companyId)
      }
      if (!partyOk.get(partyId)) throw new Error('Pihak pada salah satu baris tidak ditemukan di perusahaan ini.')
    }
    const due = l.due_date ? String(l.due_date) : null
    if (due && !isIsoDate(due)) throw new Error(`Tanggal jatuh tempo tidak valid: ${due}`)
    return { ...l, party_id: partyId, due_date: due }
  })
}

export function registerJournalHandlers() {
  const db = () => getDb()

  ipcMain.handle('journal:list', (_e, companyId: string, filters?: { from?: string; to?: string; search?: string }) => {
    let sql = `
      SELECT je.*,
        (SELECT SUM(amount) FROM journal_lines WHERE entry_id = je.id AND type = 'DEBIT')  AS total_debit,
        (SELECT SUM(amount) FROM journal_lines WHERE entry_id = je.id AND type = 'CREDIT') AS total_credit
      FROM journal_entries je
      WHERE je.company_id = ?
    `
    const params: unknown[] = [companyId]
    if (filters?.from)   { sql += ' AND je.date >= ?'; params.push(filters.from) }
    if (filters?.to)     { sql += ' AND je.date <= ?'; params.push(filters.to) }
    if (filters?.search) { sql += ' AND (je.description LIKE ? OR je.entry_number LIKE ?)'; params.push(`%${filters.search}%`, `%${filters.search}%`) }
    sql += ' ORDER BY je.date DESC, je.entry_number DESC'
    return db().prepare(sql).all(...params)
  })

  ipcMain.handle('journal:get', (_e, id: string) => {
    const entry = db().prepare('SELECT * FROM journal_entries WHERE id = ?').get(id)
    if (!entry) return null
    const lines = db().prepare(`
      SELECT jl.*, a.code AS account_code, a.name AS account_name, p.name AS party_name
      FROM journal_lines jl
      LEFT JOIN accounts a ON a.id = jl.account_id
      LEFT JOIN parties p ON p.id = jl.party_id
      WHERE jl.entry_id = ?
      ORDER BY jl.sort_order
    `).all(id) as { id: string }[]
    // The PPh details live in their own table; hand them back on the line they belong to, in the shape
    // journal:upsert takes, so an edit form can send them again and the tax record (and its proof number) is kept.
    const wh = new Map((db().prepare('SELECT line_id, type_id, base, party_id FROM withholdings WHERE entry_id = ?').all(id) as
      { line_id: string | null; type_id: string; base: number; party_id: string | null }[]).map(w => [w.line_id, { type_id: w.type_id, base: w.base, party_id: w.party_id }]))
    return { ...entry as object, lines: lines.map(l => ({ ...l, wh: wh.get(l.id) ?? null })) }
  })

  ipcMain.handle('journal:upsert', (_e, rawEntry: Record<string, unknown>, rawLines: Record<string, unknown>[]) => {
    // The form leaves blank optional fields (reference, line description) undefined; SQLite can only bind null for "no value".
    const blankToNull = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? null : v]))
    const entry = blankToNull(rawEntry)
    const lines = rawLines.map(blankToNull)
    assertBalanced(lines as { type: string; amount: unknown }[], String(entry.entry_number ?? entry.id ?? ''))

    const now = new Date().toISOString()
    const existing = db().prepare('SELECT * FROM journal_entries WHERE id = ?').get(entry.id) as Record<string, unknown> | undefined

    if (existing) assertNotAutoJournal(db(), existing.id, existing.entry_number)
    if (existing?.is_posted) {
      throw new Error(`Entri ${existing.entry_number} sudah diposting dan tidak bisa diubah. Batalkan posting (Unpost) terlebih dahulu jika perlu koreksi.`)
    }
    if (existing) assertNotLocked(db(), String(existing.company_id), String(existing.date), `Entri ${existing.entry_number}`)
    assertNotLocked(db(), String(entry.company_id), String(entry.date), `Entri ${entry.entry_number ?? ''}`)

    const lineRows = resolveLineParties(db(), String(entry.company_id), lines)
    const before = existing ? snapshotEntry(db(), String(entry.id)) : null

    const upsertEntry = db().transaction(() => {
      if (existing) {
        db().prepare(`
          UPDATE journal_entries SET
            period_id=@period_id, entry_number=@entry_number, date=@date,
            description=@description, reference=@reference, entry_type=@entry_type,
            is_posted=@is_posted, posted_at=@posted_at, updated_at=@updated_at
          WHERE id=@id
        `).run({ posted_at: null, ...entry, updated_at: now })
        db().prepare('DELETE FROM journal_lines WHERE entry_id = ?').run(entry.id)
      } else {
        db().prepare(`
          INSERT INTO journal_entries
            (id, company_id, period_id, entry_number, date, description, reference,
             entry_type, is_posted, posted_at, created_by, created_at, updated_at)
          VALUES
            (@id, @company_id, @period_id, @entry_number, @date, @description, @reference,
             @entry_type, @is_posted, @posted_at, @created_by, @created_at, @updated_at)
        `).run({ posted_at: null, created_by: null, ...entry, created_at: now, updated_at: now })
      }

      const lineStmt = db().prepare(`
        INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date)
        VALUES (@id, @entry_id, @account_id, @type, @amount, @description, @sort_order, @party_id, @due_date)
      `)
      // `wh` (PPh withholding details) is not a journal_lines column; it feeds the tax records.
      for (const line of lineRows) {
        const columns: Record<string, unknown> = { ...line }
        delete columns.wh
        lineStmt.run(columns)
      }
      syncWithholdings(db(), { id: String(entry.id), company_id: String(entry.company_id), date: String(entry.date) }, lineRows as never)

      logAudit(db(), {
        companyId: String(entry.company_id), entityId: String(entry.id),
        entryNumber: String(entry.entry_number ?? ''),
        action: existing ? 'UPDATE' : 'CREATE',
        before, after: snapshotEntry(db(), String(entry.id)),
      })
    })

    upsertEntry()
    return { ok: true }
  })

  ipcMain.handle('journal:delete', (_e, id: string) => {
    const existing = db().prepare('SELECT * FROM journal_entries WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!existing) return { ok: true }
    assertNotAutoJournal(db(), id, existing.entry_number)
    if (existing.is_posted) {
      throw new Error(`Entri ${existing.entry_number} sudah diposting dan tidak bisa dihapus. Batalkan posting (Unpost) terlebih dahulu jika perlu dihapus.`)
    }
    assertNotLocked(db(), String(existing.company_id), String(existing.date), `Entri ${existing.entry_number}`)

    const before = snapshotEntry(db(), id)
    const del = db().transaction(() => {
      db().prepare('DELETE FROM journal_entries WHERE id = ?').run(id)
      logAudit(db(), {
        companyId: String(existing.company_id), entityId: id,
        entryNumber: String(existing.entry_number ?? ''),
        action: 'DELETE', before, after: null,
      })
    })
    del()
    return { ok: true }
  })

  ipcMain.handle('journal:post', (_e, id: string) => {
    const existing = db().prepare('SELECT * FROM journal_entries WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!existing) throw new Error('Entri tidak ditemukan.')
    if (existing.is_posted) throw new Error(`Entri ${existing.entry_number} sudah diposting.`)
    assertNotLocked(db(), String(existing.company_id), String(existing.date), `Entri ${existing.entry_number}`)

    const before = snapshotEntry(db(), id)
    const now = new Date().toISOString()
    const post = db().transaction(() => {
      db().prepare('UPDATE journal_entries SET is_posted = 1, posted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
      logAudit(db(), {
        companyId: String(existing.company_id), entityId: id,
        entryNumber: String(existing.entry_number ?? ''),
        action: 'POST', before, after: snapshotEntry(db(), id),
      })
    })
    post()
    return { ok: true }
  })

  ipcMain.handle('journal:unpost', (_e, id: string) => {
    const existing = db().prepare('SELECT * FROM journal_entries WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!existing) throw new Error('Entri tidak ditemukan.')
    if (!existing.is_posted) throw new Error(`Entri ${existing.entry_number} belum diposting.`)
    assertNotAutoJournal(db(), id, existing.entry_number)
    assertNotLocked(db(), String(existing.company_id), String(existing.date), `Entri ${existing.entry_number}`)
    if (entryHasAllocations(db(), id)) {
      throw new Error(`Entri ${existing.entry_number} sudah dialokasikan ke pelunasan piutang/hutang. Hapus alokasinya di kartu pelanggan/pemasok terlebih dahulu, baru batalkan posting.`)
    }

    const before = snapshotEntry(db(), id)
    const now = new Date().toISOString()
    const unpost = db().transaction(() => {
      db().prepare('UPDATE journal_entries SET is_posted = 0, posted_at = NULL, updated_at = ? WHERE id = ?').run(now, id)
      logAudit(db(), {
        companyId: String(existing.company_id), entityId: id,
        entryNumber: String(existing.entry_number ?? ''),
        action: 'UNPOST', before, after: snapshotEntry(db(), id),
      })
    })
    unpost()
    return { ok: true }
  })

  ipcMain.handle('journal:audit-log', (_e, entryId: string) => {
    return db().prepare(`
      SELECT id, action, snapshot_before, snapshot_after, created_at
      FROM audit_log
      WHERE entity_type = 'journal_entry' AND entity_id = ?
      ORDER BY created_at DESC, rowid DESC
    `).all(entryId)
  })

  ipcMain.handle('journal:bulk-insert', (_e, entries: Record<string, unknown>[], lines: Record<string, unknown>[]) => {
    const linesByEntry = new Map<string, { type: string; amount: unknown }[]>()
    for (const l of lines) {
      const key = String(l.entry_id)
      if (!linesByEntry.has(key)) linesByEntry.set(key, [])
      linesByEntry.get(key)!.push(l as { type: string; amount: unknown })
    }
    const unbalanced: string[] = []
    for (const e of entries) {
      const entryLines = linesByEntry.get(String(e.id)) ?? []
      try {
        assertBalanced(entryLines, String(e.entry_number ?? e.id ?? ''))
      } catch {
        unbalanced.push(String(e.entry_number ?? e.id ?? ''))
      }
    }
    if (unbalanced.length > 0) {
      throw new Error(`${unbalanced.length} entri tidak seimbang, import dibatalkan: ${unbalanced.slice(0, 10).join(', ')}${unbalanced.length > 10 ? ', …' : ''}`)
    }

    const locked: string[] = []
    for (const e of entries) {
      if (findLockingPeriod(db(), String(e.company_id), String(e.date))) {
        locked.push(String(e.entry_number ?? e.id ?? ''))
      }
    }
    if (locked.length > 0) {
      throw new Error(`${locked.length} entri berada di periode yang sudah ditutup, import dibatalkan: ${locked.slice(0, 10).join(', ')}${locked.length > 10 ? ', …' : ''}`)
    }

    // Party / due date are validated exactly like a manual entry (company, control account);
    // lines without a party show up under "Tanpa pihak" in the aging report.
    const companyOfEntry = new Map(entries.map(e => [String(e.id), String(e.company_id)]))

    // Foreign keys are switched off for the bulk insert below, so nothing else would notice a line pointing at an
    // account that does not exist (or belongs to another company): it would be saved as an orphan that no report
    // can place. Refuse the whole batch instead.
    const accountState = db().prepare('SELECT is_header, is_active FROM accounts WHERE id = ? AND company_id = ?')
    const badAccounts = new Set<string>()
    for (const l of lines) {
      const a = accountState.get(String(l.account_id ?? ''), companyOfEntry.get(String(l.entry_id)) ?? '') as { is_header: number; is_active: number } | undefined
      if (!a || a.is_header === 1 || a.is_active === 0) badAccounts.add(String(l.account_id ?? '(kosong)'))
    }
    if (badAccounts.size > 0) {
      throw new Error(`${badAccounts.size} akun pada baris jurnal tidak ada di perusahaan ini, non-aktif, atau akun header, import dibatalkan: ${[...badAccounts].slice(0, 5).join(', ')}${badAccounts.size > 5 ? ', …' : ''}`)
    }
    const byCompany = new Map<string, Record<string, unknown>[]>()
    for (const l of lines) {
      const c = companyOfEntry.get(String(l.entry_id)) ?? ''
      if (!byCompany.has(c)) byCompany.set(c, [])
      byCompany.get(c)!.push(l)
    }
    const resolvedLines = [...byCompany].flatMap(([c, ls]) => resolveLineParties(db(), c, ls))

    const now = new Date().toISOString()
    db().pragma('foreign_keys = OFF')
    const bulk = db().transaction(() => {
      const eStmt = db().prepare(`
        INSERT OR IGNORE INTO journal_entries
          (id, company_id, period_id, entry_number, date, description, reference,
           entry_type, is_posted, created_at, updated_at)
        VALUES
          (@id, @company_id, @period_id, @entry_number, @date, @description, @reference,
           @entry_type, @is_posted, @created_at, @updated_at)
      `)
      // Track which entries were genuinely inserted (not skipped as dupes) so
      // the audit trail below only logs real creations.
      const created: Record<string, unknown>[] = []
      for (const e of entries) {
        const info = eStmt.run({ period_id: null, reference: null, ...withoutUndefined(e), created_at: now, updated_at: now })
        if (info.changes > 0) created.push(e)
      }

      const lStmt = db().prepare(`
        INSERT OR IGNORE INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date)
        VALUES (@id, @entry_id, @account_id, @type, @amount, @description, @sort_order, @party_id, @due_date)
      `)
      // The statements use named parameters, which throw when a key is absent: callers (the Excel import) leave
      // the optional ones out, so they default to null here.
      for (const l of resolvedLines) lStmt.run({ description: null, ...withoutUndefined(l) })

      for (const e of created) {
        logAudit(db(), {
          companyId: String(e.company_id), entityId: String(e.id),
          entryNumber: String(e.entry_number ?? ''),
          action: 'CREATE', before: null, after: snapshotEntry(db(), String(e.id)),
        })
      }
    })
    try {
      bulk()
    } finally {
      db().pragma('foreign_keys = ON')
    }
    return { ok: true, count: entries.length }
  })

  ipcMain.handle('journal:ledger', (_e, companyId: string, accountId: string, from?: string, to?: string) => {
    let sql = `
      SELECT jl.*, je.date, je.entry_number, je.description AS entry_desc, je.reference
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.company_id = ? AND jl.account_id = ?
    `
    const params: unknown[] = [companyId, accountId]
    if (from) { sql += ' AND je.date >= ?'; params.push(from) }
    if (to)   { sql += ' AND je.date <= ?'; params.push(to) }
    sql += ' ORDER BY je.date, je.entry_number'
    return db().prepare(sql).all(...params)
  })

  ipcMain.handle('journal:export-excel', async (_e, companyId: string, filters?: { from?: string; to?: string; search?: string }) => {
    let sql = `
      SELECT je.*,
        (SELECT SUM(amount) FROM journal_lines WHERE entry_id = je.id AND type = 'DEBIT')  AS total_debit,
        (SELECT SUM(amount) FROM journal_lines WHERE entry_id = je.id AND type = 'CREDIT') AS total_credit
      FROM journal_entries je
      WHERE je.company_id = ?
    `
    const params: unknown[] = [companyId]
    if (filters?.from)   { sql += ' AND je.date >= ?'; params.push(filters.from) }
    if (filters?.to)     { sql += ' AND je.date <= ?'; params.push(filters.to) }
    if (filters?.search) { sql += ' AND (je.description LIKE ? OR je.entry_number LIKE ?)'; params.push(`%${filters.search}%`, `%${filters.search}%`) }
    sql += ' ORDER BY je.date DESC, je.entry_number DESC'
    const entries = db().prepare(sql).all(...params) as Record<string, unknown>[]

    let lineSql = `
      SELECT jl.*, a.code AS account_code, a.name AS account_name,
             je.entry_number, je.date, je.description AS entry_desc
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      LEFT JOIN accounts a ON a.id = jl.account_id
      WHERE je.company_id = ?
    `
    const lineParams: unknown[] = [companyId]
    if (filters?.from)   { lineSql += ' AND je.date >= ?'; lineParams.push(filters.from) }
    if (filters?.to)     { lineSql += ' AND je.date <= ?'; lineParams.push(filters.to) }
    if (filters?.search) { lineSql += ' AND (je.description LIKE ? OR je.entry_number LIKE ?)'; lineParams.push(`%${filters.search}%`, `%${filters.search}%`) }
    lineSql += ' ORDER BY je.date DESC, je.entry_number DESC, jl.sort_order'
    const lines = db().prepare(lineSql).all(...lineParams) as Record<string, unknown>[]

    const company = db().prepare('SELECT name FROM companies WHERE id = ?').get(companyId) as { name: string } | undefined
    const companyName = company?.name ?? 'Perusahaan'
    const periodLabel = filters?.from || filters?.to
      ? `Periode: ${filters.from ?? '...'} s/d ${filters.to ?? '...'}`
      : 'Seluruh Periode'
    const searchNote = filters?.search ? `Filter pencarian: "${filters.search}"` : undefined

    const wb = new ExcelJS.Workbook()

    const entrySheet = newSheet(wb, 'Jurnal', [16, 12, 34, 16, 12, 12, 16, 16])
    addTitleBlock(entrySheet, 8, companyName, 'Jurnal Umum', periodLabel, searchNote)
    addColumnHeaders(entrySheet, ['No. Jurnal', 'Tanggal', 'Keterangan', 'Referensi', 'Tipe', 'Status', 'Total Debit', 'Total Kredit'])
    let totalDebit = 0
    let totalCredit = 0
    for (const e of entries) {
      const debit = Number(e.total_debit ?? 0)
      const credit = Number(e.total_credit ?? 0)
      totalDebit += debit
      totalCredit += credit
      addItem(entrySheet, String(e.entry_number), [
        String(e.date), String(e.description), String(e.reference ?? ''),
        String(e.entry_type), e.is_posted ? 'Diposting' : 'Draft', debit, credit,
      ], 0)
    }
    addGrandTotal(entrySheet, 'TOTAL', [totalDebit, totalCredit], 6)

    const lineSheet = newSheet(wb, 'Baris Jurnal', [16, 12, 12, 30, 10, 16, 30])
    addTitleBlock(lineSheet, 7, companyName, 'Baris Jurnal (Detail)', periodLabel, searchNote)
    addColumnHeaders(lineSheet, ['No. Jurnal', 'Tanggal', 'Kode Akun', 'Nama Akun', 'Tipe', 'Jumlah', 'Keterangan'])
    for (const l of lines) {
      addItem(lineSheet, String(l.entry_number), [
        String(l.date), String(l.account_code ?? ''), String(l.account_name ?? ''),
        String(l.type), Number(l.amount), String(l.description ?? ''),
      ], 0)
    }

    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'Ekspor Jurnal ke Excel',
      defaultPath: `jurnal-${new Date().toISOString().slice(0, 10)}.xlsx`,
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    })

    if (canceled || !filePath) return { ok: false }

    const buf = await wb.xlsx.writeBuffer()
    fs.writeFileSync(filePath, Buffer.from(buf))
    return { ok: true, filePath }
  })

  // Lightweight handler: returns flat line fingerprints for smart deduplication in the import UI.
  ipcMain.handle('journal:dedup-fingerprints', (_e, companyId: string) => {
    return db().prepare(`
      SELECT je.date, je.entry_number, je.description, jl.account_id, jl.type, jl.amount
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.company_id = ?
    `).all(companyId)
  })
}
