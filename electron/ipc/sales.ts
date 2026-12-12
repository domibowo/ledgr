import { ipcMain, dialog } from 'electron'
import fs from 'node:fs'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'
import { isIsoDate, addDays } from '../subledger'
import { computeInvoice, invoiceStatus, isOverdue, nextInvoiceNumber, outstanding, type InvoiceStatus } from '../salesCalc'
import { round2, round4 } from '../inventoryCosting'
import { accountUsable, postInventoryMovement, cancelInventoryMovement } from './inventory'
import { assertNotLocked } from './periods'
import { resolveLineParties } from './journal'
import { htmlToPdf } from '../pdf'
import { invoiceHtml } from '../invoiceHtml'

type Db = ReturnType<typeof getDb>

type InvoiceRecord = {
  id: string; company_id: string; number: string | null; customer_id: string; date: string; due_date: string
  tax_rate: number; status: 'DRAFT' | 'ISSUED'; subtotal: number; tax_amount: number; total: number
  journal_entry_id: string | null; ar_line_id: string | null; notes: string | null
}

type LineRecord = {
  id: string; invoice_id: string; sort_order: number; description: string; item_id: string | null
  quantity: number; unit_price: number; revenue_account_id: string; taxable: number; movement_id: string | null
}

export type SaveInput = {
  id?: string; company_id: string; customer_id: string; date: string; due_date?: string; tax_rate?: number; notes?: string | null
  lines: { description: string; item_id?: string | null; quantity: number; unit_price: number; revenue_account_id: string; taxable?: boolean }[]
}

export type InvoiceRow = {
  id: string; company_id: string; number: string | null; customer_id: string; customer_name: string
  date: string; due_date: string; tax_rate: number; status: 'DRAFT' | 'ISSUED'; displayStatus: InvoiceStatus; overdue: boolean
  subtotal: number; tax_amount: number; total: number; settled: number; outstanding: number; notes: string | null
}

const localToday = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function invoiceLines(db: Db, invoiceId: string) {
  return db.prepare('SELECT * FROM sales_invoice_lines WHERE invoice_id = ? ORDER BY sort_order').all(invoiceId) as LineRecord[]
}

// What payments (and allocations made by hand) have settled against the invoice's receivable line.
export function settledAmount(db: Db, inv: Pick<InvoiceRecord, 'ar_line_id'>): number {
  if (!inv.ar_line_id) return 0
  const r = db.prepare('SELECT COALESCE(SUM(amount), 0) AS v FROM settlements WHERE origin_line_id = ?').get(inv.ar_line_id) as { v: number }
  return Math.round((r.v + Number.EPSILON) * 100) / 100
}

function present(db: Db, inv: InvoiceRecord, today: string): InvoiceRow {
  const customer = db.prepare('SELECT name FROM parties WHERE id = ?').get(inv.customer_id) as { name: string } | undefined
  let { subtotal, tax_amount, total } = inv
  if (inv.status === 'DRAFT') {
    const c = computeInvoice(invoiceLines(db, inv.id).map(l => ({ quantity: l.quantity, unit_price: l.unit_price, taxable: !!l.taxable })), inv.tax_rate)
    subtotal = c.subtotal; tax_amount = c.tax; total = c.total
  }
  const settled = inv.status === 'ISSUED' ? settledAmount(db, inv) : 0
  return {
    id: inv.id, company_id: inv.company_id, number: inv.number, customer_id: inv.customer_id, customer_name: customer?.name ?? '',
    date: inv.date, due_date: inv.due_date, tax_rate: inv.tax_rate, status: inv.status,
    displayStatus: invoiceStatus({ status: inv.status, total, settled }),
    overdue: isOverdue({ status: inv.status, total, settled, due_date: inv.due_date }, today),
    subtotal, tax_amount, total, settled, outstanding: inv.status === 'ISSUED' ? outstanding(total, settled) : total, notes: inv.notes,
  }
}

export function registerSalesHandlers() {
  const db = () => getDb()

  ipcMain.handle('sales:list', (_e, companyId: string): InvoiceRow[] => {
    const today = localToday()
    const rows = db().prepare('SELECT * FROM sales_invoices WHERE company_id = ? ORDER BY date DESC, COALESCE(number, \'\') DESC, rowid DESC').all(companyId) as InvoiceRecord[]
    return rows.map(r => present(db(), r, today))
  })

  ipcMain.handle('sales:get', (_e, id: string) => {
    const inv = db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(id) as InvoiceRecord | undefined
    if (!inv) return null
    const lines = invoiceLines(db(), id).map(l => {
      const item = l.item_id ? db().prepare('SELECT code FROM inventory_items WHERE id = ?').get(l.item_id) as { code: string } | undefined : undefined
      return {
        id: l.id, sort_order: l.sort_order, description: l.description, item_id: l.item_id, item_code: item?.code ?? null,
        quantity: l.quantity, unit_price: l.unit_price, revenue_account_id: l.revenue_account_id, taxable: !!l.taxable,
        subtotal: computeInvoice([{ quantity: l.quantity, unit_price: l.unit_price, taxable: !!l.taxable }], 0).lines[0].subtotal,
      }
    })
    const payments = db().prepare('SELECT id, date, amount, account_id, deduction_amount, deduction_account_id, reference, journal_entry_id FROM sales_payments WHERE invoice_id = ? ORDER BY date, rowid').all(id)
    return { ...present(db(), inv, localToday()), lines, payments }
  })

  ipcMain.handle('sales:save', (_e, input: SaveInput) => {
    const existing = input?.id ? db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(input.id) as InvoiceRecord | undefined : undefined
    if (input?.id && !existing) throw new Error('Faktur tidak ditemukan.')
    if (existing && existing.status !== 'DRAFT') throw new Error('Faktur yang sudah terbit tidak bisa diubah. Batalkan penerbitannya dulu.')
    const companyId = existing?.company_id ?? String(input?.company_id ?? '')
    const company = db().prepare('SELECT id, tax_rate FROM companies WHERE id = ?').get(companyId) as { id: string; tax_rate: number } | undefined
    if (!company) throw new Error('Perusahaan tidak ditemukan.')

    const customer = db().prepare('SELECT id, type, is_active, payment_terms_days FROM parties WHERE id = ? AND company_id = ?')
      .get(input.customer_id, companyId) as { id: string; type: string; is_active: number; payment_terms_days: number } | undefined
    if (!customer || customer.is_active !== 1 || !['CUSTOMER', 'BOTH'].includes(customer.type)) throw new Error('Pilih pelanggan yang aktif di perusahaan ini.')

    if (!isIsoDate(input.date)) throw new Error('Tanggal faktur tidak valid.')
    if (existing?.number && input.date.slice(0, 4) !== existing.number.split('-')[1]) {
      throw new Error(`Faktur ini sudah bernomor ${existing.number}, jadi tanggalnya harus tetap di tahun ${existing.number.split('-')[1]}.`)
    }
    const dueDate = input.due_date ?? addDays(input.date, customer.payment_terms_days ?? 0)
    if (!isIsoDate(dueDate)) throw new Error('Tanggal jatuh tempo tidak valid.')
    if (dueDate < input.date) throw new Error('Tanggal jatuh tempo tidak boleh sebelum tanggal faktur.')
    // The company form stores its PPN rate as a percentage (11); an invoice keeps a fraction (0.11).
    const taxRate = input.tax_rate === undefined || input.tax_rate === null ? company.tax_rate / 100 : Number(input.tax_rate)

    const lines = Array.isArray(input.lines) ? input.lines : []
    if (lines.length === 0) throw new Error('Faktur harus punya minimal satu baris.')
    for (const l of lines) {
      if (!String(l.description ?? '').trim()) throw new Error('Uraian setiap baris wajib diisi.')
      if (!accountUsable(db(), companyId, l.revenue_account_id, ['INCOME'])) throw new Error('Akun pendapatan harus akun pendapatan yang aktif dan bukan akun header.')
      if (l.item_id && !db().prepare('SELECT id FROM inventory_items WHERE id = ? AND company_id = ?').get(l.item_id, companyId)) {
        throw new Error('Barang tidak ditemukan di perusahaan ini.')
      }
    }
    computeInvoice(lines.map(l => ({ quantity: Number(l.quantity), unit_price: round2(Number(l.unit_price)), taxable: l.taxable !== false })), taxRate) // validates amounts and the rate

    const id = existing?.id ?? randomUUID()
    const notes = input.notes ? String(input.notes).trim() || null : null
    const tx = db().transaction(() => {
      if (existing) {
        db().prepare('UPDATE sales_invoices SET customer_id = ?, date = ?, due_date = ?, tax_rate = ?, notes = ? WHERE id = ?')
          .run(customer.id, input.date, dueDate, taxRate, notes, id)
        db().prepare('DELETE FROM sales_invoice_lines WHERE invoice_id = ?').run(id)
      } else {
        db().prepare('INSERT INTO sales_invoices (id, company_id, customer_id, date, due_date, tax_rate, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(id, companyId, customer.id, input.date, dueDate, taxRate, notes)
      }
      const ins = db().prepare('INSERT INTO sales_invoice_lines (id, invoice_id, sort_order, description, item_id, quantity, unit_price, revenue_account_id, taxable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      lines.forEach((l, i) => ins.run(randomUUID(), id, i, String(l.description).trim(), l.item_id ?? null, round4(Number(l.quantity)), round2(Number(l.unit_price)), l.revenue_account_id, l.taxable === false ? 0 : 1))
    })
    tx()
    return { ok: true as const, id }
  })

  ipcMain.handle('sales:delete', (_e, id: string) => {
    const inv = db().prepare('SELECT id, status, number FROM sales_invoices WHERE id = ?').get(id) as { id: string; status: string; number: string | null } | undefined
    if (!inv) throw new Error('Faktur tidak ditemukan.')
    if (inv.status !== 'DRAFT') throw new Error('Faktur yang sudah terbit tidak bisa dihapus. Batalkan penerbitannya dulu.')
    if (inv.number) throw new Error(`Faktur ini pernah terbit sebagai ${inv.number}, jadi tidak bisa dihapus: nomor faktur tidak boleh dipakai ulang untuk faktur lain.`)
    db().prepare('DELETE FROM sales_invoices WHERE id = ?').run(id)
    return { ok: true as const }
  })

  // Issuing = number + one posted journal (receivable, revenue per line, PPN) + stock and HPP for lines that name an
  // item, all in one transaction: either everything is booked or nothing is.
  ipcMain.handle('sales:issue', (_e, id: string) => {
    const inv = db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(id) as InvoiceRecord | undefined
    if (!inv) throw new Error('Faktur tidak ditemukan.')
    if (inv.status !== 'DRAFT') throw new Error('Faktur ini sudah terbit.')
    const companyId = inv.company_id
    assertNotLocked(db(), companyId, inv.date, 'Penerbitan faktur')

    const customer = db().prepare('SELECT type, is_active FROM parties WHERE id = ? AND company_id = ?').get(inv.customer_id, companyId) as { type: string; is_active: number } | undefined
    if (!customer || customer.is_active !== 1 || !['CUSTOMER', 'BOTH'].includes(customer.type)) throw new Error('Pilih pelanggan yang aktif di perusahaan ini.')
    const lines = invoiceLines(db(), id)
    if (lines.length === 0) throw new Error('Faktur harus punya minimal satu baris.')
    for (const l of lines) {
      if (!accountUsable(db(), companyId, l.revenue_account_id, ['INCOME'])) throw new Error('Akun pendapatan harus akun pendapatan yang aktif dan bukan akun header.')
    }
    const calc = computeInvoice(lines.map(l => ({ quantity: l.quantity, unit_price: l.unit_price, taxable: !!l.taxable })), inv.tax_rate)
    if (calc.total <= 0) throw new Error('Total faktur harus lebih dari nol.')

    const arAccount = db().prepare(`SELECT id FROM accounts WHERE company_id = ? AND sub_type = 'AR_CONTROL' AND is_header = 0 AND is_active = 1 ORDER BY code LIMIT 1`).get(companyId) as { id: string } | undefined
    if (!arAccount) throw new Error('Tandai satu akun sebagai Piutang Usaha di Pelanggan & Pemasok sebelum menerbitkan faktur.')
    const ppnAccount = db().prepare(`SELECT id FROM accounts WHERE company_id = ? AND sub_type = 'PPN_KELUARAN' AND is_header = 0 AND is_active = 1 ORDER BY code LIMIT 1`).get(companyId) as { id: string } | undefined
    if (calc.tax > 0 && !ppnAccount) throw new Error('Tandai satu akun sebagai PPN Keluaran di Buku Besar (Klasifikasi Khusus) sebelum menerbitkan faktur ber-PPN.')

    const entryId = randomUUID()
    const arLineId = randomUUID()
    const now = new Date().toISOString()
    let number = inv.number ?? ''

    const tx = db().transaction(() => {
      if (!number) {
        const year = Number(inv.date.slice(0, 4))
        // numbers already used by an invoice, and by any journal (a manual or imported entry may carry one too)
        const used = db().prepare(`
          SELECT number AS n FROM sales_invoices WHERE company_id = ? AND number LIKE ?
          UNION SELECT entry_number AS n FROM journal_entries WHERE company_id = ? AND entry_number LIKE ?
        `).all(companyId, `FP-${year}-%`, companyId, `FP-${year}-%`) as { n: string }[]
        number = nextInvoiceNumber(used.map(r => r.n), year)
      } else if (db().prepare('SELECT 1 FROM journal_entries WHERE company_id = ? AND entry_number = ?').get(companyId, number)) {
        throw new Error(`Nomor ${number} sudah dipakai oleh jurnal lain. Ganti nomor jurnal itu dulu.`)
      }

      const setMovement = db().prepare('UPDATE sales_invoice_lines SET movement_id = ? WHERE id = ?')
      for (const l of lines) {
        if (!l.item_id) continue
        const mv = postInventoryMovement(db(), { item_id: l.item_id, kind: 'OUT', date: inv.date, quantity: l.quantity, reference: number, description: `Faktur ${number}` })
        setMovement.run(mv.id, l.id)
      }

      type L = { id: string; account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number; description: string; party_id?: string | null; due_date?: string | null }
      const journalLines: L[] = [{ id: arLineId, account_id: arAccount.id, type: 'DEBIT', amount: calc.total, description: `Piutang ${number}`, party_id: inv.customer_id, due_date: inv.due_date }]
      lines.forEach((l, i) => journalLines.push({ id: randomUUID(), account_id: l.revenue_account_id, type: 'CREDIT', amount: calc.lines[i].subtotal, description: l.description }))
      if (calc.tax > 0) journalLines.push({ id: randomUUID(), account_id: (ppnAccount as { id: string }).id, type: 'CREDIT', amount: calc.tax, description: `PPN Keluaran ${number}` })
      const resolved = resolveLineParties(db(), companyId, journalLines)

      db().prepare(`
        INSERT INTO journal_entries
          (id, company_id, period_id, entry_number, date, description, reference,
           entry_type, is_posted, posted_at, created_by, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, 'ADJUSTMENT', 1, ?, NULL, ?, ?)
      `).run(entryId, companyId, number, inv.date, `Faktur penjualan ${number}`, number, now, now, now)
      const ins = db().prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      resolved.forEach((l, i) => ins.run(l.id, entryId, l.account_id, l.type, l.amount, l.description, i, l.party_id, l.due_date))

      db().prepare("UPDATE sales_invoices SET status = 'ISSUED', number = ?, subtotal = ?, tax_amount = ?, total = ?, journal_entry_id = ?, ar_line_id = ? WHERE id = ?")
        .run(number, calc.subtotal, calc.tax, calc.total, entryId, arLineId, id)
      db().prepare(`
        INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
        VALUES (?, ?, 'journal_entry', ?, ?, 'CREATE', NULL, ?)
      `).run(randomUUID(), companyId, entryId, number, JSON.stringify({ source: 'sales_invoice', number, customer_id: inv.customer_id, total: calc.total }))
    })
    tx()
    return { ok: true as const, number, entry_id: entryId, total: calc.total }
  })

  // Takes an issued invoice back to a draft (it keeps its number). Refused when something was built on it.
  ipcMain.handle('sales:cancel-issue', (_e, id: string) => {
    const inv = db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(id) as InvoiceRecord | undefined
    if (!inv) throw new Error('Faktur tidak ditemukan.')
    if (inv.status !== 'ISSUED') throw new Error('Faktur ini belum terbit.')
    assertNotLocked(db(), inv.company_id, inv.date, 'Pembatalan penerbitan faktur')
    if (inv.ar_line_id && db().prepare('SELECT 1 FROM settlements WHERE origin_line_id = ? OR settling_line_id = ? LIMIT 1').get(inv.ar_line_id, inv.ar_line_id)) {
      throw new Error('Faktur ini sudah dibayar atau dialokasikan. Batalkan pembayaran atau alokasinya dulu.')
    }
    const lines = invoiceLines(db(), id)
    const tx = db().transaction(() => {
      // release the movements from the invoice first: Persediaan refuses to cancel a movement an invoice still owns.
      // Newest first, because only an item's latest movement can be cancelled and two lines may share an item.
      db().prepare('UPDATE sales_invoice_lines SET movement_id = NULL WHERE invoice_id = ?').run(id)
      for (const l of [...lines].reverse()) {
        if (l.movement_id) cancelInventoryMovement(db(), l.movement_id)
      }
      if (inv.journal_entry_id) {
        db().prepare('DELETE FROM journal_lines WHERE entry_id = ?').run(inv.journal_entry_id)
        db().prepare('DELETE FROM journal_entries WHERE id = ?').run(inv.journal_entry_id)
        db().prepare(`
          INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
          VALUES (?, ?, 'journal_entry', ?, ?, 'DELETE', ?, NULL)
        `).run(randomUUID(), inv.company_id, inv.journal_entry_id, inv.number ?? '', JSON.stringify({ source: 'sales_invoice_cancelled', number: inv.number, total: inv.total }))
      }
      db().prepare('UPDATE sales_invoice_lines SET movement_id = NULL WHERE invoice_id = ?').run(id)
      db().prepare("UPDATE sales_invoices SET status = 'DRAFT', subtotal = 0, tax_amount = 0, total = 0, journal_entry_id = NULL, ar_line_id = NULL WHERE id = ?").run(id)
    })
    tx()
    return { ok: true as const }
  })

  // Receiving money = one posted journal (Dr cash, optionally Dr a deduction account, Cr receivable with the customer)
  // plus one settlement of amount + deduction against the invoice's receivable line.
  ipcMain.handle('sales:pay', (_e, id: string, input: { date: string; amount: number; account_id: string; deduction_amount?: number; deduction_account_id?: string | null; reference?: string | null }) => {
    const inv = db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(id) as InvoiceRecord | undefined
    if (!inv) throw new Error('Faktur tidak ditemukan.')
    if (inv.status !== 'ISSUED' || !inv.ar_line_id) throw new Error('Faktur belum terbit, jadi belum bisa menerima pembayaran.')
    const companyId = inv.company_id

    if (!isIsoDate(input?.date)) throw new Error('Tanggal pembayaran tidak valid.')
    if (input.date < inv.date) throw new Error('Tanggal pembayaran tidak boleh sebelum tanggal faktur.')
    assertNotLocked(db(), companyId, input.date, 'Penerimaan pembayaran')

    const amount = round2(Number(input.amount ?? 0))
    const deduction = round2(Number(input.deduction_amount ?? 0))
    if (!Number.isFinite(amount) || !Number.isFinite(deduction) || amount < 0 || deduction < 0 || amount + deduction <= 0) {
      throw new Error('Jumlah pembayaran harus lebih dari nol.')
    }
    const remaining = outstanding(inv.total, settledAmount(db(), inv))
    if (round2(amount + deduction) > remaining + 0.005) {
      throw new Error(`Pembayaran melebihi sisa tagihan (Rp ${remaining.toLocaleString('id-ID')}).`)
    }

    const arLine = db().prepare('SELECT account_id FROM journal_lines WHERE id = ?').get(inv.ar_line_id) as { account_id: string } | undefined
    if (!arLine) throw new Error('Jurnal faktur ini sudah tidak ada. Batalkan penerbitan faktur, lalu terbitkan lagi.')
    const arAccountId = arLine.account_id
    const arAccount = db().prepare('SELECT sub_type FROM accounts WHERE id = ?').get(arAccountId) as { sub_type: string | null } | undefined
    if (arAccount?.sub_type !== 'AR_CONTROL') throw new Error('Akun piutang faktur ini sudah tidak ditandai sebagai Piutang Usaha. Tandai lagi di Pelanggan & Pemasok sebelum menerima pembayaran.')
    const ppnIds = (db().prepare("SELECT id FROM accounts WHERE company_id = ? AND sub_type = 'PPN_KELUARAN'").all(companyId) as { id: string }[]).map(r => r.id)
    if (amount > 0 && (input.account_id === arAccountId || ppnIds.includes(input.account_id) || !accountUsable(db(), companyId, input.account_id, ['ASSET']))) {
      throw new Error('Pilih akun kas/bank penerima yang aktif (bukan akun header, piutang, atau PPN).')
    }
    if (deduction > 0 && (!input.deduction_account_id || input.deduction_account_id === arAccountId || ppnIds.includes(input.deduction_account_id) || !accountUsable(db(), companyId, input.deduction_account_id))) {
      throw new Error('Pilih akun potongan yang aktif (bukan akun header, piutang, atau PPN).')
    }

    const paymentId = randomUUID()
    const entryId = randomUUID()
    const arLineId = randomUUID()
    const number = `TRM-${input.date.replace(/-/g, '')}-${entryId.slice(0, 6)}`
    const now = new Date().toISOString()
    const reference = input.reference ? String(input.reference).trim() || null : null

    type L = { id: string; account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number; description: string; party_id?: string | null }
    const journalLines: L[] = []
    if (amount > 0) journalLines.push({ id: randomUUID(), account_id: input.account_id, type: 'DEBIT', amount, description: `Pembayaran ${inv.number}` })
    if (deduction > 0) journalLines.push({ id: randomUUID(), account_id: input.deduction_account_id as string, type: 'DEBIT', amount: deduction, description: `Potongan ${inv.number}` })
    journalLines.push({ id: arLineId, account_id: arAccountId, type: 'CREDIT', amount: round2(amount + deduction), description: `Pelunasan ${inv.number}`, party_id: inv.customer_id })

    const tx = db().transaction(() => {
      const resolved = resolveLineParties(db(), companyId, journalLines)
      db().prepare(`
        INSERT INTO journal_entries
          (id, company_id, period_id, entry_number, date, description, reference,
           entry_type, is_posted, posted_at, created_by, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, 'ADJUSTMENT', 1, ?, NULL, ?, ?)
      `).run(entryId, companyId, number, input.date, `Penerimaan pembayaran faktur ${inv.number}`, inv.number, now, now, now)
      const ins = db().prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      resolved.forEach((l, i) => ins.run(l.id, entryId, l.account_id, l.type, l.amount, l.description, i, l.party_id, l.due_date))
      db().prepare('INSERT INTO settlements (id, company_id, party_id, origin_line_id, settling_line_id, amount) VALUES (?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), companyId, inv.customer_id, inv.ar_line_id, arLineId, round2(amount + deduction))
      db().prepare('INSERT INTO sales_payments (id, invoice_id, date, amount, account_id, deduction_amount, deduction_account_id, reference, journal_entry_id, ar_line_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(paymentId, id, input.date, amount, amount > 0 ? input.account_id : input.deduction_account_id, deduction, deduction > 0 ? input.deduction_account_id : null, reference, entryId, arLineId)
      db().prepare(`
        INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
        VALUES (?, ?, 'journal_entry', ?, ?, 'CREATE', NULL, ?)
      `).run(randomUUID(), companyId, entryId, number, JSON.stringify({ source: 'sales_payment', invoice: inv.number, amount, deduction }))
    })
    tx()
    return { ok: true as const, payment_id: paymentId, entry_id: entryId, outstanding: outstanding(inv.total, settledAmount(db(), inv)) }
  })

  ipcMain.handle('sales:cancel-payment', (_e, paymentId: string) => {
    const pay = db().prepare('SELECT * FROM sales_payments WHERE id = ?').get(paymentId) as
      { id: string; invoice_id: string; date: string; amount: number; deduction_amount: number; journal_entry_id: string | null } | undefined
    if (!pay) throw new Error('Pembayaran tidak ditemukan.')
    const inv = db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(pay.invoice_id) as InvoiceRecord
    assertNotLocked(db(), inv.company_id, pay.date, 'Pembatalan pembayaran')
    const payLine = (db().prepare('SELECT ar_line_id FROM sales_payments WHERE id = ?').get(paymentId) as { ar_line_id: string | null }).ar_line_id
    if (payLine && db().prepare('SELECT 1 FROM settlements WHERE settling_line_id = ? AND origin_line_id != ? LIMIT 1').get(payLine, inv.ar_line_id)) {
      throw new Error('Pembayaran ini sudah dialokasikan ulang ke faktur lain di Pelanggan & Pemasok. Kembalikan alokasinya dulu sebelum membatalkan.')
    }
    const tx = db().transaction(() => {
      if (pay.journal_entry_id) {
        const entry = db().prepare('SELECT entry_number FROM journal_entries WHERE id = ?').get(pay.journal_entry_id) as { entry_number: string } | undefined
        db().prepare('DELETE FROM journal_lines WHERE entry_id = ?').run(pay.journal_entry_id) // its settlement goes with the line
        db().prepare('DELETE FROM journal_entries WHERE id = ?').run(pay.journal_entry_id)
        db().prepare(`
          INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
          VALUES (?, ?, 'journal_entry', ?, ?, 'DELETE', ?, NULL)
        `).run(randomUUID(), inv.company_id, pay.journal_entry_id, entry?.entry_number ?? '', JSON.stringify({ source: 'sales_payment_cancelled', invoice: inv.number, amount: pay.amount, deduction: pay.deduction_amount }))
      }
      db().prepare('DELETE FROM sales_payments WHERE id = ?').run(paymentId)
    })
    tx()
    return { ok: true as const }
  })

  // Saves an issued invoice as a PDF (on the web edition the shim turns this into the browser's print view).
  ipcMain.handle('sales:print', async (_e, id: string) => {
    const inv = db().prepare('SELECT * FROM sales_invoices WHERE id = ?').get(id) as InvoiceRecord | undefined
    if (!inv) throw new Error('Faktur tidak ditemukan.')
    if (inv.status !== 'ISSUED' || !inv.number) throw new Error('Faktur belum terbit, jadi belum bisa dicetak.')
    const company = db().prepare('SELECT name, legal_name, npwp, address, phone, email FROM companies WHERE id = ?').get(inv.company_id) as { name: string; legal_name: string | null; npwp: string | null; address: string | null; phone: string | null; email: string | null }
    const customer = db().prepare('SELECT name, npwp, address FROM parties WHERE id = ?').get(inv.customer_id) as { name: string; npwp: string | null; address: string | null }
    const row = present(db(), inv, localToday())
    const lines = invoiceLines(db(), id).map(l => ({
      description: l.description, quantity: l.quantity, unit_price: l.unit_price, taxable: !!l.taxable,
      subtotal: computeInvoice([{ quantity: l.quantity, unit_price: l.unit_price, taxable: !!l.taxable }], 0).lines[0].subtotal,
    }))
    const html = invoiceHtml({
      company, customer, number: inv.number, date: inv.date, due_date: inv.due_date, notes: inv.notes, lines,
      subtotal: inv.subtotal, tax_rate: inv.tax_rate, tax_amount: inv.tax_amount, total: inv.total, settled: row.settled, outstanding: row.outstanding,
    })
    const pdf = await htmlToPdf(html, { footerLeft: `${company.name} — Faktur ${inv.number} — dibuat dengan Ledgr` })
    const saved = await dialog.showSaveDialog({ title: 'Simpan Faktur (PDF)', defaultPath: `${inv.number}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (saved.canceled || !saved.filePath) return { ok: false as const, canceled: true }
    fs.writeFileSync(saved.filePath, pdf)
    return { ok: true as const, path: saved.filePath }
  })
}
