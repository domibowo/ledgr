import { ipcMain } from 'electron'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'
import { assertNotLocked } from './periods'
import { resolveLineParties } from './journal'
import { isIsoDate } from '../subledger'
import { applyMovement, type MovementKind } from '../inventoryCosting'

export type Db = ReturnType<typeof getDb>

export type ItemRow = {
  id: string; company_id: string; code: string; name: string; unit: string
  inventory_account_id: string; cogs_account_id: string; is_active: number
  quantity: number; avgCost: number; value: number
  lastMovementDate: string | null; hasMovements: boolean
}

type ItemInput = {
  id?: string; company_id: string; code: string; name: string; unit: string
  inventory_account_id: string; cogs_account_id: string; is_active?: boolean
}

export type MoveInput = {
  item_id: string; kind: MovementKind; date: string; quantity: number; unit_cost?: number
  counter_account_id?: string | null; party_id?: string | null; reference?: string | null; description?: string | null
}

type ItemRecord = {
  id: string; company_id: string; code: string; name: string; unit: string
  inventory_account_id: string; cogs_account_id: string; is_active: number
}

const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000 + 0
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 + 0

// An account the module may post to: in this company, active, not a header, optionally of one of `types`.
export function accountUsable(db: Db, companyId: string, accountId: string | null | undefined, types?: string[]): boolean {
  if (!accountId) return false
  const a = db.prepare('SELECT type, is_header, is_active FROM accounts WHERE id = ? AND company_id = ?')
    .get(accountId, companyId) as { type: string; is_header: number; is_active: number } | undefined
  return !!a && a.is_header === 0 && a.is_active === 1 && (!types || types.includes(a.type))
}

// Stock after an item's latest movement (by date, then by the order the movements were saved).
export function latestMovement(db: Db, itemId: string) {
  return db.prepare('SELECT id, date, qty_after, value_after FROM inventory_movements WHERE item_id = ? ORDER BY date DESC, rowid DESC LIMIT 1')
    .get(itemId) as { id: string; date: string; qty_after: number; value_after: number } | undefined
}

// One stock movement = one posted journal entry + one movement row, in one transaction.
// Nothing is written unless every check passes. Exported so the sales module can book stock inside its own transaction
// (the inner transaction nests as a savepoint).
export function postInventoryMovement(db: Db, input: MoveInput) {
    const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(input?.item_id) as ItemRecord | undefined
    if (!item) throw new Error('Barang tidak ditemukan.')
    if (!item.is_active) throw new Error('Barang ini nonaktif.')
    const companyId = item.company_id

    const kind = input.kind
    if (!['IN', 'OUT', 'ADJUST_IN', 'ADJUST_OUT'].includes(kind)) throw new Error('Jenis mutasi tidak valid.')
    const date = input.date
    if (!isIsoDate(date)) throw new Error('Tanggal mutasi tidak valid.')
    const last = latestMovement(db, item.id)
    if (last && date < last.date) throw new Error(`Tanggal tidak boleh sebelum mutasi terakhir barang ini (${last.date}).`)
    assertNotLocked(db, companyId, date, 'Mutasi persediaan')

    // The sale of goods needs no counter account (its HPP account is the item's own); the others do.
    const needsCounter = kind !== 'OUT'
    const counterId = needsCounter ? (input.counter_account_id ?? null) : null
    if (needsCounter && (counterId === item.inventory_account_id || !accountUsable(db, companyId, counterId))) {
      throw new Error('Pilih akun lawan yang aktif, bukan header, dan bukan akun persediaan barang ini.')
    }

    const state = { quantity: last?.qty_after ?? 0, value: last?.value_after ?? 0 }
    const quantity = round4(Number(input.quantity)) // the quantity the cost is worked out on is the one stored
    const r = applyMovement(state, { kind, quantity, unitCost: input.unit_cost === undefined || input.unit_cost === null ? undefined : Number(input.unit_cost) })

    const movementId = randomUUID()
    const entryId = randomUUID()
    const entryNumber = `PERS-${date.replace(/-/g, '')}-${movementId.slice(0, 6)}`
    const label = kind === 'IN' ? 'Pembelian' : kind === 'OUT' ? 'Penjualan (HPP)' : 'Penyesuaian stok'
    const description = `${label} ${item.name}`
    type L = { account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number; description: string; party_id?: string | null }
    const inv: L = { account_id: item.inventory_account_id, type: kind === 'IN' || kind === 'ADJUST_IN' ? 'DEBIT' : 'CREDIT', amount: r.totalCost, description }
    const other: L = kind === 'OUT'
      ? { account_id: item.cogs_account_id, type: 'DEBIT', amount: r.totalCost, description }
      : { account_id: counterId as string, type: inv.type === 'DEBIT' ? 'CREDIT' : 'DEBIT', amount: r.totalCost, description, party_id: input.party_id ?? null }
    const lines = resolveLineParties(db, companyId, kind === 'IN' || kind === 'ADJUST_IN' ? [inv, other] : [other, inv])
    const counterLine = lines.find(l => l.account_id === counterId)
    const partyId = needsCounter ? (counterLine?.party_id ?? null) : null

    const now = new Date().toISOString()
    const reference = input.reference ? String(input.reference).trim() || null : null
    const note = input.description ? String(input.description).trim() || null : null
    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO journal_entries
          (id, company_id, period_id, entry_number, date, description, reference,
           entry_type, is_posted, posted_at, created_by, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, 'ADJUSTMENT', 1, ?, NULL, ?, ?)
      `).run(entryId, companyId, entryNumber, date, note ? `${description} — ${note}` : description, reference, now, now, now)
      const ins = db.prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      lines.forEach((l, i) => ins.run(randomUUID(), entryId, l.account_id, l.type, l.amount, l.description, i, l.party_id, l.due_date))
      db.prepare(`
        INSERT INTO inventory_movements
          (id, company_id, item_id, date, kind, quantity, unit_cost, total_cost, qty_after, value_after,
           counter_account_id, party_id, reference, description, journal_entry_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(movementId, companyId, item.id, date, kind, quantity, r.unitCost, r.totalCost, r.after.quantity, r.after.value,
        counterId, partyId, reference, note, entryId)
      db.prepare(`
        INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
        VALUES (?, ?, 'journal_entry', ?, ?, 'CREATE', NULL, ?)
      `).run(randomUUID(), companyId, entryId, entryNumber, JSON.stringify({ source: 'inventory_movement', item: item.name, kind, quantity, totalCost: r.totalCost }))
    })
    tx()
    return { ok: true as const, id: movementId, entry_id: entryId, entry_number: entryNumber, totalCost: r.totalCost, unitCost: r.unitCost, quantity_after: r.after.quantity, value_after: r.after.value }
}

// Takes back an item's latest movement: its journal entry goes too. Older ones stay, so costs already booked never change.
export function cancelInventoryMovement(db: Db, movementId: string): void {
    const mv = db.prepare('SELECT * FROM inventory_movements WHERE id = ?').get(movementId) as
      { id: string; company_id: string; item_id: string; date: string; kind: string; quantity: number; total_cost: number; journal_entry_id: string | null } | undefined
    if (!mv) throw new Error('Mutasi tidak ditemukan.')
    const owner = db.prepare('SELECT i.number FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id WHERE l.movement_id = ?').get(mv.id) as { number: string | null } | undefined
    if (owner) throw new Error(`Mutasi ini dibuat oleh faktur ${owner.number ?? ''}. Batalkan penerbitan fakturnya di menu Penjualan.`)
    const last = latestMovement(db, mv.item_id)
    if (!last || last.id !== mv.id) throw new Error('Hanya mutasi terakhir barang ini yang bisa dibatalkan. Batalkan yang lebih baru dulu.')
    assertNotLocked(db, mv.company_id, mv.date, 'Pembatalan mutasi persediaan')
    const entry = mv.journal_entry_id
      ? db.prepare('SELECT entry_number FROM journal_entries WHERE id = ?').get(mv.journal_entry_id) as { entry_number: string } | undefined
      : undefined
    const itemName = (db.prepare('SELECT name FROM inventory_items WHERE id = ?').get(mv.item_id) as { name: string } | undefined)?.name ?? ''
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM inventory_movements WHERE id = ?').run(mv.id)
      if (mv.journal_entry_id) {
        db.prepare('DELETE FROM journal_lines WHERE entry_id = ?').run(mv.journal_entry_id)
        db.prepare('DELETE FROM journal_entries WHERE id = ?').run(mv.journal_entry_id)
        db.prepare(`
          INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
          VALUES (?, ?, 'journal_entry', ?, ?, 'DELETE', ?, NULL)
        `).run(randomUUID(), mv.company_id, mv.journal_entry_id, entry?.entry_number ?? '', JSON.stringify({ source: 'inventory_movement_cancelled', item: itemName, kind: mv.kind, quantity: mv.quantity, totalCost: mv.total_cost, date: mv.date }))
      }
    })
    tx()
}

export function registerInventoryHandlers() {
  const db = () => getDb()

  ipcMain.handle('inventory:items', (_e, companyId: string): ItemRow[] => {
    const items = db().prepare('SELECT * FROM inventory_items WHERE company_id = ? ORDER BY code').all(companyId) as ItemRecord[]
    return items.map(it => {
      const last = latestMovement(db(), it.id)
      const quantity = last?.qty_after ?? 0
      const value = last?.value_after ?? 0
      return {
        ...it,
        quantity,
        value,
        avgCost: quantity > 0 ? round4(value / quantity) : 0,
        lastMovementDate: last?.date ?? null,
        hasMovements: !!last,
      }
    })
  })

  ipcMain.handle('inventory:item-save', (_e, input: ItemInput) => {
    const existing = input.id
      ? db().prepare('SELECT * FROM inventory_items WHERE id = ?').get(input.id) as ItemRecord | undefined
      : undefined
    if (input.id && !existing) throw new Error('Barang tidak ditemukan.')
    const companyId = existing?.company_id ?? String(input.company_id ?? '')
    const company = db().prepare('SELECT id FROM companies WHERE id = ?').get(companyId)
    if (!company) throw new Error('Perusahaan tidak ditemukan.')

    const code = String(input.code ?? '').trim()
    const name = String(input.name ?? '').trim()
    const unit = String(input.unit ?? '').trim()
    if (!code || !name || !unit) throw new Error('Kode, nama, dan satuan barang wajib diisi.')
    if (!accountUsable(db(), companyId, input.inventory_account_id, ['ASSET'])) {
      throw new Error('Akun persediaan harus akun aset yang aktif dan bukan akun header di perusahaan ini.')
    }
    if (!accountUsable(db(), companyId, input.cogs_account_id, ['EXPENSE'])) {
      throw new Error('Akun HPP harus akun beban yang aktif dan bukan akun header di perusahaan ini.')
    }
    const dup = db().prepare('SELECT id FROM inventory_items WHERE company_id = ? AND code = ? AND id != ?')
      .get(companyId, code, existing?.id ?? '')
    if (dup) throw new Error('Kode barang sudah dipakai.')

    const active = input.is_active === undefined ? (existing?.is_active ?? 1) : (input.is_active ? 1 : 0)
    if (existing) {
      const hasMovements = !!db().prepare('SELECT 1 FROM inventory_movements WHERE item_id = ? LIMIT 1').get(existing.id)
      if (hasMovements && (existing.inventory_account_id !== input.inventory_account_id || existing.cogs_account_id !== input.cogs_account_id)) {
        throw new Error('Akun barang yang sudah punya mutasi tidak bisa diubah.')
      }
      db().prepare('UPDATE inventory_items SET code = ?, name = ?, unit = ?, inventory_account_id = ?, cogs_account_id = ?, is_active = ? WHERE id = ?')
        .run(code, name, unit, input.inventory_account_id, input.cogs_account_id, active, existing.id)
      return { ok: true as const, id: existing.id }
    }
    const id = randomUUID()
    db().prepare('INSERT INTO inventory_items (id, company_id, code, name, unit, inventory_account_id, cogs_account_id, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, companyId, code, name, unit, input.inventory_account_id, input.cogs_account_id, active)
    return { ok: true as const, id }
  })

  ipcMain.handle('inventory:item-delete', (_e, id: string) => {
    const item = db().prepare('SELECT id FROM inventory_items WHERE id = ?').get(id)
    if (!item) throw new Error('Barang tidak ditemukan.')
    if (db().prepare('SELECT 1 FROM inventory_movements WHERE item_id = ? LIMIT 1').get(id)) {
      throw new Error('Barang ini sudah punya mutasi dan tidak bisa dihapus. Nonaktifkan saja.')
    }
    if (db().prepare('SELECT 1 FROM sales_invoice_lines WHERE item_id = ? LIMIT 1').get(id)) {
      throw new Error('Barang ini dipakai di faktur penjualan dan tidak bisa dihapus. Nonaktifkan saja.')
    }
    db().prepare('DELETE FROM inventory_items WHERE id = ?').run(id)
    return { ok: true as const }
  })

  ipcMain.handle('inventory:move', (_e, input: MoveInput) => postInventoryMovement(getDb(), input))

  ipcMain.handle('inventory:history', (_e, itemId: string) => {
    const rows = db().prepare(`
      SELECT m.id, m.date, m.kind, m.quantity, m.unit_cost, m.total_cost, m.qty_after, m.value_after,
             m.counter_account_id, m.party_id, m.reference, m.description, m.journal_entry_id,
             je.entry_number AS entry_number
      FROM inventory_movements m
      LEFT JOIN journal_entries je ON je.id = m.journal_entry_id
      WHERE m.item_id = ? ORDER BY m.date, m.rowid
    `).all(itemId) as Record<string, unknown>[]
    return rows.map((r, i) => ({ ...r, isLatest: i === rows.length - 1 }))
  })

  ipcMain.handle('inventory:cancel-last', (_e, movementId: string) => {
    cancelInventoryMovement(getDb(), movementId)
    return { ok: true as const }
  })

  // Stock per item at a date, with its value set against what the ledger says is on the inventory accounts.
  // The ledger side counts every entry dated up to the report date (drafts included), as the balance sheet does,
  // so a manual journal on an inventory account shows up as a difference instead of being hidden.
  ipcMain.handle('inventory:report', (_e, companyId: string, asOf: string) => {
    if (!isIsoDate(asOf)) throw new Error('Tanggal laporan tidak valid.')
    const items = db().prepare('SELECT * FROM inventory_items WHERE company_id = ? ORDER BY code').all(companyId) as ItemRecord[]
    const asOfMovement = db().prepare('SELECT qty_after, value_after FROM inventory_movements WHERE item_id = ? AND date <= ? ORDER BY date DESC, rowid DESC LIMIT 1')
    const rows = items.flatMap(it => {
      const m = asOfMovement.get(it.id, asOf) as { qty_after: number; value_after: number } | undefined
      const quantity = m?.qty_after ?? 0
      const value = m?.value_after ?? 0
      if (!it.is_active && quantity <= 0) return []
      return [{
        item_id: it.id, code: it.code, name: it.name, unit: it.unit,
        quantity, avgCost: quantity > 0 ? round4(value / quantity) : 0, value,
        inventory_account_id: it.inventory_account_id,
      }]
    })

    const ledger = db().prepare(`
      SELECT COALESCE(SUM(CASE WHEN jl.type = 'DEBIT' THEN jl.amount ELSE -jl.amount END), 0) AS balance
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.company_id = ? AND jl.account_id = ? AND je.date <= ?
    `)
    const accountIds = [...new Set(items.map(i => i.inventory_account_id))]
    const accounts = accountIds.flatMap(accountId => {
      const a = db().prepare('SELECT id, code, name FROM accounts WHERE id = ?').get(accountId) as { id: string; code: string; name: string } | undefined
      if (!a) return []
      const itemsValue = round2(rows.filter(r => r.inventory_account_id === accountId).reduce((x, r) => x + r.value, 0))
      const ledgerBalance = round2((ledger.get(companyId, accountId, asOf) as { balance: number }).balance)
      return [{ account_id: a.id, code: a.code, name: a.name, itemsValue, ledgerBalance, difference: round2(ledgerBalance - itemsValue) }]
    }).sort((x, y) => x.code.localeCompare(y.code))

    const totalValue = round2(rows.reduce((x, r) => x + r.value, 0))
    const ledgerTotal = round2(accounts.reduce((x, a) => x + a.ledgerBalance, 0))
    return { asOf, rows, totalValue, accounts, ledgerTotal, difference: round2(ledgerTotal - totalValue) }
  })
}
