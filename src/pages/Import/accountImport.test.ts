import { describe, expect, it } from 'vitest'
import { parseAccountRows } from './accountImport'

const header = ['Kode', 'Nama Akun', 'Tipe', 'Normal Balance', 'Aktif']

describe('parseAccountRows', () => {
  it('reads a chart of accounts and marks every valid, unknown code as new', () => {
    const r = parseAccountRows([header, ['1-1001', 'Kas', 'Aset', 'Debit', 'Ya'], ['2-1000', 'Utang Usaha', 'Kewajiban', 'Kredit', 'Ya']], new Set())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.rows).toEqual([
      expect.objectContaining({ code: '1-1001', name: 'Kas', type: 'ASSET', normal_balance: 'DEBIT', is_active: 1, state: 'new' }),
      expect.objectContaining({ code: '2-1000', name: 'Utang Usaha', type: 'LIABILITY', normal_balance: 'CREDIT', is_active: 1, state: 'new' }),
    ])
  })

  it('accepts Indonesian and English type names, in any case', () => {
    const r = parseAccountRows([header, ['1', 'a', 'ASET', '', ''], ['2', 'b', 'liabilitas', '', ''], ['3', 'c', 'Ekuitas', '', ''], ['4', 'd', 'Revenue', '', ''], ['5', 'e', 'Biaya', '', ''], ['6', 'f', 'expense', '', '']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.map(x => x.type)).toEqual(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE', 'EXPENSE'])
  })

  it('fills a blank normal balance from the type and a blank Aktif as active', () => {
    const r = parseAccountRows([header, ['1', 'Kas', 'Aset', '', ''], ['2', 'Utang', 'Kewajiban', '', ''], ['4', 'Jasa', 'Pendapatan', '', ''], ['5', 'Beban', 'Beban', '', '']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.map(x => x.normal_balance)).toEqual(['DEBIT', 'CREDIT', 'CREDIT', 'DEBIT'])
    expect(r.rows.every(x => x.is_active === 1)).toBe(true)
  })

  it('keeps an explicit normal balance even when it differs from the type (accumulated depreciation)', () => {
    const r = parseAccountRows([header, ['1-2100', 'Akumulasi Penyusutan', 'Aset', 'Kredit', 'Ya']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows[0].normal_balance).toBe('CREDIT')
  })

  it('reads Tidak / Nonaktif as inactive', () => {
    const r = parseAccountRows([header, ['1', 'a', 'Aset', '', 'Tidak'], ['2', 'b', 'Aset', '', 'Nonaktif'], ['3', 'c', 'Aset', '', 'Aktif']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.map(x => x.is_active)).toEqual([0, 0, 1])
  })

  it('skips accounts whose code already exists and flags a code repeated inside the file', () => {
    const r = parseAccountRows([header, ['1-1001', 'Kas', 'Aset', '', ''], ['9-9', 'Baru', 'Aset', '', ''], ['9-9', 'Kembar', 'Aset', '', '']], new Set(['1-1001']))
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.map(x => x.state)).toEqual(['exists', 'new', 'invalid'])
    expect(r.rows[2].issue?.id).toMatch(/ganda/i)
    expect(r.rows[2].issue?.en).toMatch(/duplicate/i)
  })

  it('flags a missing code or name, an unknown type, and an unreadable normal balance or Aktif', () => {
    const r = parseAccountRows([header, ['', 'Tanpa kode', 'Aset', '', ''], ['1', '', 'Aset', '', ''], ['2', 'x', 'Barang', '', ''], ['3', 'y', 'Aset', 'miring', ''], ['4', 'z', 'Aset', '', 'mungkin']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.map(x => x.state)).toEqual(['invalid', 'invalid', 'invalid', 'invalid', 'invalid'])
    expect(r.rows.every(x => !!x.issue?.id && !!x.issue?.en)).toBe(true)
    // the offending value is quoted in both languages
    expect(r.rows[2].issue?.id).toContain('Barang')
    expect(r.rows[2].issue?.en).toContain('Barang')
    expect(r.rows[3].issue?.en).toContain('miring')
    expect(r.rows[4].issue?.en).toContain('mungkin')
  })

  it('finds the header below a title row, treats numeric codes as text, and ignores blank rows', () => {
    const r = parseAccountRows([['Daftar akun PT Contoh'], [], header, [1001, 'Kas', 'Aset', 'Debit', 'Ya'], ['', '', '', '', ''], [2000, 'Utang', 'Kewajiban', 'Kredit', 'Ya']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows.map(x => x.code)).toEqual(['1001', '2000'])
  })

  it('recognises other common header names and any column order', () => {
    const r = parseAccountRows([['Tipe', 'Account Name', 'Code'], ['Aset', 'Kas', '1-1']], new Set())
    if (!r.ok) throw new Error(r.error.id)
    expect(r.rows[0]).toMatchObject({ code: '1-1', name: 'Kas', type: 'ASSET' })
  })

  it('says which required columns are missing, or that no data was found', () => {
    const noType = parseAccountRows([['Kode', 'Nama Akun'], ['1', 'Kas']], new Set())
    expect(noType.ok).toBe(false)
    if (!noType.ok) { expect(noType.error.id).toMatch(/Tipe/); expect(noType.error.en).toMatch(/Type/) }
    const noHeader = parseAccountRows([['foo', 'bar'], [1, 2]], new Set())
    expect(noHeader.ok).toBe(false)
    const empty = parseAccountRows([header], new Set())
    expect(empty.ok).toBe(false)
    if (!empty.ok) { expect(empty.error.id).toMatch(/baris/i); expect(empty.error.en).toMatch(/rows/i) }
  })
})
