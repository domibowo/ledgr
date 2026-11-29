import { describe, expect, it } from 'vitest'
import type { Party } from '../types/party.types'
import { matchParty, namesMatch, normalizeName } from './partyMatch'

const P = (o: Partial<Party> & Pick<Party, 'id' | 'name'>): Party => ({
  company_id: 'c1', type: 'CUSTOMER', npwp: null, address: null, email: null, phone: null,
  payment_terms_days: 30, is_active: 1, created_at: '', updated_at: '', ...o,
})

describe('normalizeName / namesMatch', () => {
  it('drops legal forms and punctuation', () => {
    expect(normalizeName('PT. Maju  Bersama, Tbk')).toBe('maju bersama')
    expect(normalizeName(null)).toBe('')
  })
  it('matches one name containing the other, but only when long enough', () => {
    expect(namesMatch('PT MAJU BERSAMA INDONESIA', 'PT Maju Bersama')).toBe(true)
    expect(namesMatch('PT AB', 'PT ABC Corp')).toBe(false)
    expect(namesMatch('Kopi', 'Kopi Kenangan')).toBe(false) // "kopi" is too short to trust
    expect(namesMatch('PT Maju', 'CV Mundur Jaya')).toBe(false)
  })
})

describe('matchParty', () => {
  const alpha = P({ id: 'a', name: 'PT Alpha Sentosa', npwp: '01.234.567.8-901.000' })
  const beta = P({ id: 'b', name: 'CV Beta Makmur' })
  const all = [alpha, beta]

  it('NPWP wins, whatever the name says', () => {
    const m = matchParty(all, { name: 'Totally Different Name', npwp: '012345678901000' })
    expect(m).toMatchObject({ by: 'npwp', party: { id: 'a' } })
  })

  it('ignores a short/garbled NPWP', () => {
    expect(matchParty(all, { name: null, npwp: '12345' })).toBeNull()
  })

  it('exact name match, ignoring case and punctuation', () => {
    expect(matchParty(all, { name: 'pt. alpha  sentosa', npwp: null })).toMatchObject({ by: 'name', party: { id: 'a' } })
  })

  it('the legal form matters for an exact match: PT vs CV are different parties', () => {
    const r = matchParty([P({ id: 'x', name: 'CV Maju Bersama' })], { name: 'PT Maju Bersama', npwp: null })
    expect(r).toMatchObject({ by: 'similar' }) // same core name → only a suggestion, never auto
  })

  it('a looser name is only a "similar" suggestion', () => {
    expect(matchParty(all, { name: 'Alpha Sentosa Indonesia', npwp: null })).toMatchObject({ by: 'similar', party: { id: 'a' } })
  })

  it('two similar candidates → no guess', () => {
    const two = [P({ id: '1', name: 'PT Maju Jaya' }), P({ id: '2', name: 'CV Maju Jaya Abadi' })]
    expect(matchParty(two, { name: 'Maju Jaya', npwp: null })).toBeNull()
  })

  it('two parties with the same exact name → no guess', () => {
    const dup = [P({ id: '1', name: 'PT Kembar' }), P({ id: '2', name: 'PT Kembar' })]
    expect(matchParty(dup, { name: 'PT Kembar', npwp: null })).toBeNull()
  })

  it('never matches an inactive party', () => {
    expect(matchParty([P({ id: 'z', name: 'PT Alpha Sentosa', is_active: 0 })], { name: 'PT Alpha Sentosa', npwp: null })).toBeNull()
  })

  it('nothing to go on → null', () => {
    expect(matchParty(all, { name: null, npwp: null })).toBeNull()
    expect(matchParty(all, { name: '   ', npwp: '' })).toBeNull()
    expect(matchParty([], { name: 'PT Alpha Sentosa', npwp: null })).toBeNull()
  })

  it('an unknown name → null', () => {
    expect(matchParty(all, { name: 'PT Gamma Perkasa', npwp: null })).toBeNull()
  })
})
