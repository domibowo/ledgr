import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { detectMapping, matchInfo, matchScore } from './heuristics'

const sheet = (rows: unknown[][]) => XLSX.utils.aoa_to_sheet(rows)

describe('matchScore', () => {
  const date = [['tanggal transaksi'], ['tgl transaksi'], ['tanggal', 'date', 'tgl', 'posting date']]
  it('the most specific phrase scores 2, any other keyword 1 — however many tiers the field has', () => {
    expect(matchScore('tanggal transaksi', date)).toBe(2)
    expect(matchScore('tgl transaksi', date)).toBe(1)
    expect(matchScore('tanggal', date)).toBe(1) // used to be 0: a bare "Tanggal" was never recognised
    expect(matchScore('amount', date)).toBe(0)
  })
  it('reports how long the matched keyword was', () => {
    expect(matchInfo('no. akun', [['kode akun'], ['no akun', 'no. akun', 'no.']]).len).toBe(8)
  })
})

describe('detectMapping', () => {
  it('recognises bare Indonesian headers (Tanggal, Keterangan, Debit, Kredit)', () => {
    const r = detectMapping(sheet([['Tanggal', 'Keterangan', 'Akun', 'Debit', 'Kredit'], ['2026-01-05', 'Jual', 'Kas', 1000, '']]))
    expect(r.mapping).toMatchObject({ date: 'Tanggal', description: 'Keterangan', account_name: 'Akun', debit: 'Debit', credit: 'Kredit' })
    expect(r.confidence.date).toBe('partial')
    expect(r.dataStartRow).toBe(1)
  })

  it('a full set of specific headers is auto-detected', () => {
    const r = detectMapping(sheet([['Tanggal Transaksi', 'No. Jurnal', 'Keterangan Transaksi', 'Kode Akun', 'Nama Akun', 'Debit', 'Kredit', 'Referensi'], []]))
    expect(r.mapping).toMatchObject({ date: 'Tanggal Transaksi', entry_number: 'No. Jurnal', description: 'Keterangan Transaksi', account_code: 'Kode Akun', account_name: 'Nama Akun', reference: 'Referensi' })
    for (const f of ['date', 'entry_number', 'description', 'account_code', 'account_name', 'reference'] as const) expect(r.confidence[f]).toBe('auto')
  })

  it('"No. Akun" is the account code, not the journal number, when there is no journal-number column', () => {
    const r = detectMapping(sheet([['Tanggal', 'Keterangan', 'No. Akun', 'Nama Akun', 'Debit', 'Kredit'], []]))
    expect(r.mapping.account_code).toBe('No. Akun')
    expect(r.mapping.account_name).toBe('Nama Akun')
    expect(r.mapping.entry_number).toBe('')
  })

  it('English headers work, and "Description" is not mistaken for the credit column ("cr")', () => {
    const r = detectMapping(sheet([['Date', 'Description', 'Account Code', 'Account Name', 'Debit', 'Credit'], []]))
    expect(r.mapping).toMatchObject({ date: 'Date', description: 'Description', account_code: 'Account Code', account_name: 'Account Name', debit: 'Debit', credit: 'Credit' })
  })

  it('a header cell is given to one field only, and a signed amount column is suggested when debit/credit are absent', () => {
    const r = detectMapping(sheet([['Tanggal', 'Keterangan', 'Akun', 'Jumlah'], []]))
    expect(new Set(Object.values(r.mapping).filter(Boolean)).size).toBe(Object.values(r.mapping).filter(Boolean).length)
    expect(r.suggestedJumlahCol).toBe('Jumlah')
    expect(r.mapping.debit).toBe('')
  })

  it('skips title rows above the header', () => {
    const r = detectMapping(sheet([['Laporan Jurnal PT A'], [''], ['Tanggal', 'Keterangan', 'Debit', 'Kredit'], ['2026-01-01', 'x', 5, '']]))
    expect(r.dataStartRow).toBe(3)
    expect(r.mapping.debit).toBe('Debit')
  })
})
