import { describe, expect, it } from 'vitest'
import {
  ARTICLES, SEED_TYPES, computeTax, directionOf, effectiveRate, hasValidNpwp, impliedRate, isValidMasa, masaOf, masaRange, sideOf,
} from './withholding'

describe('directionOf / sideOf', () => {
  it('maps the account tags to a direction and a journal side', () => {
    expect(directionOf('PPH_PAYABLE')).toBe('WITHHELD')
    expect(directionOf('PPH_PREPAID')).toBe('RECEIVED')
    expect(directionOf('AP_CONTROL')).toBeNull()
    expect(directionOf(null)).toBeNull()
    expect(sideOf('WITHHELD')).toBe('CREDIT')
    expect(sideOf('RECEIVED')).toBe('DEBIT')
  })
})

describe('effectiveRate', () => {
  it('a recipient with an NPWP gets the statutory rate', () => {
    expect(effectiveRate(2, 2, true)).toBe(2)
    expect(effectiveRate(15, 2, true)).toBe(15)
  })
  it('without an NPWP the catalog multiplier applies (PPh 23: 2% → 4%, 15% → 30%)', () => {
    expect(effectiveRate(2, 2, false)).toBe(4)
    expect(effectiveRate(15, 2, false)).toBe(30)
  })
  it('a multiplier of 1 (or an invalid one) changes nothing', () => {
    expect(effectiveRate(2.65, 1, false)).toBe(2.65)
    for (const m of [0, 0.5, -1, NaN]) expect(effectiveRate(2, m, false)).toBe(2)
  })
  it('does not leave floating-point dust', () => {
    expect(effectiveRate(1.75, 3, false)).toBe(5.25)
  })
})

describe('computeTax', () => {
  it('rate × base', () => {
    expect(computeTax(10_000_000, 2)).toBe(200_000)
    expect(computeTax(10_000_000, 1.75)).toBe(175_000)
    expect(computeTax(5_000_000, 15)).toBe(750_000)
  })
  it('to the cent, never fractional cents', () => {
    expect(computeTax(1234.56, 2)).toBe(24.69)
    expect(computeTax(0.1 + 0.2, 10)).toBe(0.03)
  })
  it('zero for nonsense input', () => {
    for (const [b, r] of [[0, 2], [-5, 2], [100, -1], [NaN, 2], [100, NaN]] as [number, number][]) expect(computeTax(b, r)).toBe(0)
  })
})

describe('impliedRate', () => {
  it('the rate a tax amount corresponds to', () => {
    expect(impliedRate(10_000_000, 200_000)).toBe(2)
    expect(impliedRate(3, 1)).toBe(33.3333)
    expect(impliedRate(0, 5)).toBe(0)
  })
})

describe('masa', () => {
  it('masaOf takes the month of the date, masaRange its first and last day', () => {
    expect(masaOf('2025-02-28')).toBe('2025-02')
    expect(masaRange('2025-02')).toEqual({ from: '2025-02-01', to: '2025-02-28' })
    expect(masaRange('2024-02').to).toBe('2024-02-29')
    expect(masaRange('2025-12')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
  })
  it('isValidMasa', () => {
    expect(isValidMasa('2025-01')).toBe(true)
    for (const s of ['2025-13', '2025-00', '25-01', '2025-1', 202501, null, '1980-01']) expect(isValidMasa(s)).toBe(false)
  })
})

describe('hasValidNpwp', () => {
  it('15 or 16 digits, formatting ignored', () => {
    expect(hasValidNpwp('01.234.567.8-901.000')).toBe(true)
    expect(hasValidNpwp('3174012345678901')).toBe(true)
    for (const s of ['', null, undefined, '12345', '0123456789012']) expect(hasValidNpwp(s)).toBe(false)
  })
})

describe('SEED_TYPES', () => {
  it('only uses known articles and sane values', () => {
    for (const t of SEED_TYPES) {
      expect(ARTICLES).toContain(t.article)
      expect(t.name.length).toBeGreaterThan(5)
      expect(t.multiplier).toBeGreaterThanOrEqual(1)
      if (t.rate !== null) expect(t.rate).toBeGreaterThan(0)
    }
  })
  it('the confirmed rates are present, and unconfirmed ones are left empty (not guessed)', () => {
    const rate = (needle: string) => SEED_TYPES.find(t => t.name.includes(needle))!.rate
    expect(rate('Jasa teknik')).toBe(2)
    expect(rate('Sewa harta selain')).toBe(2)
    expect(rate('Bunga, royalti')).toBe(15)
    expect(rate('kualifikasi kecil')).toBe(1.75)
    expect(rate('menengah/besar/spesialis')).toBe(2.65)
    expect(rate('Pelaksana konstruksi, tanpa sertifikat')).toBe(4)
    expect(rate('Konsultansi konstruksi, bersertifikat')).toBe(3.5)
    expect(rate('Konsultansi konstruksi, tanpa sertifikat')).toBe(6)
    expect(rate('Sewa tanah')).toBe(10)
  })
  it('every code follows the DJP format, is unique, and a code never sits on a type with several possible codes', () => {
    const coded = SEED_TYPES.filter(t => t.code)
    for (const t of coded) expect(t.code).toMatch(/^(24|28)-\d{3}-\d{2}$/)
    expect(new Set(coded.map(t => t.code)).size).toBe(coded.length)
    expect(coded.filter(t => t.article === 'PPH23').every(t => t.code!.startsWith('24-'))).toBe(true)
    expect(coded.filter(t => t.article === 'PPH4_2').every(t => t.code!.startsWith('28-'))).toBe(true)
    expect(SEED_TYPES.find(t => t.name.includes('Bunga, royalti'))!.code).toBeUndefined()
    expect(SEED_TYPES.find(t => t.name.includes('Jasa teknik'))!.code).toBeUndefined()
  })
  it('PPh 23 carries the non-NPWP surcharge, 4(2) construction does not', () => {
    expect(SEED_TYPES.filter(t => t.article === 'PPH23').every(t => t.multiplier === 2)).toBe(true)
    expect(SEED_TYPES.filter(t => t.article === 'PPH4_2').every(t => t.multiplier === 1)).toBe(true)
  })
})
