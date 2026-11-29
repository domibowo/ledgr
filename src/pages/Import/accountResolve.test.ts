import { describe, expect, it } from 'vitest'
import { resolveAccount } from './accountResolve'

const A = (id: string, code: string, name: string, extra: object = {}) => ({ id, code, name, ...extra })
const chart = [
  A('a1', '1-1100', 'Piutang Usaha'), A('a2', '2-1000', 'Utang Usaha', { name_en: 'Accounts Payable' }),
  A('a3', '1-0000', 'ASET', { is_header: 1 }), A('a4', '5-1000', 'Beban'), A('a5', '5-2000', 'beban'),
]

describe('resolveAccount', () => {
  it('matches by code, ignoring case and spacing', () => {
    expect(resolveAccount(chart, ' 1-1100 ', '')?.id).toBe('a1')
  })
  it('prefers the code over a conflicting name', () => {
    expect(resolveAccount(chart, '1-1100', 'Utang Usaha')?.id).toBe('a1')
  })
  it('falls back to the name when the code is unknown or empty', () => {
    expect(resolveAccount(chart, '9-9999', 'utang   usaha')?.id).toBe('a2')
    expect(resolveAccount(chart, '', 'Piutang Usaha')?.id).toBe('a1')
  })
  it('matches the English name too', () => {
    expect(resolveAccount(chart, '', 'accounts payable')?.id).toBe('a2')
  })
  it('never resolves to a header account', () => {
    expect(resolveAccount(chart, '1-0000', 'ASET')).toBeNull()
  })
  it('ambiguous name → null (no guessing)', () => {
    expect(resolveAccount(chart, '', 'Beban')).toBeNull()
  })
  it('unknown / empty → null', () => {
    expect(resolveAccount(chart, '9-9999', 'Tidak Ada')).toBeNull()
    expect(resolveAccount(chart, '', '')).toBeNull()
    expect(resolveAccount([], '1-1100', 'x')).toBeNull()
  })
})
