import { describe, expect, it } from 'vitest'
import { excelSerialToIso, isIsoDate, normalizeImportDate } from './importDate'

describe('excelSerialToIso', () => {
  it.each([
    [45672, '2025-01-15'], [45698, '2025-02-10'], [25569, '1970-01-01'], [36526, '2000-01-01'], [60, null],
    [45672.29180555556, '2025-01-15'], // the serial the library produced for "2025-01-15" in a UTC+7 browser
    [45672.99, '2025-01-15'],          // late-evening time of the same day: never rounded up
  ])('%s → %s', (n, expected) => expect(excelSerialToIso(n as number)).toBe(expected))

  it('rejects numbers that cannot be a plausible date', () => {
    for (const n of [0, 100, 99999, NaN, Infinity, -5]) expect(excelSerialToIso(n)).toBeNull()
  })
})

describe('normalizeImportDate', () => {
  it.each([
    [45698.291666666664, '2025-02-10'], ['45698.291666666664', '2025-02-10'], ['45698', '2025-02-10'],
    ['2025-02-10', '2025-02-10'], ['2025-2-1', '2025-02-01'], ['2025-02-10 14:30:00', '2025-02-10'], ['2025-02-10T00:00:00Z', '2025-02-10'],
    ['15/01/2025', '2025-01-15'], ['15-01-2025', '2025-01-15'], ['15.01.2025', '2025-01-15'], ['5/3/2025', '2025-03-05'],
    ['15/01/25', '2025-01-15'], ['01/13/2025', '2025-01-13'], // mm/dd only when dd/mm is impossible
    ['15 Januari 2025', '2025-01-15'], ['3 Agu 2025', '2025-08-03'], ['15 Jan, 2025', '2025-01-15'],
  ])('%s → %s', (input, expected) => expect(normalizeImportDate(input as string | number)).toBe(expected))

  it('leaves what it does not recognise alone (the preview flags it)', () => {
    for (const s of ['besok', '31/02/2025', '2025-13-40', 'abc', '12345678']) expect(normalizeImportDate(s)).toBe(s)
  })

  it('empty / nullish → empty string', () => {
    for (const v of [null, undefined, '', '   ']) expect(normalizeImportDate(v)).toBe('')
  })

  it('a small plain number is not mistaken for a date serial', () => {
    expect(normalizeImportDate(42)).toBe('42')
    expect(normalizeImportDate('1000')).toBe('1000')
  })
})

describe('isIsoDate', () => {
  it('accepts only real ISO calendar dates', () => {
    expect(isIsoDate('2025-02-28')).toBe(true)
    expect(isIsoDate('2024-02-29')).toBe(true)
    expect(isIsoDate('2025-02-29')).toBe(false)
    expect(isIsoDate('2025-2-1')).toBe(false)
    expect(isIsoDate('15/01/2025')).toBe(false)
    expect(isIsoDate('45698.29')).toBe(false)
  })
})
