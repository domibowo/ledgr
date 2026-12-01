import { ipcMain, dialog } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { getDb } from '../db'
import { isIsoDate } from '../subledger'
import { buildBppuRows, fillBppuTemplate, readBppuRef, toTin16, type Issue, type WithholdingRecord } from '../coretax'
import { newSheet, addTitleBlock, addColumnHeaders, addGrandTotal, CURRENCY_FMT } from '../excel-style'
import {
  ARTICLES, PPH_PAYABLE, PPH_PREPAID, SEED_TYPES, directionOf, impliedRate, isValidMasa, masaOf, masaRange, sideOf,
  type Direction,
} from '../withholding'

type Db = ReturnType<typeof getDb>

type TypeRow = {
  id: string; company_id: string; article: string; name: string; rate: number | null
  non_npwp_multiplier: number; tax_object_code: string | null; note: string | null; is_active: number; sort_order: number
}

// The catalog is created the first time it is needed, with only confirmed rates (see SEED_TYPES).
export function ensureCatalog(db: Db, companyId: string): TypeRow[] {
  const have = (db.prepare('SELECT COUNT(*) AS c FROM withholding_types WHERE company_id = ?').get(companyId) as { c: number }).c
  if (have === 0) {
    const ins = db.prepare(`
      INSERT INTO withholding_types (id, company_id, article, name, rate, non_npwp_multiplier, tax_object_code, note, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `)
    db.transaction(() => SEED_TYPES.forEach((t, i) => ins.run(randomUUID(), companyId, t.article, t.name, t.rate, t.multiplier, t.code ?? null, t.note, i)))()
  } else {
    // Catalogs created before the DJP codes were confirmed: fill what is still empty on the seeded
    // types. Anything the user has already entered is left alone.
    const fillCode = db.prepare('UPDATE withholding_types SET tax_object_code = ? WHERE company_id = ? AND name = ? AND tax_object_code IS NULL')
    const fillRate = db.prepare('UPDATE withholding_types SET rate = ? WHERE company_id = ? AND name = ? AND rate IS NULL')
    db.transaction(() => {
      for (const t of SEED_TYPES) {
        if (t.code) fillCode.run(t.code, companyId, t.name)
        if (t.rate !== null) fillRate.run(t.rate, companyId, t.name)
      }
    })()
  }
  return db.prepare('SELECT * FROM withholding_types WHERE company_id = ? ORDER BY sort_order, name').all(companyId) as TypeRow[]
}

type LineIn = { id: string; account_id: string; type: string; amount: unknown; wh?: { type_id?: string; base?: unknown; party_id?: string | null } | null }

/**
 * Called by journal:upsert inside its transaction, after the lines are saved: replaces the
 * entry's withholding records with the ones described by the lines' `wh` details. A line on a
 * PPh account without details is allowed (e.g. paying the tax over) and simply has no record.
 * Proof numbers already entered survive an edit when the record itself is unchanged.
 */
export function syncWithholdings(db: Db, entry: { id: string; company_id: string; date: string }, lines: LineIn[]) {
  const old = db.prepare('SELECT * FROM withholdings WHERE entry_id = ?').all(entry.id) as { type_id: string; party_id: string | null; base: number; tax: number; proof_number: string | null; proof_date: string | null }[]
  db.prepare('DELETE FROM withholdings WHERE entry_id = ?').run(entry.id)

  const subTypeOf = db.prepare('SELECT sub_type FROM accounts WHERE id = ? AND company_id = ?')
  const typeOf = db.prepare('SELECT * FROM withholding_types WHERE id = ? AND company_id = ?')
  const partyOf = db.prepare('SELECT id, name, npwp, company_id FROM parties WHERE id = ?')
  const ins = db.prepare(`
    INSERT INTO withholdings (id, company_id, direction, entry_id, line_id, type_id, article, type_name, tax_object_code,
                              party_id, party_name, party_npwp, date, masa, base, rate, tax, proof_number, proof_date)
    VALUES (@id, @company_id, @direction, @entry_id, @line_id, @type_id, @article, @type_name, @tax_object_code,
            @party_id, @party_name, @party_npwp, @date, @masa, @base, @rate, @tax, @proof_number, @proof_date)
  `)

  for (const l of lines) {
    if (!l.wh) continue
    const direction = directionOf((subTypeOf.get(l.account_id, entry.company_id) as { sub_type: string | null } | undefined)?.sub_type)
    if (!direction) throw new Error('Rincian pemotongan PPh hanya bisa diisi pada akun bertanda "PPh dipotong (utang)" atau "PPh dibayar dimuka".')
    if (l.type !== sideOf(direction)) {
      throw new Error(direction === 'WITHHELD'
        ? 'PPh yang dipotong dicatat di sisi kredit (utang PPh).'
        : 'PPh yang dipotong pelanggan dicatat di sisi debit (PPh dibayar dimuka).')
    }
    const type = typeOf.get(String(l.wh.type_id), entry.company_id) as TypeRow | undefined
    if (!type) throw new Error('Jenis pemotongan PPh tidak ditemukan.')
    if (type.is_active === 0) throw new Error(`Jenis pemotongan "${type.name}" sudah dinonaktifkan.`)
    const base = Number(l.wh.base)
    const tax = Number(l.amount)
    if (!(base > 0)) throw new Error('Dasar pengenaan pajak (DPP) harus lebih dari nol.')
    if (!(tax > 0)) throw new Error('Jumlah PPh pada baris harus lebih dari nol.')

    let party: { id: string; name: string; npwp: string | null } | null = null
    if (l.wh.party_id) {
      const p = partyOf.get(String(l.wh.party_id)) as { id: string; name: string; npwp: string | null; company_id: string } | undefined
      if (!p || p.company_id !== entry.company_id) throw new Error('Pihak pada rincian PPh tidak ditemukan di perusahaan ini.')
      party = p
    }

    const kept = old.find(o => o.type_id === type.id && o.party_id === (party?.id ?? null) && o.base === base && o.tax === tax)
    ins.run({
      id: randomUUID(), company_id: entry.company_id, direction, entry_id: entry.id, line_id: l.id, type_id: type.id,
      article: type.article, type_name: type.name, tax_object_code: type.tax_object_code,
      party_id: party?.id ?? null, party_name: party?.name ?? null, party_npwp: party?.npwp ?? null,
      date: entry.date, masa: masaOf(entry.date), base, rate: impliedRate(base, tax), tax,
      proof_number: kept?.proof_number ?? null, proof_date: kept?.proof_date ?? null,
    })
  }
}

export function registerWithholdingHandlers() {
  const db = () => getDb()

  ipcMain.handle('withholding:types', (_e, companyId: string) => ensureCatalog(db(), companyId))

  ipcMain.handle('withholding:type-upsert', (_e, row: Record<string, unknown>) => {
    const companyId = String(row.company_id)
    const name = String(row.name ?? '').trim()
    if (!name) throw new Error('Nama jenis pemotongan wajib diisi.')
    if (!(ARTICLES as readonly string[]).includes(String(row.article))) throw new Error('Pasal tidak valid.')
    const rate = row.rate === null || row.rate === '' || row.rate === undefined ? null : Number(row.rate)
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) throw new Error('Tarif harus antara 0 dan 100 (persen).')
    const mult = Number(row.non_npwp_multiplier ?? 1)
    if (!Number.isFinite(mult) || mult < 1 || mult > 10) throw new Error('Kelipatan tarif tanpa NPWP harus antara 1 dan 10.')
    const code = String(row.tax_object_code ?? '').trim() || null
    const id = String(row.id || randomUUID())
    const exists = db().prepare('SELECT company_id FROM withholding_types WHERE id = ?').get(id) as { company_id: string } | undefined
    if (exists && exists.company_id !== companyId) throw new Error('Jenis berasal dari perusahaan lain.')
    if (exists) {
      db().prepare(`
        UPDATE withholding_types SET article=?, name=?, rate=?, non_npwp_multiplier=?, tax_object_code=?, note=?, is_active=? WHERE id=?
      `).run(row.article, name, rate, mult, code, String(row.note ?? '').trim() || null, row.is_active === 0 ? 0 : 1, id)
    } else {
      const next = (db().prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM withholding_types WHERE company_id = ?').get(companyId) as { n: number }).n
      db().prepare(`
        INSERT INTO withholding_types (id, company_id, article, name, rate, non_npwp_multiplier, tax_object_code, note, is_active, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, companyId, row.article, name, rate, mult, code, String(row.note ?? '').trim() || null, row.is_active === 0 ? 0 : 1, next)
    }
    return { ok: true, id }
  })

  ipcMain.handle('withholding:type-delete', (_e, id: string) => {
    const used = (db().prepare('SELECT COUNT(*) AS c FROM withholdings WHERE type_id = ?').get(id) as { c: number }).c
    if (used > 0) throw new Error(`Jenis ini dipakai di ${used} pemotongan dan tidak bisa dihapus. Nonaktifkan saja.`)
    db().prepare('DELETE FROM withholding_types WHERE id = ?').run(id)
    return { ok: true }
  })

  // `masa` ('YYYY-MM') narrows to one tax period; without it every record of the direction.
  ipcMain.handle('withholding:list', (_e, companyId: string, direction: Direction, masa?: string | null) => {
    if (direction !== 'WITHHELD' && direction !== 'RECEIVED') throw new Error('Arah tidak valid.')
    if (masa && !isValidMasa(masa)) throw new Error('Masa pajak tidak valid.')
    return db().prepare(`
      SELECT w.*, je.entry_number, je.is_posted, je.description AS entry_desc
      FROM withholdings w JOIN journal_entries je ON je.id = w.entry_id
      WHERE w.company_id = ? AND w.direction = ? ${masa ? 'AND w.masa = ?' : ''}
      ORDER BY w.date, je.entry_number
    `).all(companyId, direction, ...(masa ? [masa] : []))
  })

  // Proof-of-withholding number (nomor bukti potong) as issued by Coretax. Pure metadata of the
  // tax record — it does not touch the journal, so it stays editable on posted entries.
  ipcMain.handle('withholding:set-proof', (_e, id: string, proofNumber: string | null, proofDate: string | null) => {
    const date = proofDate ? String(proofDate) : null
    if (date && !isIsoDate(date)) throw new Error('Tanggal bukti potong tidak valid.')
    db().prepare('UPDATE withholdings SET proof_number = ?, proof_date = ? WHERE id = ?').run(String(proofNumber ?? '').trim() || null, date, id)
    return { ok: true }
  })

  // Totals for one tax period plus a tie-out against the ledger: what the records add up to,
  // versus what was actually posted to the tagged PPh accounts in that month.
  ipcMain.handle('withholding:summary', (_e, companyId: string, direction: Direction, masa: string) => {
    if (direction !== 'WITHHELD' && direction !== 'RECEIVED') throw new Error('Arah tidak valid.')
    if (!isValidMasa(masa)) throw new Error('Masa pajak tidak valid.')
    const rows = db().prepare(`
      SELECT article, type_name, COUNT(*) AS count, SUM(base) AS base, SUM(tax) AS tax,
             SUM(CASE WHEN proof_number IS NULL OR proof_number = '' THEN 1 ELSE 0 END) AS without_proof
      FROM withholdings WHERE company_id = ? AND direction = ? AND masa = ?
      GROUP BY article, type_name ORDER BY article, type_name
    `).all(companyId, direction, masa) as { article: string; type_name: string; count: number; base: number; tax: number; without_proof: number }[]

    const { from, to } = masaRange(masa)
    const tag = direction === 'WITHHELD' ? PPH_PAYABLE : PPH_PREPAID
    const side = sideOf(direction)
    const gl = (db().prepare(`
      SELECT COALESCE(SUM(jl.amount), 0) AS v
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id
      WHERE je.company_id = ? AND a.sub_type = ? AND jl.type = ? AND je.date BETWEEN ? AND ?
    `).get(companyId, tag, side, from, to) as { v: number }).v
    const accounts = (db().prepare('SELECT COUNT(*) AS c FROM accounts WHERE company_id = ? AND sub_type = ?').get(companyId, tag) as { c: number }).c

    const totalTax = Math.round(rows.reduce((s, r) => s + r.tax, 0) * 100) / 100
    const ledger = Math.round(gl * 100) / 100
    return {
      masa, direction, rows,
      totalBase: Math.round(rows.reduce((s, r) => s + r.base, 0) * 100) / 100, totalTax,
      count: rows.reduce((s, r) => s + r.count, 0), withoutProof: rows.reduce((s, r) => s + r.without_proof, 0),
      ledgerAmount: ledger, difference: Math.round((totalTax - ledger) * 100) / 100, accountsTagged: accounts,
    }
  })

  // An internal recap for review and reconciliation. It is deliberately NOT presented as a
  // Coretax file: that layout comes from DJP's own template.
  ipcMain.handle('withholding:export-recap', async (_e, companyId: string, direction: Direction, masa: string) => {
    if (!isValidMasa(masa)) throw new Error('Masa pajak tidak valid.')
    const company = db().prepare('SELECT name FROM companies WHERE id = ?').get(companyId) as { name: string } | undefined
    const rows = db().prepare(`
      SELECT w.*, je.entry_number FROM withholdings w JOIN journal_entries je ON je.id = w.entry_id
      WHERE w.company_id = ? AND w.direction = ? AND w.masa = ? ORDER BY w.date, je.entry_number
    `).all(companyId, direction, masa) as Record<string, unknown>[]

    const wb = new ExcelJS.Workbook(); wb.creator = 'Ledgr'
    const sheet = newSheet(wb, 'Rekap PPh', [13, 28, 24, 36, 18, 10, 16, 20, 18, 14])
    const title = direction === 'WITHHELD' ? 'REKAP PPh YANG DIPOTONG' : 'REKAP PPh YANG DIPOTONG PIHAK LAIN (KREDIT PAJAK)'
    addTitleBlock(sheet, 10, company?.name ?? 'Perusahaan', title, `Masa Pajak: ${masa}`, '(Dalam Rupiah) — rekap internal, bukan file impor Coretax')
    addColumnHeaders(sheet, ['Tanggal', direction === 'WITHHELD' ? 'Dipotong dari' : 'Pemotong', 'NPWP', 'Jenis', 'DPP', 'Tarif %', 'PPh', 'Kode Objek Pajak', 'No. Bukti Potong', 'Tgl Bukti Potong'])
    for (const r of rows) {
      const row = sheet.addRow([r.date, r.party_name ?? '', r.party_npwp ?? '', r.type_name, r.base, r.rate, r.tax, r.tax_object_code ?? '', r.proof_number ?? '', r.proof_date ?? ''])
      for (const c of [5, 7]) row.getCell(c).numFmt = CURRENCY_FMT
    }
    sheet.addRow([])
    addGrandTotal(sheet, 'TOTAL', [rows.reduce((s, r) => s + Number(r.base), 0), null, rows.reduce((s, r) => s + Number(r.tax), 0)], 4)

    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'Simpan Rekap PPh', defaultPath: `RekapPPh_${direction === 'WITHHELD' ? 'Dipotong' : 'Diterima'}_${masa}.xlsx`,
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    })
    if (canceled || !filePath) return { ok: false }
    fs.writeFileSync(filePath, Buffer.from(await wb.xlsx.writeBuffer()))
    return { ok: true, filePath }
  })

  // Fills DJP's official "BPPU Excel to XML" workbook (chosen by the user) with the PPh withheld in a
  // masa. Only posted entries whose bukti potong has not been issued yet are exported: a record that
  // already has a proof number was imported before, and importing it again would issue a second one.
  ipcMain.handle('withholding:export-coretax', async (_e, companyId: string, masa: string) => {
    if (!isValidMasa(masa)) throw new Error('Masa pajak tidak valid.')
    const company = db().prepare('SELECT npwp FROM companies WHERE id = ?').get(companyId) as { npwp: string | null } | undefined
    if (!company) throw new Error('Perusahaan tidak ditemukan.')
    const tin = toTin16(company.npwp)
    if (!tin) throw new Error('NPWP perusahaan belum diisi atau bukan 15/16 digit. Lengkapi di menu Perusahaan: Coretax mewajibkan NPWP pemotong.')

    const all = db().prepare(`
      SELECT w.id, w.date, w.masa, w.base, w.rate, w.tax, w.party_name, w.party_npwp, w.type_name, w.proof_number, je.is_posted,
             COALESCE(w.tax_object_code, t.tax_object_code) AS tax_object_code, je.entry_number, je.reference AS entry_reference
      FROM withholdings w
      JOIN journal_entries je ON je.id = w.entry_id
      LEFT JOIN withholding_types t ON t.id = w.type_id
      WHERE w.company_id = ? AND w.direction = 'WITHHELD' AND w.masa = ?
      ORDER BY w.date, je.entry_number, w.id
    `).all(companyId, masa) as (WithholdingRecord & { proof_number: string | null; is_posted: number })[]
    if (all.length === 0) throw new Error(`Tidak ada PPh yang dipotong pada masa ${masa}.`)
    const drafts = all.filter(r => !r.is_posted).length
    const issued = all.filter(r => r.is_posted && r.proof_number?.trim()).length
    const records = all.filter(r => r.is_posted && !r.proof_number?.trim())

    const notes: string[] = []
    if (drafts) notes.push(`${drafts} pemotongan dari jurnal draf tidak disertakan (posting jurnalnya dulu).`)
    if (issued) notes.push(`${issued} pemotongan sudah punya nomor bukti potong dan tidak disertakan agar tidak terbit dua kali.`)
    if (records.length === 0) return { ok: false, exported: 0, issues: [] as Issue[], notes, reason: 'Semua pemotongan pada masa ini sudah punya nomor bukti potong atau masih draf.' }

    const picked = await dialog.showOpenDialog({
      title: 'Pilih template "BPPU Excel to XML" dari DJP (pajak.go.id)', properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    })
    if (picked.canceled || !picked.filePaths[0]) return { ok: false }
    const templatePath = picked.filePaths[0]
    const template = fs.readFileSync(templatePath)

    const ref = await readBppuRef(template)
    const { rows, issues } = buildBppuRows(records, tin, ref)
    if (rows.length === 0) return { ok: false, exported: 0, issues, notes, reason: 'Tidak ada baris yang lolos pemeriksaan. Perbaiki hal berikut lalu coba lagi.' }
    const filled = await fillBppuTemplate(template, tin, rows)

    const saved = await dialog.showSaveDialog({
      title: 'Simpan template yang sudah terisi', defaultPath: path.join(path.dirname(templatePath), `BPPU_${masa}.xlsx`),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    })
    if (saved.canceled || !saved.filePath) return { ok: false }
    if (path.resolve(saved.filePath) === path.resolve(templatePath)) throw new Error('Simpan dengan nama lain agar template asli dari DJP tidak tertimpa.')
    fs.writeFileSync(saved.filePath, filled)

    notes.push('ID TKU pemotong dan penerima diisi NPWP/NIK + 000000 (kantor pusat/tanpa cabang). Ubah di berkas hasil jika memakai cabang.')
    notes.push('Jenis dokumen referensi diisi "CommercialInvoice" dengan nomor referensi jurnal. Ubah bila dasar pemotongannya faktur pajak atau kontrak.')
    return { ok: true, filePath: saved.filePath, exported: rows.length, totalTax: rows.reduce((t, r) => t + r.tax, 0), issues, notes }
  })
}
