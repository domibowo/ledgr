/// <reference types="vite-plugin-electron/electron-env" />

declare namespace NodeJS {
  interface ProcessEnv {
    /**
     * The built directory structure
     *
     * ```tree
     * ├─┬─┬ dist
     * │ │ └── index.html
     * │ │
     * │ ├─┬ dist-electron
     * │ │ ├── main.js
     * │ │ └── preload.js
     * │
     * ```
     */
    APP_ROOT: string
    /** /dist/ or /public/ */
    VITE_PUBLIC: string
  }
}

// Used in Renderer process, expose in `preload.ts`
interface Window {
  ipcRenderer: import('electron').IpcRenderer
  db: {
    // Companies
    listCompanies:     ()                                                        => Promise<unknown[]>
    getCompany:        (id: string)                                              => Promise<unknown>
    upsertCompany:     (row: unknown)                                            => Promise<{ ok: boolean }>
    deleteCompany:     (id: string)                                              => Promise<{ ok: boolean }>
    // Accounts
    listAccounts:      (companyId: string)                                       => Promise<unknown[]>
    upsertAccount:     (row: unknown)                                            => Promise<{ ok: boolean }>
    deleteAccount:     (id: string)                                              => Promise<{ ok: boolean }>
    bulkAccounts:      (rows: unknown[])                                         => Promise<{ ok: boolean; count: number }>
    // Journal
    listJournal:       (companyId: string, filters?: unknown)                    => Promise<unknown[]>
    getEntry:          (id: string)                                              => Promise<unknown>
    upsertEntry:       (entry: unknown, lines: unknown[])                        => Promise<{ ok: boolean }>
    deleteEntry:       (id: string)                                              => Promise<{ ok: boolean }>
    bulkJournal:       (entries: unknown[], lines: unknown[])                    => Promise<{ ok: boolean; count: number }>
    getLedger:         (companyId: string, accountId: string, from?: string, to?: string) => Promise<unknown[]>
    exportJournal:     (companyId: string, filters?: unknown)                    => Promise<{ ok: boolean; filePath?: string }>
    dedupFingerprints: (companyId: string)                                       => Promise<unknown[]>
    postEntry:         (id: string)                                              => Promise<{ ok: boolean }>
    unpostEntry:       (id: string)                                              => Promise<{ ok: boolean }>
    getAuditLog:       (entryId: string)                                         => Promise<unknown[]>
    // Periods (tutup buku)
    listPeriods:       (companyId: string)                                       => Promise<unknown[]>
    createPeriod:      (period: unknown)                                         => Promise<{ ok: boolean; id?: string }>
    deletePeriod:      (id: string)                                              => Promise<{ ok: boolean }>
    closePeriod:       (id: string)                                              => Promise<{ ok: boolean }>
    reopenPeriod:      (id: string)                                              => Promise<{ ok: boolean }>
    exportReport:      (companyId: string, reportType: string, periodLabel: string, month?: number, year?: number) => Promise<{ ok: boolean; filePath?: string }>
    // Reports
    listReportHistory: (companyId: string)                                       => Promise<unknown[]>
    addReportHistory:  (row: unknown)                                            => Promise<{ ok: boolean }>
    getPL:             (companyId: string, from: string, to: string)             => Promise<unknown[]>
    getTrialBalance:   (companyId: string, from: string, to: string)             => Promise<unknown[]>
    getProfitLoss:     (companyId: string, month: number, year: number)          => Promise<unknown>
    getBalanceSheet:   (companyId: string, month: number, year: number)          => Promise<unknown>
    getTrialBalanceSummary: (companyId: string, month: number, year: number)     => Promise<unknown[]>
    getPpn:            (companyId: string, month: number, year: number)          => Promise<unknown>
    getCashFlow:       (companyId: string, month: number, year: number)          => Promise<unknown>
    // Dashboard
    getDashboardSummary: (companyId: string, range: string)                      => Promise<unknown>
    getDashboardChart:   (companyId: string, range: string)                      => Promise<unknown[]>
    getDashboardRecent:  (companyId: string, limit?: number)                     => Promise<unknown[]>
    // Backup / restore
    backupExport:  ()                       => Promise<{ ok: boolean; filePath?: string }>
    backupRestore: ()                       => Promise<{ ok: boolean; error?: string }>
    // Email / SMTP
    getEmailConfig:      ()                    => Promise<unknown | null>
    saveEmailConfig:     (config: unknown)      => Promise<{ ok: boolean }>
    clearEmailConfig:    ()                    => Promise<{ ok: boolean }>
    testEmailConnection: (config: unknown)      => Promise<{ ok: boolean; error?: string }>
    sendReportEmail:     (payload: unknown)     => Promise<{ ok: boolean; error?: string }>
    // Auto-update
    checkForUpdate:    ()                       => Promise<void>
    installUpdate:     ()                       => Promise<void>
    openReleasePage:   (url: string)             => Promise<void>
    getAppVersion:     ()                        => Promise<string>
    onUpdateStatus:    (cb: (status: unknown) => void) => () => void
  }
}
