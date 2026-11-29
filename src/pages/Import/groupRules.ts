// An imported journal entry is the set of rows that share an entry number (or, without
// one, date + description) within one file. An entry can only be saved whole and balanced,
// so a problem in ONE row is a problem for the entry: importing just its good rows would
// leave a one-sided journal, which the server rightly refuses — and refuses for the entire
// import. Instead the whole entry is skipped, with the reason shown, and the import goes on
// with the next entry.

export const SIBLING_ISSUE = 'Baris lain pada jurnal ini bermasalah — jurnal dilewati'
export const UNBALANCED_ISSUE = 'Jurnal tidak seimbang (debit ≠ kredit) — dilewati'
const GROUP_ISSUES = new Set([SIBLING_ISSUE, UNBALANCED_ISSUE])

type Row = { sourceFile?: string; entry_number: string; date: string; description: string; debit: number; credit: number }
type State = 'new' | 'duplicate' | 'near' | 'warn'
export type Rule<R extends Row> = { row: R; state: State; issues: string[] }

// Must stay identical to the grouping used when the entries are built for import.
export const entryGroupKey = (r: Row) => `${r.sourceFile ?? ''}||${r.entry_number || `${r.date}__${r.description}`}`

const ownIssues = (issues: string[]) => issues.filter(i => !GROUP_ISSUES.has(i))

/**
 * Applies the entry-level rules to a full result list (pure; returns new objects only where
 * something changed) and undoes them again once the cause is gone — e.g. after the user fixes
 * the offending cell in the preview.
 */
export function applyGroupRules<R extends Row, T extends Rule<R>>(results: T[]): T[] {
  const groups = new Map<string, number[]>()
  results.forEach((r, i) => {
    const k = entryGroupKey(r.row)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(i)
  })

  const next = [...results]
  for (const idxs of groups.values()) {
    // Rows that have a problem of their own (not merely inherited from the entry).
    const hasOwnProblem = idxs.some(i => ownIssues(results[i].issues).length > 0)

    // Rows that would actually be imported: everything not skipped for its own reasons.
    const importable = idxs.filter(i => {
      const r = results[i]
      return ownIssues(r.issues).length === 0 && (r.state === 'new' || (r.state === 'warn' && r.issues.every(x => GROUP_ISSUES.has(x))))
    })
    const debit = importable.reduce((s, i) => s + results[i].row.debit, 0)
    const credit = importable.reduce((s, i) => s + results[i].row.credit, 0)
    const unbalanced = !hasOwnProblem && importable.length > 0 && Math.abs(debit - credit) > 0.01

    for (const i of importable) {
      const r = results[i]
      const reason = hasOwnProblem ? SIBLING_ISSUE : unbalanced ? UNBALANCED_ISSUE : null
      if (reason) {
        if (r.state !== 'warn' || r.issues[0] !== reason || r.issues.length !== 1) next[i] = { ...r, state: 'warn', issues: [reason] }
      } else if (r.state === 'warn') {
        next[i] = { ...r, state: 'new', issues: [] } // the cause is gone
      }
    }
  }
  return next
}
