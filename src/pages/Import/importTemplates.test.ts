import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { detectMapping, extractRows } from './heuristics'
import { mapRawRowsToMappedRows } from './mapRows'
import { parseAccountRows } from './accountImport'
import { buildTemplateWorkbook, isTemplateExample } from './importTemplates'
import { standardAccounts } from '../Ledger/standardAccounts'
import type { RawRow } from './index'

const TODAY = '2026-12-10'

describe('journal template', () => {
  const wb = buildTemplateWorkbook('journal', TODAY)
  const ws = wb.Sheets[wb.SheetNames[0]]

  it('puts the data on the first sheet, which is the one the importer reads, and instructions on a later one', () => {
    expect(wb.SheetNames[0]).toBe('Jurnal')
    expect(wb.SheetNames).toContain('Petunjuk')
  })

  it('has headers the importer recognises on its own, so no manual mapping is needed', () => {
    const d = detectMapping(ws)
    expect(d.mapping).toMatchObject({
      date: 'Tanggal', entry_number: 'No. Jurnal', description: 'Keterangan', account_code: 'Kode Akun',
      account_name: 'Nama Akun', debit: 'Debit', credit: 'Kredit', reference: 'Referensi',
    })
    for (const f of ['date', 'entry_number', 'description', 'account_code', 'account_name', 'debit', 'credit', 'reference'] as const) {
      expect(d.confidence[f], f).not.toBe('none')
    }
  })

  it('its example entries are dated, numbered, and balanced once read the way an import reads them', () => {
    const d = detectMapping(ws)
    const rows = mapRawRowsToMappedRows(extractRows(ws, d.dataStartRow, d.headers) as RawRow[], d.mapping, '')
    expect(rows.length).toBeGreaterThanOrEqual(4)
    const byEntry = new Map<string, { debit: number; credit: number }>()
    for (const r of rows) {
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(r.entry_number).not.toBe('')
      const e = byEntry.get(r.entry_number) ?? { debit: 0, credit: 0 }
      e.debit += r.debit; e.credit += r.credit
      byEntry.set(r.entry_number, e)
    }
    expect(byEntry.size).toBeGreaterThanOrEqual(2)
    for (const [no, e] of byEntry) expect(e.debit, no).toBe(e.credit)
  })

  it('uses accounts of the standard chart, so the example imports into a company that has it', () => {
    const d = detectMapping(ws)
    const rows = mapRawRowsToMappedRows(extractRows(ws, d.dataStartRow, d.headers) as RawRow[], d.mapping, '')
    const codes = new Set(standardAccounts('c').map(a => a.code))
    for (const r of rows) expect(codes.has(r.account_code), r.account_code).toBe(true)
  })

  it('dates the examples from the given day', () => {
    const d = detectMapping(ws)
    const rows = mapRawRowsToMappedRows(extractRows(ws, d.dataStartRow, d.headers) as RawRow[], d.mapping, '')
    expect(rows.every(r => r.date === TODAY)).toBe(true)
  })
})

describe('account template', () => {
  const wb = buildTemplateWorkbook('accounts', TODAY)
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })

  it('reads back through the account importer with every example row valid', () => {
    expect(wb.SheetNames[0]).toBe('Daftar Akun')
    const r = parseAccountRows(aoa, new Set())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.rows.length).toBeGreaterThanOrEqual(4)
    expect(r.rows.every(x => x.state === 'new')).toBe(true)
  })

  it('shows an account with a normal balance that differs from its type (accumulated depreciation)', () => {
    const r = parseAccountRows(aoa, new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.some(x => x.type === 'ASSET' && x.normal_balance === 'CREDIT')).toBe(true)
  })
})

describe('template example rows', () => {
  it('recognises a description that still starts with the example marker, whatever the case or spacing', () => {
    expect(isTemplateExample('Contoh: terima pembayaran jasa')).toBe(true)
    expect(isTemplateExample('  contoh:bayar sewa')).toBe(true)
    expect(isTemplateExample('CONTOH: x')).toBe(true)
  })

  it('does not flag real descriptions, including ones that merely mention the word', () => {
    expect(isTemplateExample('Pembayaran sewa kantor')).toBe(false)
    expect(isTemplateExample('Contohnya pembelian ATK')).toBe(false)
    expect(isTemplateExample('Biaya contoh: kemasan')).toBe(false)
    expect(isTemplateExample('')).toBe(false)
  })

  it('flags every example row the journal template ships with', () => {
    const wb = buildTemplateWorkbook('journal', TODAY)
    const ws = wb.Sheets[wb.SheetNames[0]]
    const d = detectMapping(ws)
    const rows = mapRawRowsToMappedRows(extractRows(ws, d.dataStartRow, d.headers) as RawRow[], d.mapping, '')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(r => isTemplateExample(r.description))).toBe(true)
  })
})
