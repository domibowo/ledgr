import { ipcMain } from 'electron'
import { getDb } from '../db'

type DateRange = 'month' | 'quarter' | 'year'

const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

function fmt(d: Date) {
  return d.toISOString().slice(0, 10)
}

function periodBounds(range: DateRange, ref = new Date()) {
  const y = ref.getFullYear()
  const m = ref.getMonth()

  if (range === 'month') {
    return {
      from: new Date(y, m, 1), to: new Date(y, m + 1, 0),
      prevFrom: new Date(y, m - 1, 1), prevTo: new Date(y, m, 0),
    }
  }
  if (range === 'quarter') {
    const q = Math.floor(m / 3)
    return {
      from: new Date(y, q * 3, 1), to: new Date(y, q * 3 + 3, 0),
      prevFrom: new Date(y, q * 3 - 3, 1), prevTo: new Date(y, q * 3, 0),
    }
  }
  return {
    from: new Date(y, 0, 1), to: new Date(y, 11, 31),
    prevFrom: new Date(y - 1, 0, 1), prevTo: new Date(y - 1, 11, 31),
  }
}

type LineRow = { date: string; acc_type: string; line_type: string; amount: number }

function fetchIncomeExpenseLines(db: ReturnType<typeof getDb>, companyId: string, from: string, to: string): LineRow[] {
  return db.prepare(`
    SELECT je.date as date, a.type as acc_type, jl.type as line_type, jl.amount as amount
    FROM journal_lines jl
    JOIN journal_entries je ON je.id = jl.entry_id
    JOIN accounts a ON a.id = jl.account_id
    WHERE je.company_id = ? AND je.date >= ? AND je.date <= ? AND a.type IN ('INCOME', 'EXPENSE')
  `).all(companyId, from, to) as LineRow[]
}

function sumIncomeExpense(rows: LineRow[]) {
  let income = 0
  let expense = 0
  for (const r of rows) {
    if (r.acc_type === 'INCOME') income += r.line_type === 'CREDIT' ? r.amount : -r.amount
    else expense += r.line_type === 'DEBIT' ? r.amount : -r.amount
  }
  return { income, expense }
}

function countTransactions(db: ReturnType<typeof getDb>, companyId: string, from: string, to: string) {
  return (db.prepare(
    'SELECT COUNT(*) as c FROM journal_entries WHERE company_id = ? AND date >= ? AND date <= ?'
  ).get(companyId, from, to) as { c: number }).c
}

// Percentage change vs. the prior equal-length period. `null` means "no
// baseline to compare against" (previous period had zero) rather than a
// misleading 0%/∞% figure.
function trendPct(curr: number, prev: number): number | null {
  if (prev === 0) return curr === 0 ? 0 : null
  return Math.round(((curr - prev) / Math.abs(prev)) * 100)
}

function buildBuckets(range: DateRange, from: Date) {
  if (range === 'month') {
    const y = from.getFullYear()
    const m = from.getMonth()
    const daysInMonth = new Date(y, m + 1, 0).getDate()
    const size = Math.ceil(daysInMonth / 4)
    const buckets: { label: string; from: string; to: string }[] = []
    for (let i = 0; i * size < daysInMonth; i++) {
      const startDay = i * size + 1
      const endDay = Math.min(daysInMonth, (i + 1) * size)
      buckets.push({
        label: `M${i + 1}`,
        from: fmt(new Date(y, m, startDay)),
        to: fmt(new Date(y, m, endDay)),
      })
    }
    return buckets
  }
  if (range === 'quarter') {
    const y = from.getFullYear()
    const startMonth = from.getMonth()
    return [0, 1, 2].map(i => {
      const m = startMonth + i
      return {
        label: MONTHS_ID[m],
        from: fmt(new Date(y, m, 1)),
        to: fmt(new Date(y, m + 1, 0)),
      }
    })
  }
  const y = from.getFullYear()
  return [0, 1, 2, 3].map(q => ({
    label: `Q${q + 1}`,
    from: fmt(new Date(y, q * 3, 1)),
    to: fmt(new Date(y, q * 3 + 3, 0)),
  }))
}

export function registerDashboardHandlers() {
  const db = () => getDb()

  ipcMain.handle('dashboard:summary', (_e, companyId: string, range: DateRange) => {
    const { from, to, prevFrom, prevTo } = periodBounds(range)
    const cur = sumIncomeExpense(fetchIncomeExpenseLines(db(), companyId, fmt(from), fmt(to)))
    const prev = sumIncomeExpense(fetchIncomeExpenseLines(db(), companyId, fmt(prevFrom), fmt(prevTo)))
    const curCount = countTransactions(db(), companyId, fmt(from), fmt(to))
    const prevCount = countTransactions(db(), companyId, fmt(prevFrom), fmt(prevTo))
    const netProfit = cur.income - cur.expense
    const prevNetProfit = prev.income - prev.expense

    return {
      income: cur.income,
      expense: cur.expense,
      netProfit,
      transactionCount: curCount,
      incomeTrend: trendPct(cur.income, prev.income),
      expenseTrend: trendPct(cur.expense, prev.expense),
      netProfitTrend: trendPct(netProfit, prevNetProfit),
      transactionTrend: trendPct(curCount, prevCount),
    }
  })

  ipcMain.handle('dashboard:chart', (_e, companyId: string, range: DateRange) => {
    const { from, to } = periodBounds(range)
    const rows = fetchIncomeExpenseLines(db(), companyId, fmt(from), fmt(to))
    const buckets = buildBuckets(range, from)
    const result = buckets.map(b => ({ label: b.label, pendapatan: 0, pengeluaran: 0 }))

    for (const r of rows) {
      const idx = buckets.findIndex(b => r.date >= b.from && r.date <= b.to)
      if (idx === -1) continue
      if (r.acc_type === 'INCOME') result[idx].pendapatan += r.line_type === 'CREDIT' ? r.amount : -r.amount
      else result[idx].pengeluaran += r.line_type === 'DEBIT' ? r.amount : -r.amount
    }
    return result
  })

  ipcMain.handle('dashboard:recent', (_e, companyId: string, limit = 5) => {
    return db().prepare(`
      SELECT je.id, je.date, je.description, je.entry_number, je.is_posted,
        (SELECT SUM(amount) FROM journal_lines WHERE entry_id = je.id AND type = 'DEBIT') as amount
      FROM journal_entries je
      WHERE je.company_id = ?
      ORDER BY je.date DESC, je.entry_number DESC
      LIMIT ?
    `).all(companyId, limit)
  })
}
