import { ipcMain } from 'electron'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'

function monthRange(month: number, year: number): { from: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDay)}` }
}

type AccountRow = { id: string; code: string; name: string; type: string }

export function registerBudgetHandlers() {
  const db = () => getDb()

  // Budgets only apply to INCOME/EXPENSE accounts — that's what "revenue target"
  // and "expense budget" mean in practice; budgeting balance-sheet accounts
  // isn't something this app's users (small business owners) typically need.
  function budgetableAccounts(companyId: string): AccountRow[] {
    return db().prepare(`
      SELECT id, code, name, type FROM accounts
      WHERE company_id = ? AND type IN ('INCOME','EXPENSE') AND is_active = 1
      ORDER BY code
    `).all(companyId) as AccountRow[]
  }

  ipcMain.handle('budgets:list-grid', (_e, companyId: string, year: number) => {
    const accounts = budgetableAccounts(companyId)
    const budgetRows = db().prepare(`
      SELECT account_id, period_month, amount FROM budget_lines WHERE company_id = ? AND period_year = ?
    `).all(companyId, year) as { account_id: string; period_month: number; amount: number }[]
    const byKey = new Map(budgetRows.map(r => [`${r.account_id}-${r.period_month}`, r.amount]))

    return accounts.map(a => ({
      account_id: a.id, code: a.code, name: a.name, type: a.type,
      months: Array.from({ length: 12 }, (_, i) => byKey.get(`${a.id}-${i + 1}`) ?? 0),
    }))
  })

  ipcMain.handle('budgets:save-grid', (_e, companyId: string, year: number, rows: { account_id: string; months: number[] }[]) => {
    const now = new Date().toISOString()
    const upsert = db().prepare(`
      INSERT INTO budget_lines (id, company_id, account_id, period_month, period_year, amount, created_at, updated_at)
      VALUES (@id, @company_id, @account_id, @period_month, @period_year, @amount, @now, @now)
      ON CONFLICT(company_id, account_id, period_month, period_year)
      DO UPDATE SET amount = excluded.amount, updated_at = @now
    `)
    const tx = db().transaction(() => {
      for (const row of rows) {
        row.months.forEach((amount, i) => {
          upsert.run({ id: randomUUID(), company_id: companyId, account_id: row.account_id, period_month: i + 1, period_year: year, amount, now })
        })
      }
    })
    tx()
    return { ok: true }
  })

  ipcMain.handle('budgets:variance', (_e, companyId: string, month: number, year: number) => {
    const { from, to } = monthRange(month, year)
    const accounts = budgetableAccounts(companyId)

    const actualRows = db().prepare(`
      SELECT a.id,
        SUM(CASE WHEN jl.type = 'DEBIT'  THEN jl.amount ELSE 0 END) AS total_debit,
        SUM(CASE WHEN jl.type = 'CREDIT' THEN jl.amount ELSE 0 END) AS total_credit
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE je.company_id = ? AND je.date BETWEEN ? AND ? AND a.type IN ('INCOME','EXPENSE')
      GROUP BY a.id
    `).all(companyId, from, to) as { id: string; total_debit: number; total_credit: number }[]
    const actualMap = new Map(actualRows.map(r => [r.id, r]))

    const budgetRows = db().prepare(`
      SELECT account_id, amount FROM budget_lines WHERE company_id = ? AND period_month = ? AND period_year = ?
    `).all(companyId, month, year) as { account_id: string; amount: number }[]
    const budgetMap = new Map(budgetRows.map(r => [r.account_id, r.amount]))

    return accounts.map(a => {
      const r = actualMap.get(a.id)
      const actual = r ? (a.type === 'INCOME' ? r.total_credit - r.total_debit : r.total_debit - r.total_credit) : 0
      const budget = budgetMap.get(a.id) ?? 0
      return { code: a.code, name: a.name, type: a.type, budget, actual, variance: actual - budget }
    })
  })
}
