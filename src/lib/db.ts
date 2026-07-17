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

export const reportDb = {
  listHistory:  (companyId: string)                       => bridge().listReportHistory(companyId) as Promise<ReportHistoryRow[]>,
  addHistory:   (row: ReportHistoryRow)                   => bridge().addReportHistory(row),
  getPL:           (companyId: string, from: string, to: string) => bridge().getPL(companyId, from, to),
  getTrialBalance: (companyId: string, from: string, to: string) => bridge().getTrialBalance(companyId, from, to),
  getProfitLoss:   (companyId: string, month: number, year: number) => bridge().getProfitLoss(companyId, month, year) as Promise<ProfitLossData>,
  getBalanceSheet: (companyId: string, month: number, year: number) => bridge().getBalanceSheet(companyId, month, year) as Promise<BalanceSheetData>,
  getTrialBalanceSummary: (companyId: string, month: number, year: number) => bridge().getTrialBalanceSummary(companyId, month, year) as Promise<TrialBalanceRow[]>,
  exportReport:    (companyId: string, reportType: string, periodLabel: string, month?: number, year?: number) =>
                     bridge().exportReport(companyId, reportType, periodLabel, month, year) as Promise<{ ok: boolean; filePath?: string }>,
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
