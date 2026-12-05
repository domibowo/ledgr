import { describe, expect, it } from 'vitest'
import { mapRawRowsToMappedRows, toNum, toStr } from './mapRows'

const M = { date: 'Tgl', entry_number: 'No', description: 'Ket', account_code: 'Kode', account_name: 'Akun', debit: 'D', credit: 'K', reference: 'Ref', party: 'Pihak' }

describe('toNum / toStr', () => {
  it('parses numbers leniently', () => {
    expect(toNum('Rp 1500')).toBe(1500)
    expect(toNum(12.5)).toBe(12.5)
    expect(toNum('-300')).toBe(-300)
    expect(toNum('abc')).toBe(0)
    expect(toNum(null)).toBe(0)
    expect(toNum('')).toBe(0)
  })
  it('reads Indonesian and English separators instead of shrinking "1.500.000" to 1,5', () => {
    const cases: [string, number][] = [
      ['1.500.000', 1_500_000], ['Rp 1.500.000', 1_500_000], ['Rp. 1.500.000,50', 1_500_000.5], ['1.500.000,00', 1_500_000],
      ['1,500,000', 1_500_000], ['1,500,000.50', 1_500_000.5], ['1500000', 1_500_000], ['1.500', 1500], ['1,5', 1.5], ['12.50', 12.5],
      ['1.234,5', 1234.5], ['0,5', 0.5], ['0.500', 0.5], ['-1.250.000', -1_250_000], [' 2.000 ', 2000],
    ]
    for (const [text, expected] of cases) expect(toNum(text), text).toBe(expected)
  })
  it('an amount in brackets is negative, and real numbers are used as they are', () => {
    expect(toNum('(1.500.000)')).toBe(-1_500_000)
    expect(toNum('(250,50)')).toBe(-250.5)
    expect(toNum(1500000)).toBe(1_500_000)
    expect(toNum(-0.25)).toBe(-0.25)
    expect(toNum(Number.NaN)).toBe(0)
  })
  it('trims strings and tolerates null', () => {
    expect(toStr('  a ')).toBe('a')
    expect(toStr(null)).toBe('')
    expect(toStr(undefined)).toBe('')
    expect(toStr(5)).toBe('5')
  })
})

describe('mapRawRowsToMappedRows', () => {
  const raw = [{ Tgl: '2025-01-10', No: 'J1', Ket: 'Jual', Kode: '1-1100', Akun: 'Piutang', D: 1000, K: '', Ref: 'INV-1', Pihak: ' PT A ' }]

  it('maps every field including the party', () => {
    expect(mapRawRowsToMappedRows(raw, M, '', 'f.xlsx')[0]).toEqual({
      date: '2025-01-10', entry_number: 'J1', description: 'Jual', account_code: '1-1100', account_name: 'Piutang',
      debit: 1000, credit: 0, reference: 'INV-1', party: 'PT A', sourceFile: 'f.xlsx',
    })
  })
  it('a profile saved before the party field existed still works (party → empty)', () => {
    const old = { ...M } as Record<string, string>; delete old.party
    expect(mapRawRowsToMappedRows(raw, old as typeof M, '')[0].party).toBe('')
  })
  it('infers debit/credit from a signed amount column', () => {
    const m = { ...M, debit: '', credit: '' }
    const rows = mapRawRowsToMappedRows([{ ...raw[0], J: 500 }, { ...raw[0], J: -200 }], m, 'J')
    expect([rows[0].debit, rows[0].credit, rows[1].debit, rows[1].credit]).toEqual([500, 0, 0, 200])
  })
  it('drops rows with neither description nor account name', () => {
    expect(mapRawRowsToMappedRows([{ ...raw[0], Ket: '', Akun: '' }], M, '')).toEqual([])
  })
})

describe('mapRawRowsToMappedRows — dates', () => {
  const row = (Tgl: string | number) => ({ Tgl, No: 'J1', Ket: 'Jual', Kode: '', Akun: 'Kas', D: 10, K: '', Ref: '', Pihak: '' })

  it('turns spreadsheet date serials, dd/mm/yyyy and ISO text into ISO dates', () => {
    const dates = [45698.291666666664, '45698', '10/02/2025', '10 Februari 2025', '2025-02-10'].map(v => mapRawRowsToMappedRows([row(v)], M, '')[0].date)
    expect(dates).toEqual(Array(5).fill('2025-02-10'))
  })

  it('leaves an unrecognised date as typed so the preview can flag it', () => {
    expect(mapRawRowsToMappedRows([row('besok')], M, '')[0].date).toBe('besok')
  })
})
