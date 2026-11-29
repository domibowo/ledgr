import { describe, expect, it } from 'vitest'
import { resolveAccountRef } from './accountRef'

const chart = [
  { id: 'a1', code: '1-1001', name: 'Kas' }, { id: 'a2', code: '4-1000', name: 'Pendapatan', name_en: 'Revenue' },
  { id: 'h', code: '1-0000', name: 'ASET', is_header: 1 },
  { id: 'd1', code: '5-1', name: 'Beban' }, { id: 'd2', code: '5-2', name: 'BEBAN' },
]

describe('resolveAccountRef', () => {
  it('resolves a stored code or name text', () => {
    expect(resolveAccountRef(chart, '1-1001')?.id).toBe('a1')
    expect(resolveAccountRef(chart, ' pendapatan ')?.id).toBe('a2')
    expect(resolveAccountRef(chart, 'Revenue')?.id).toBe('a2')
  })
  it('does not guess when ambiguous, unknown, empty or a header', () => {
    expect(resolveAccountRef(chart, 'beban')).toBeNull()
    expect(resolveAccountRef(chart, 'zzz')).toBeNull()
    expect(resolveAccountRef(chart, '  ')).toBeNull()
    expect(resolveAccountRef(chart, 'ASET')).toBeNull()
  })
})
