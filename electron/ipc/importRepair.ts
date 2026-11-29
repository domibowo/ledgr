import { ipcMain } from 'electron'
import { getDb } from '../db'
import { snapshotEntry, logAudit } from './journal'
import { resolveAccountRef } from '../accountRef'
import { findLockingPeriod } from './periods'

type Db = ReturnType<typeof getDb>
type Orphan = { id: string; entry_id: string; account_id: string; entry_number: string; date: string }

// Lines whose account_id is not an account of this company — what Excel imports before the
// fix left behind (raw code/name text). They join to no account, so reports never see them.
function findOrphans(db: Db, companyId: string): Orphan[] {
  return db.prepare(`
    SELECT jl.id, jl.entry_id, jl.account_id, je.entry_number, je.date
    FROM journal_lines jl
    JOIN journal_entries je ON je.id = jl.entry_id
    WHERE je.company_id = ?
      AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = jl.account_id AND a.company_id = je.company_id)
  `).all(companyId) as Orphan[]
}

function plan(db: Db, companyId: string) {
  const accounts = db.prepare('SELECT id, code, name, name_en, is_header FROM accounts WHERE company_id = ?')
    .all(companyId) as { id: string; code: string; name: string; name_en: string | null; is_header: number }[]
  const orphans = findOrphans(db, companyId)
  const fixes: { orphan: Orphan; accountId: string }[] = []
  const locked: Orphan[] = []
  const unresolved = new Map<string, number>()
  for (const o of orphans) {
    const acc = resolveAccountRef(accounts, o.account_id)
    if (!acc) { unresolved.set(o.account_id, (unresolved.get(o.account_id) ?? 0) + 1); continue }
    // Linking a line changes what the reports show for its date. Closed periods stay
    // closed, like for any other edit of a journal entry: reopen the period first.
    if (findLockingPeriod(db, companyId, o.date)) locked.push(o)
    else fixes.push({ orphan: o, accountId: acc.id })
  }
  return { orphans, fixes, locked, unresolved }
}

export function registerImportRepairHandlers() {
  const db = () => getDb()

  ipcMain.handle('import:orphan-status', (_e, companyId: string) => {
    const { orphans, fixes, locked, unresolved } = plan(db(), companyId)
    return {
      total: orphans.length,
      fixable: fixes.length,
      locked: locked.length,
      unresolved: [...unresolved].slice(0, 10).map(([ref, lines]) => ({ ref, lines })),
    }
  })

  // Only exact, unambiguous matches are changed (see resolveAccountRef), and never in a
  // closed period. Every touched entry gets an UPDATE row in the audit log with
  // before/after snapshots.
  ipcMain.handle('import:orphan-repair', (_e, companyId: string) => {
    const { fixes, locked } = plan(db(), companyId)
    const upd = db().prepare('UPDATE journal_lines SET account_id = ? WHERE id = ?')
    const run = db().transaction(() => {
      const before = new Map<string, { number: string; snap: unknown }>()
      for (const f of fixes) {
        if (!before.has(f.orphan.entry_id)) before.set(f.orphan.entry_id, { number: f.orphan.entry_number, snap: snapshotEntry(db(), f.orphan.entry_id) })
        upd.run(f.accountId, f.orphan.id)
      }
      for (const [entryId, b] of before) {
        logAudit(db(), { companyId, entityId: entryId, entryNumber: b.number, action: 'UPDATE', before: b.snap, after: snapshotEntry(db(), entryId) })
      }
      return before.size
    })
    const entries = run()
    return { ok: true, lines: fixes.length, entries, skippedLocked: locked.length }
  })
}
