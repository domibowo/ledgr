// Older Excel imports stored the raw code or name text from the spreadsheet in
// journal_lines.account_id instead of a real account id, so those lines join to no account
// and are invisible to every report. This resolves such a text reference to an account.
// Pure (no SQLite) so it can be unit-tested. Ambiguous or unknown → null: a repair must
// never guess.

type Acc = { id: string; code: string; name: string; name_en?: string | null; is_header?: number }

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

export function resolveAccountRef<T extends Acc>(accounts: T[], ref: string): T | null {
  const r = norm(ref)
  if (!r) return null
  const usable = accounts.filter(a => !a.is_header)
  const byCode = usable.filter(a => norm(a.code) === r)
  if (byCode.length === 1) return byCode[0]
  if (byCode.length > 1) return null
  const byName = usable.filter(a => norm(a.name) === r || (a.name_en && norm(a.name_en) === r))
  return byName.length === 1 ? byName[0] : null
}
