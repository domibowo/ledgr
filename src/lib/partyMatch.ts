import type { Party } from '../types/party.types'

// Matching a counterparty read from a document against the saved customers/vendors.
// Kept free of React / Electron so it can be unit-tested.

export const digitsOnly = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

const LEGAL_FORMS = ['pt', 'cv', 'ud', 'pd', 'tbk', 'persero']

// Lower-case, punctuation-free, without the legal form (PT/CV/UD…): the same company
// shows up as "PT MAJU BERSAMA" on one document and "Maju Bersama" on another.
export function normalizeName(name: string | null | undefined): string {
  return (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !LEGAL_FORMS.includes(w))
    .join(' ')
}

// Strict comparison that keeps the legal form: "PT Maju" and "CV Maju" are different.
export const exactKey = (name: string | null | undefined) =>
  (name ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

// One name containing the other, for names long enough that this is meaningful.
export function namesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeName(a)
  const y = normalizeName(b)
  if (x.length < 5 || y.length < 5) return false
  return x === y || x.includes(y) || y.includes(x)
}

export type PartyMatch = {
  party: Party
  /** npwp / name: safe to preselect. similar: only a suggestion, the user must confirm. */
  by: 'npwp' | 'name' | 'similar'
}

/**
 * Best saved party for a name/NPWP read from a document, or null.
 * 1. same NPWP (15+ digits)            → 'npwp'
 * 2. same full name (legal form kept)  → 'name'
 * 3. same name without legal form, or one containing the other → 'similar',
 *    and only when exactly one party qualifies — an ambiguous guess is no guess.
 * Inactive parties are never matched.
 */
export function matchParty(
  parties: Party[],
  candidate: { name: string | null | undefined; npwp: string | null | undefined },
): PartyMatch | null {
  const active = parties.filter(p => p.is_active === 1)

  const npwp = digitsOnly(candidate.npwp)
  if (npwp.length >= 15) {
    const hit = active.find(p => digitsOnly(p.npwp) === npwp)
    if (hit) return { party: hit, by: 'npwp' }
  }

  const name = candidate.name?.trim()
  if (!name) return null

  const key = exactKey(name)
  const exact = active.filter(p => exactKey(p.name) === key)
  if (exact.length === 1) return { party: exact[0], by: 'name' }
  if (exact.length > 1) return null

  const similar = active.filter(p => namesMatch(p.name, name))
  return similar.length === 1 ? { party: similar[0], by: 'similar' } : null
}
