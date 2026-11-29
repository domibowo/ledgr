// Maps the account text in an imported spreadsheet row (a code like "1-1100" and/or a
// name like "Piutang Usaha") to a real account in the chart of accounts.
// Pure, so it can be unit-tested. Returns null when nothing matches OR the match is
// ambiguous — importing a line onto a guessed account is worse than flagging it.

type Resolvable = { id: string; code: string; name: string; name_en?: string | null; is_header?: number }

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

export function resolveAccount<T extends Resolvable>(accounts: T[], code: string, name: string): T | null {
  const usable = accounts.filter(a => !a.is_header)

  const c = norm(code)
  if (c) {
    const hits = usable.filter(a => norm(a.code) === c)
    if (hits.length === 1) return hits[0]
    if (hits.length > 1) return null
  }
  const n = norm(name)
  if (n) {
    const hits = usable.filter(a => norm(a.name) === n || (a.name_en && norm(a.name_en) === n))
    if (hits.length === 1) return hits[0]
  }
  return null
}
