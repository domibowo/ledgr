import { ipcMain } from 'electron'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'

type Db = ReturnType<typeof getDb>

export function registerBankReconciliationHandlers() {
  const db = () => getDb()

  ipcMain.handle('bank-recon:cash-accounts', (_e, companyId: string) => {
    return db().prepare(`
      SELECT id, code, name FROM accounts WHERE company_id = ? AND sub_type = 'CASH_BANK' AND is_active = 1 ORDER BY code
    `).all(companyId)
  })

  ipcMain.handle('bank-recon:import', (_e, companyId: string, accountId: string, lines: { date: string; description: string; amount: number }[]) => {
    const now = new Date().toISOString()
    const stmt = db().prepare(`
      INSERT INTO bank_statement_lines (id, company_id, account_id, date, description, amount, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    const tx = db().transaction(() => {
      for (const l of lines) stmt.run(randomUUID(), companyId, accountId, l.date, l.description, l.amount, now)
    })
    tx()
    return { ok: true, count: lines.length }
  })

  // Exact-match auto-reconciliation: a statement line pairs with a journal line
  // on the same account when the date matches and the signed amount matches
  // (DEBIT = money in = positive, CREDIT = money out = negative). Anything left
  // over needs a human to look at it — that discrepancy list is the actual
  // point of reconciliation, not something to paper over with fuzzy matching.
  ipcMain.handle('bank-recon:auto-match', (_e, companyId: string, accountId: string) => {
    const unmatchedStatement = db().prepare(`
      SELECT id, date, amount FROM bank_statement_lines WHERE company_id = ? AND account_id = ? AND matched_line_id IS NULL
    `).all(companyId, accountId) as { id: string; date: string; amount: number }[]

    const journalLines = db().prepare(`
      SELECT jl.id, je.date, jl.type, jl.amount
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE jl.account_id = ? AND je.company_id = ?
        AND jl.id NOT IN (SELECT matched_line_id FROM bank_statement_lines WHERE matched_line_id IS NOT NULL)
    `).all(accountId, companyId) as { id: string; date: string; type: string; amount: number }[]

    const usedJournalIds = new Set<string>()
    let matchedCount = 0
    const updateStmt = db().prepare('UPDATE bank_statement_lines SET matched_line_id = ? WHERE id = ?')

    for (const stLine of unmatchedStatement) {
      const candidate = journalLines.find(jl => {
        if (usedJournalIds.has(jl.id)) return false
        const signed = jl.type === 'DEBIT' ? jl.amount : -jl.amount
        return jl.date === stLine.date && Math.abs(signed - stLine.amount) < 0.01
      })
      if (candidate) {
        updateStmt.run(candidate.id, stLine.id)
        usedJournalIds.add(candidate.id)
        matchedCount++
      }
    }
    return { ok: true, matchedCount }
  })

  ipcMain.handle('bank-recon:match', (_e, statementLineId: string, journalLineId: string) => {
    db().prepare('UPDATE bank_statement_lines SET matched_line_id = ? WHERE id = ?').run(journalLineId, statementLineId)
    return { ok: true }
  })

  ipcMain.handle('bank-recon:unmatch', (_e, statementLineId: string) => {
    db().prepare('UPDATE bank_statement_lines SET matched_line_id = NULL WHERE id = ?').run(statementLineId)
    return { ok: true }
  })

  ipcMain.handle('bank-recon:delete-line', (_e, id: string) => {
    db().prepare('DELETE FROM bank_statement_lines WHERE id = ?').run(id)
    return { ok: true }
  })

  ipcMain.handle('bank-recon:clear', (_e, companyId: string, accountId: string) => {
    db().prepare('DELETE FROM bank_statement_lines WHERE company_id = ? AND account_id = ?').run(companyId, accountId)
    return { ok: true }
  })

  ipcMain.handle('bank-recon:summary', (_e, companyId: string, accountId: string, from: string, to: string) => {
    return summarize(db(), companyId, accountId, from, to)
  })
}

function summarize(db: Db, companyId: string, accountId: string, from: string, to: string) {
  const statementLines = db.prepare(`
    SELECT id, date, description, amount, matched_line_id
    FROM bank_statement_lines WHERE company_id = ? AND account_id = ? AND date BETWEEN ? AND ? ORDER BY date
  `).all(companyId, accountId, from, to) as { id: string; date: string; description: string; amount: number; matched_line_id: string | null }[]

  const journalLines = db.prepare(`
    SELECT jl.id, je.date, je.description AS entry_desc, jl.type, jl.amount
    FROM journal_lines jl
    JOIN journal_entries je ON je.id = jl.entry_id
    WHERE jl.account_id = ? AND je.company_id = ? AND je.date BETWEEN ? AND ?
    ORDER BY je.date
  `).all(accountId, companyId, from, to) as { id: string; date: string; entry_desc: string; type: string; amount: number }[]

  const matchedJournalIds = new Set(statementLines.filter(s => s.matched_line_id).map(s => s.matched_line_id))

  return {
    totalStatement: statementLines.length,
    matched: statementLines.filter(s => s.matched_line_id).length,
    unmatchedStatement: statementLines.filter(s => !s.matched_line_id),
    unmatchedJournal: journalLines.filter(jl => !matchedJournalIds.has(jl.id)),
  }
}
