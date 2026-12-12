import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import { snapshotEntry, logAudit, entryHasAllocations } from './journal'
import {
  AR_CONTROL, AP_CONTROL, CONTROL_SUB_TYPES, PARTY_TYPES, controlKindOf,
  addDays, digitsOnly, isIsoDate, isValidNpwp, nameKey,
} from '../subledger'

type PartyRow = {
  id: string; company_id: string; type: string; name: string; npwp: string | null
  address: string | null; email: string | null; phone: string | null
  payment_terms_days: number; is_active: number
}

const trimOrNull = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s === '' ? null : s
}

export function registerPartyHandlers() {
  const db = () => getDb()

  // Balances are derived from journal lines on the control accounts, never stored, so
  // they cannot drift from the ledger. Like the other reports they include every entry,
  // posted or not.
  ipcMain.handle('parties:list', (_e, companyId: string) => {
    return db().prepare(`
      SELECT p.*,
        (SELECT COUNT(*) FROM journal_lines jl WHERE jl.party_id = p.id) AS usage_count,
        COALESCE((
          SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END)
          FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
          WHERE jl.party_id = p.id AND a.sub_type = '${AR_CONTROL}'
        ), 0) AS ar_balance,
        COALESCE((
          SELECT SUM(CASE jl.type WHEN 'CREDIT' THEN jl.amount ELSE -jl.amount END)
          FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
          WHERE jl.party_id = p.id AND a.sub_type = '${AP_CONTROL}'
        ), 0) AS ap_balance
      FROM parties p
      WHERE p.company_id = ?
      ORDER BY p.is_active DESC, p.name COLLATE NOCASE
    `).all(companyId)
  })

  ipcMain.handle('parties:upsert', (_e, row: Record<string, unknown>) => {
    const name = String(row.name ?? '').trim()
    if (!name) throw new Error('Nama pihak wajib diisi.')

    const type = String(row.type)
    if (!(PARTY_TYPES as readonly string[]).includes(type)) throw new Error('Jenis pihak tidak valid.')

    const terms = Number(row.payment_terms_days ?? 30)
    if (!Number.isInteger(terms) || terms < 0 || terms > 3650) {
      throw new Error('Termin pembayaran harus berupa bilangan bulat 0–3650 hari.')
    }

    const npwp = trimOrNull(row.npwp)
    if (npwp && !isValidNpwp(npwp)) throw new Error('NPWP harus terdiri dari 15 atau 16 digit.')

    const id = String(row.id || randomUUID())
    const companyId = String(row.company_id)
    const others = db().prepare('SELECT id, name, npwp FROM parties WHERE company_id = ? AND id != ?')
      .all(companyId, id) as { id: string; name: string; npwp: string | null }[]
    const sameName = others.find(o => nameKey(o.name) === nameKey(name))
    if (sameName) throw new Error(`Pihak "${sameName.name}" sudah ada.`)
    if (npwp) {
      const sameNpwp = others.find(o => o.npwp && digitsOnly(o.npwp) === digitsOnly(npwp))
      if (sameNpwp) throw new Error(`NPWP ini sudah dipakai oleh "${sameNpwp.name}".`)
    }

    const now = new Date().toISOString()
    const values = {
      id, company_id: companyId, type, name, npwp,
      address: trimOrNull(row.address), email: trimOrNull(row.email), phone: trimOrNull(row.phone),
      payment_terms_days: terms, is_active: row.is_active === 0 ? 0 : 1, now,
    }
    const exists = db().prepare('SELECT 1 FROM parties WHERE id = ?').get(id)
    if (exists) {
      db().prepare(`
        UPDATE parties SET type=@type, name=@name, npwp=@npwp, address=@address, email=@email,
          phone=@phone, payment_terms_days=@payment_terms_days, is_active=@is_active, updated_at=@now
        WHERE id=@id AND company_id=@company_id
      `).run(values)
    } else {
      db().prepare(`
        INSERT INTO parties (id, company_id, type, name, npwp, address, email, phone,
                             payment_terms_days, is_active, created_at, updated_at)
        VALUES (@id, @company_id, @type, @name, @npwp, @address, @email, @phone,
                @payment_terms_days, @is_active, @now, @now)
      `).run(values)
    }
    return { ok: true, party: db().prepare('SELECT * FROM parties WHERE id = ?').get(id) as PartyRow }
  })

  ipcMain.handle('parties:set-active', (_e, id: string, active: boolean) => {
    db().prepare('UPDATE parties SET is_active = ?, updated_at = ? WHERE id = ?')
      .run(active ? 1 : 0, new Date().toISOString(), id)
    return { ok: true }
  })

  ipcMain.handle('parties:delete', (_e, id: string) => {
    const used = (db().prepare('SELECT COUNT(*) AS c FROM journal_lines WHERE party_id = ?').get(id) as { c: number }).c
    if (used > 0) {
      throw new Error(`Pihak ini dipakai di ${used} baris jurnal dan tidak bisa dihapus. Nonaktifkan saja.`)
    }
    const invoices = (db().prepare('SELECT COUNT(*) AS c FROM sales_invoices WHERE customer_id = ?').get(id) as { c: number }).c
    if (invoices > 0) {
      throw new Error(`Pihak ini dipakai di ${invoices} faktur penjualan dan tidak bisa dihapus. Nonaktifkan saja.`)
    }
    db().prepare('DELETE FROM parties WHERE id = ?').run(id)
    return { ok: true }
  })

  // Worklist: receivable/payable lines that no party has been assigned to yet — historical
  // entries from before this feature, and anything that arrived through Excel import.
  ipcMain.handle('parties:unassigned', (_e, companyId: string) => {
    const rows = db().prepare(`
      SELECT jl.id, jl.entry_id, je.entry_number, je.date, je.description AS entry_desc,
             je.reference, je.is_posted, a.code AS account_code, a.name AS account_name,
             a.sub_type, jl.type, jl.amount, jl.due_date
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE je.company_id = ? AND jl.party_id IS NULL
        AND a.sub_type IN (${CONTROL_SUB_TYPES.map(() => '?').join(',')})
      ORDER BY je.date, je.entry_number, jl.sort_order
    `).all(companyId, ...CONTROL_SUB_TYPES) as (Record<string, unknown> & { sub_type: string })[]
    return rows.map(({ sub_type, ...r }) => ({ ...r, kind: controlKindOf(sub_type) }))
  })

  // The account this party's documents usually end up on: among the entries that already
  // carry a receivable/payable line for the party, the most frequent expense/revenue-type
  // account on the given side (DEBIT = what a purchase is booked to, CREDIT = what a sale
  // is booked to). Cash, VAT and the control accounts themselves are not "what it was for",
  // so they are excluded. Ties go to the most recent use.
  ipcMain.handle('parties:suggest-account', (_e, companyId: string, partyId: string, side: string) => {
    if (side !== 'DEBIT' && side !== 'CREDIT') throw new Error('Sisi jurnal tidak valid.')
    const row = db().prepare(`
      SELECT a.id AS accountId, a.code, a.name, COUNT(DISTINCT jl.entry_id) AS uses, MAX(je.date) AS lastUsed
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE je.company_id = ? AND jl.type = ?
        AND a.is_active = 1 AND a.is_header = 0
        AND (a.sub_type IS NULL OR a.sub_type NOT IN ('AR_CONTROL', 'AP_CONTROL', 'CASH_BANK', 'PPN_MASUKAN', 'PPN_KELUARAN'))
        AND jl.entry_id IN (
          SELECT jl2.entry_id FROM journal_lines jl2
          JOIN accounts a2 ON a2.id = jl2.account_id
          WHERE jl2.party_id = ? AND a2.sub_type IN ('AR_CONTROL', 'AP_CONTROL')
        )
      GROUP BY a.id
      ORDER BY uses DESC, lastUsed DESC
      LIMIT 1
    `).get(companyId, side, partyId)
    return row ?? null
  })

  // Assigns a party to existing lines. This only tags who a line belongs to — accounts and
  // amounts are untouched, so it is allowed on posted entries and closed periods (that is
  // the whole point of the worklist) — but each affected entry gets an UPDATE row in the
  // audit log with a before/after snapshot, like any other change to a journal entry.
  ipcMain.handle('parties:assign', (_e, lineIds: string[], partyId: string, dueDate?: string | null) => {
    if (!Array.isArray(lineIds) || lineIds.length === 0) throw new Error('Tidak ada baris yang dipilih.')
    if (dueDate && !isIsoDate(dueDate)) throw new Error(`Tanggal jatuh tempo tidak valid: ${dueDate}`)

    const party = db().prepare('SELECT * FROM parties WHERE id = ?').get(partyId) as PartyRow | undefined
    if (!party) throw new Error('Pihak tidak ditemukan.')

    const getLine = db().prepare(`
      SELECT jl.id, jl.entry_id, jl.due_date, je.company_id, je.date, je.entry_number, a.sub_type
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE jl.id = ?
    `)
    const setLine = db().prepare('UPDATE journal_lines SET party_id = ?, due_date = ? WHERE id = ?')

    const run = db().transaction(() => {
      const touched = new Map<string, { before: unknown; companyId: string; entryNumber: string }>()
      for (const id of lineIds) {
        const line = getLine.get(id) as
          | { id: string; entry_id: string; due_date: string | null; company_id: string; date: string; entry_number: string; sub_type: string | null }
          | undefined
        if (!line) throw new Error('Salah satu baris jurnal tidak ditemukan.')
        if (line.company_id !== party.company_id) throw new Error('Pihak dan baris jurnal berasal dari perusahaan yang berbeda.')
        if (!controlKindOf(line.sub_type)) throw new Error('Pihak hanya bisa ditetapkan pada baris akun piutang/hutang.')
        // Moving a line to another party would leave its allocations pointing at the wrong one.
        if (entryHasAllocations(db(), line.entry_id)) {
          throw new Error(`Entri ${line.entry_number} sudah dialokasikan ke pelunasan. Hapus alokasinya di kartu pihak sebelum mengganti pihaknya.`)
        }

        if (!touched.has(line.entry_id)) {
          touched.set(line.entry_id, {
            before: snapshotEntry(db(), line.entry_id), companyId: line.company_id, entryNumber: line.entry_number,
          })
        }
        // Explicit date wins; otherwise keep an existing one; otherwise derive from the
        // entry date and the party's payment terms so the line can be aged.
        const due = dueDate ?? line.due_date ?? addDays(line.date, party.payment_terms_days)
        setLine.run(partyId, due, id)
      }
      for (const [entryId, t] of touched) {
        logAudit(db(), {
          companyId: t.companyId, entityId: entryId, entryNumber: t.entryNumber,
          action: 'UPDATE', before: t.before, after: snapshotEntry(db(), entryId),
        })
      }
    })
    run()
    return { ok: true, count: lineIds.length }
  })
}
