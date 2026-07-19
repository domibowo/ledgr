import type { Company } from '../types/company.types'
import type { Account } from '../types/account.types'
import type { JournalEntry, JournalLine } from '../types/transaction.types'

// Detect whether we're running inside Electron with the db bridge available.
const isElectron = typeof window !== 'undefined' && 'db' in window

function bridge() {
  if (!isElectron) throw new Error('db bridge not available (not running in Electron)')
  return window.db
}

// ── Companies ──────────────────────────────────────────────────────────────

export const companyDb = {
  list:   ()                  => bridge().listCompanies() as Promise<Company[]>,
  get:    (id: string)        => bridge().getCompany(id)  as Promise<Company | null>,
  upsert: (row: Company)      => bridge().upsertCompany(row),
  delete: (id: string)        => bridge().deleteCompany(id),
}

// ── Accounts ───────────────────────────────────────────────────────────────

export const accountDb = {
  list:       (companyId: string)   => bridge().listAccounts(companyId)   as Promise<Account[]>,
  upsert:     (row: Account)        => bridge().upsertAccount(row),
  delete:     (id: string)          => bridge().deleteAccount(id),
  bulkInsert: (rows: Account[])     => bridge().bulkAccounts(rows),
}

// ── Journal ────────────────────────────────────────────────────────────────

export type JournalFilters = { from?: string; to?: string; search?: string }

export type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'POST' | 'UNPOST'

export type AuditLogEntry = {
  id: string
  action: AuditAction
  snapshot_before: string | null
  snapshot_after: string | null
  created_at: string
}

export const journalDb = {
  list:   (companyId: string, filters?: JournalFilters) =>
            bridge().listJournal(companyId, filters) as Promise<JournalEntry[]>,
  get:    (id: string) =>
            bridge().getEntry(id) as Promise<(JournalEntry & { lines: JournalLine[] }) | null>,
  upsert: (entry: Omit<JournalEntry, 'lines'>, lines: Omit<JournalLine, 'account_name' | 'account_code'>[]) =>
            bridge().upsertEntry(entry, lines),
  delete: (id: string) =>
            bridge().deleteEntry(id),
  bulk:   (entries: Omit<JournalEntry, 'lines'>[], lines: Omit<JournalLine, 'account_name' | 'account_code'>[]) =>
            bridge().bulkJournal(entries, lines),
  ledger: (companyId: string, accountId: string, from?: string, to?: string) =>
            bridge().getLedger(companyId, accountId, from, to) as Promise<(JournalLine & {
              date: string; entry_number: string; entry_desc: string; reference?: string
            })[]>,
  exportExcel: (companyId: string, filters?: JournalFilters) =>
            bridge().exportJournal(companyId, filters) as Promise<{ ok: boolean; filePath?: string }>,
  dedupFingerprints: (companyId: string) =>
            bridge().dedupFingerprints(companyId) as Promise<{
              date: string; entry_number: string; description: string
              account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number
            }[]>,
  post:   (id: string) => bridge().postEntry(id) as Promise<{ ok: boolean }>,
  unpost: (id: string) => bridge().unpostEntry(id) as Promise<{ ok: boolean }>,
  auditLog: (entryId: string) => bridge().getAuditLog(entryId) as Promise<AuditLogEntry[]>,
}

// ── Periods (tutup buku) ─────────────────────────────────────────────────────

export type Period = {
  id: string; company_id: string; name: string
  start_date: string; end_date: string
  is_closed: number; closed_at: string | null; created_at: string
}

export type PeriodInput = { company_id: string; name: string; start_date: string; end_date: string }

export const periodDb = {
  list:   (companyId: string)  => bridge().listPeriods(companyId) as Promise<Period[]>,
  create: (period: PeriodInput) => bridge().createPeriod(period) as Promise<{ ok: boolean; id?: string }>,
  delete: (id: string)          => bridge().deletePeriod(id) as Promise<{ ok: boolean }>,
  close:  (id: string)          => bridge().closePeriod(id) as Promise<{ ok: boolean }>,
  reopen: (id: string)          => bridge().reopenPeriod(id) as Promise<{ ok: boolean }>,
}

// ── Reports ────────────────────────────────────────────────────────────────

export type ReportHistoryRow = {
  id: string; company_id: string; report_type: string; period_label: string
  file_name?: string; file_path?: string; generated_at: string; sent_to_email?: string
  period_month?: number; period_year?: number
}

export type ProfitLossData = {
  income: { code: string; name: string; amount: number }[]
  totalIncome: number
  expenses: { code: string; name: string; amount: number }[]
  totalExpenses: number
  netIncome: number
  pph: { amount: number; label: string | null }
}

export type BalanceSheetData = {
  currentAssets: { code: string; name: string; amount: number }[]
  totalCurrentAssets: number
  nonCurrentAssets: { code: string; name: string; amount: number }[]
  totalNonCurrentAssets: number
  totalAssets: number
  currentLiabilities: { code: string; name: string; amount: number }[]
  totalCurrentLiabilities: number
  nonCurrentLiabilities: { code: string; name: string; amount: number }[]
  totalNonCurrentLiabilities: number
  totalLiabilities: number
  equity: { code?: string; name: string; amount: number }[]
  totalEquity: number
  totalLiabilitiesEquity: number
}

export type TrialBalanceRow = { code: string; name: string; debit: number; credit: number }

export type PpnData = {
  keluaran: { code: string; name: string; amount: number }[]
  totalKeluaran: number
  masukan: { code: string; name: string; amount: number }[]
  totalMasukan: number
  kurangLebih: number
  hasAccountsTagged: boolean
}

export type CashFlowData = {
  hasCashAccounts: boolean
  netIncome: number
  otherActivities: number
  netChange: number
  openingBalance: number
  closingBalance: number
}

export const reportDb = {
  listHistory:  (companyId: string)                       => bridge().listReportHistory(companyId) as Promise<ReportHistoryRow[]>,
  addHistory:   (row: ReportHistoryRow)                   => bridge().addReportHistory(row),
  getPL:           (companyId: string, from: string, to: string) => bridge().getPL(companyId, from, to),
  getTrialBalance: (companyId: string, from: string, to: string) => bridge().getTrialBalance(companyId, from, to),
  getProfitLoss:   (companyId: string, month: number, year: number) => bridge().getProfitLoss(companyId, month, year) as Promise<ProfitLossData>,
  getBalanceSheet: (companyId: string, month: number, year: number) => bridge().getBalanceSheet(companyId, month, year) as Promise<BalanceSheetData>,
  getTrialBalanceSummary: (companyId: string, month: number, year: number) => bridge().getTrialBalanceSummary(companyId, month, year) as Promise<TrialBalanceRow[]>,
  getPpn: (companyId: string, month: number, year: number) => bridge().getPpn(companyId, month, year) as Promise<PpnData>,
  getCashFlow: (companyId: string, month: number, year: number) => bridge().getCashFlow(companyId, month, year) as Promise<CashFlowData>,
  exportReport:    (companyId: string, reportType: string, periodLabel: string, month?: number, year?: number) =>
                     bridge().exportReport(companyId, reportType, periodLabel, month, year) as Promise<{ ok: boolean; filePath?: string }>,
}

// ── Dashboard ──────────────────────────────────────────────────────────────

export type DashboardRange = 'month' | 'quarter' | 'year'

export type DashboardSummary = {
  income: number
  expense: number
  netProfit: number
  transactionCount: number
  incomeTrend: number | null
  expenseTrend: number | null
  netProfitTrend: number | null
  transactionTrend: number | null
}

export type DashboardChartBucket = { label: string; pendapatan: number; pengeluaran: number }

export type DashboardRecentEntry = {
  id: string; date: string; description: string; entry_number: string
  is_posted: number; amount: number | null
}

export const dashboardDb = {
  getSummary: (companyId: string, range: DashboardRange) =>
    bridge().getDashboardSummary(companyId, range) as Promise<DashboardSummary>,
  getChart: (companyId: string, range: DashboardRange) =>
    bridge().getDashboardChart(companyId, range) as Promise<DashboardChartBucket[]>,
  getRecent: (companyId: string, limit?: number) =>
    bridge().getDashboardRecent(companyId, limit) as Promise<DashboardRecentEntry[]>,
}

// ── Backup / restore ───────────────────────────────────────────────────────

export const backupDb = {
  export: () => bridge().backupExport() as Promise<{ ok: boolean; filePath?: string }>,
  restore: () => bridge().backupRestore() as Promise<{ ok: boolean; error?: string }>,
}

// ── Email / SMTP ───────────────────────────────────────────────────────────

export type EmailProvider = 'gmail' | 'outlook' | 'yahoo' | 'custom'

// Password is never included here — only whether one is already stored.
export type EmailConfigPublic = {
  provider: EmailProvider
  host: string
  port: number
  secure: boolean
  user: string
  from_name: string
  from_email: string
  hasPassword: boolean
}

export type EmailConfigInput = {
  provider: EmailProvider
  host: string
  port: number
  secure: boolean
  user: string
  password: string // '' = keep the currently stored password
  from_name: string
  from_email: string
}

export const emailDb = {
  getConfig:  ()                              => bridge().getEmailConfig() as Promise<EmailConfigPublic | null>,
  saveConfig: (config: EmailConfigInput)       => bridge().saveEmailConfig(config) as Promise<{ ok: boolean }>,
  clearConfig: ()                              => bridge().clearEmailConfig() as Promise<{ ok: boolean }>,
  testConnection: (config: EmailConfigInput)   => bridge().testEmailConnection(config) as Promise<{ ok: boolean; error?: string }>,
  send: (payload: {
    to: string[]; cc?: string[]; subject: string; body: string
    attachmentPaths: string[]; reportHistoryIds?: string[]
  }) => bridge().sendReportEmail(payload) as Promise<{ ok: boolean; error?: string }>,
}

// ── Auto-update ────────────────────────────────────────────────────────────

export type UpdateStatus =
  | { state: 'checking' }
  | { state: 'not-available' }
  | { state: 'available'; version: string; manual: true; releaseUrl: string }
  | { state: 'downloading'; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }

export const updateDb = {
  check:          ()               => bridge().checkForUpdate(),
  install:        ()               => bridge().installUpdate(),
  openReleasePage: (url: string)   => bridge().openReleasePage(url),
  getAppVersion:  ()               => bridge().getAppVersion(),
  onStatus:       (cb: (status: UpdateStatus) => void) => bridge().onUpdateStatus(cb as (s: unknown) => void),
}
