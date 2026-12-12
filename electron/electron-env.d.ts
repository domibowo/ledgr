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
    // Parties (customers / vendors)
    listParties:       (companyId: string)                                       => Promise<unknown[]>
    upsertParty:       (row: unknown)                                            => Promise<{ ok: boolean; party: unknown }>
    setPartyActive:    (id: string, active: boolean)                             => Promise<{ ok: boolean }>
    deleteParty:       (id: string)                                              => Promise<{ ok: boolean }>
    listUnassignedLines: (companyId: string)                                     => Promise<unknown[]>
    suggestPartyAccount: (companyId: string, partyId: string, side: string)      => Promise<unknown>
    assignParty:       (lineIds: string[], partyId: string, dueDate?: string | null) => Promise<{ ok: boolean; count: number }>
    // Receivable / payable sub-ledger
    getAging:          (companyId: string, kind: string, asOf: string)           => Promise<unknown>
    getPartyCard:      (companyId: string, partyId: string, today: string)       => Promise<unknown>
    suggestAllocation: (creditLineId: string)                                    => Promise<{ originLineId: string; amount: number }[]>
    allocate:          (items: unknown[])                                        => Promise<{ ok: boolean; count: number }>
    unallocate:        (id: string)                                              => Promise<{ ok: boolean }>
    // Import repair
    getOrphanStatus:   (companyId: string)                                       => Promise<unknown>
    repairOrphans:     (companyId: string)                                       => Promise<{ ok: boolean; lines: number; entries: number }>
    // Recurring journals
    listRecurring:     (companyId: string, today: string)                        => Promise<unknown[]>
    recurringSummary:  (companyId: string, today: string)                        => Promise<{ ready: number; blocked: number }>
    upsertRecurring:   (tpl: unknown, lines: unknown[])                          => Promise<{ ok: boolean; id: string }>
    setRecurringActive: (id: string, active: boolean)                            => Promise<{ ok: boolean }>
    deleteRecurring:   (id: string)                                              => Promise<{ ok: boolean }>
    generateRecurring: (companyId: string, today: string, templateId?: string | null) => Promise<unknown>
    // Income-tax withholding
    listWithholdingTypes:  (companyId: string)                                   => Promise<unknown[]>
    upsertWithholdingType: (row: unknown)                                        => Promise<{ ok: boolean; id: string }>
    deleteWithholdingType: (id: string)                                          => Promise<{ ok: boolean }>
    listWithholdings:      (companyId: string, direction: string, masa?: string | null) => Promise<unknown[]>
    setWithholdingProof:   (id: string, proofNumber: string | null, proofDate: string | null) => Promise<{ ok: boolean }>
    withholdingSummary:    (companyId: string, direction: string, masa: string)  => Promise<unknown>
    exportWithholdingRecap: (companyId: string, direction: string, masa: string) => Promise<{ ok: boolean; filePath?: string }>
    exportWithholdingCoretax: (companyId: string, masa: string) => Promise<{ ok: boolean; filePath?: string; exported?: number; totalTax?: number; reason?: string; notes?: string[]; issues?: { recordId: string; label: string; problem: string }[] }>
    sptMasaUnifikasi:   (companyId: string, masa: string, today: string)         => Promise<unknown>
    recordUnifikasiDeposit: (companyId: string, masa: string, date: string, amount: number, bankAccountId: string, reference: string | null, today: string) => Promise<{ ok: boolean; entryId: string; entryNumber: string }>
    exportSptMasaUnifikasi: (companyId: string, masa: string, today: string)     => Promise<{ ok: boolean; filePath?: string }>
    // Demo data
    listEmployees:      (companyId: string)                                      => Promise<unknown[]>
    upsertEmployee:     (row: unknown)                                           => Promise<{ ok: boolean; id: string }>
    deleteEmployee:     (id: string)                                             => Promise<{ ok: boolean }>
    setPayrollProof:    (lineId: string, proofNumber: string | null, proofDate: string | null) => Promise<{ ok: boolean }>
    getPayrollSettings: (companyId: string)                                      => Promise<unknown>
    setPayrollSettings: (companyId: string, s: unknown)                          => Promise<{ ok: boolean }>
    computePayrollRun:  (companyId: string, masa: string, inputs?: unknown)      => Promise<unknown>
    savePayrollRun:     (companyId: string, masa: string, payDate: string | null, inputs: unknown) => Promise<{ ok: boolean; id: string }>
    listPayrollRuns:    (companyId: string)                                      => Promise<unknown[]>
    getPayrollRun:      (runId: string)                                          => Promise<unknown>
    deletePayrollRun:   (runId: string)                                          => Promise<{ ok: boolean }>
    postPayrollRun:     (runId: string)                                          => Promise<{ ok: boolean; entryId: string; entryNumber: string }>
    exportPayrollRun:   (runId: string)                                          => Promise<{ ok: boolean; filePath?: string }>
    exportPayrollBpmp:  (companyId: string, masa: string)                        => Promise<unknown>
    sptMasaPph21:       (companyId: string, masa: string, today: string)         => Promise<unknown>
    recordPph21Deposit: (companyId: string, masa: string, date: string, amount: number, bankAccountId: string | null, reference: string | null, today: string) => Promise<{ ok: boolean; entryId: string; entryNumber: string }>
    exportSptMasaPph21: (companyId: string, masa: string, today: string)         => Promise<{ ok: boolean; filePath?: string }>
    exportPayrollA1:    (companyId: string, year: number)                        => Promise<unknown>
    seedDemoCompany:   ()                                                        => Promise<unknown>
    // Attachments
    listAttachments:   (entryId: string)                                         => Promise<unknown[]>
    addAttachment:     (entryId: string, companyId: string)                      => Promise<{ ok: boolean; added?: string[]; rejected?: string[] }>
    removeAttachment:  (id: string)                                              => Promise<{ ok: boolean }>
    openAttachment:    (id: string)                                              => Promise<string>
    // Document reading
    readDocument:      ()                                                        => Promise<unknown>
    attachDocument:    (token: string, entryId: string, companyId: string)       => Promise<{ ok: boolean }>
    // Fixed Assets
    listFixedAssets:      (companyId: string)                                    => Promise<unknown[]>
    createFixedAsset:     (asset: unknown)                                       => Promise<{ ok: boolean; id?: string }>
    deleteFixedAsset:     (id: string)                                           => Promise<{ ok: boolean }>
    toggleFixedAsset:     (id: string, isActive: boolean)                        => Promise<{ ok: boolean }>
    generateDepreciation: (companyId: string, month: number, year: number)       => Promise<{ ok: boolean; generated: string[]; skipped: string[] }>
    disposeFixedAsset:    (id: string, input: unknown)                           => Promise<{ ok: boolean; entry_id: string; entry_number: string; bookValue: number; gainLoss: number }>
    cancelAssetDisposal:  (id: string)                                           => Promise<{ ok: boolean }>
    listInventoryItems:   (companyId: string)                                    => Promise<unknown[]>
    saveInventoryItem:    (input: unknown)                                       => Promise<{ ok: boolean; id: string }>
    deleteInventoryItem:  (id: string)                                           => Promise<{ ok: boolean }>
    moveInventory:        (input: unknown)                                       => Promise<unknown>
    inventoryHistory:     (itemId: string)                                       => Promise<unknown[]>
    cancelInventoryMove:  (movementId: string)                                   => Promise<{ ok: boolean }>
    inventoryReport:      (companyId: string, asOf: string)                      => Promise<unknown>
    listSalesInvoices:    (companyId: string)                                    => Promise<unknown[]>
    getSalesInvoice:      (id: string)                                           => Promise<unknown>
    saveSalesInvoice:     (input: unknown)                                       => Promise<{ ok: boolean; id: string }>
    deleteSalesInvoice:   (id: string)                                           => Promise<{ ok: boolean }>
    issueSalesInvoice:    (id: string)                                           => Promise<{ ok: boolean; number: string; entry_id: string; total: number }>
    cancelSalesIssue:     (id: string)                                           => Promise<{ ok: boolean }>
    paySalesInvoice:      (id: string, input: unknown)                           => Promise<{ ok: boolean; payment_id: string; entry_id: string; outstanding: number }>
    cancelSalesPayment:   (paymentId: string)                                    => Promise<{ ok: boolean }>
    printSalesInvoice:    (id: string)                                           => Promise<{ ok: boolean; path?: string; canceled?: boolean }>
    // Budgets
    listBudgetGrid:    (companyId: string, year: number)                         => Promise<unknown[]>
    saveBudgetGrid:    (companyId: string, year: number, rows: unknown[])        => Promise<{ ok: boolean }>
    getBudgetVariance: (companyId: string, month: number, year: number)          => Promise<unknown[]>
    // Bank Reconciliation
    listCashAccounts:    (companyId: string)                                     => Promise<unknown[]>
    importBankStatement: (companyId: string, accountId: string, lines: unknown[]) => Promise<{ ok: boolean; count: number }>
    autoMatchBank:       (companyId: string, accountId: string)                  => Promise<{ ok: boolean; matchedCount: number }>
    matchBankLine:       (statementLineId: string, journalLineId: string)        => Promise<{ ok: boolean }>
    unmatchBankLine:     (statementLineId: string)                               => Promise<{ ok: boolean }>
    deleteBankLine:      (id: string)                                            => Promise<{ ok: boolean }>
    clearBankStatement:  (companyId: string, accountId: string)                  => Promise<{ ok: boolean }>
    getBankReconSummary: (companyId: string, accountId: string, from: string, to: string) => Promise<unknown>
    // Periods (tutup buku)
    listPeriods:       (companyId: string)                                       => Promise<unknown[]>
    createPeriod:      (period: unknown)                                         => Promise<{ ok: boolean; id?: string }>
    deletePeriod:      (id: string)                                              => Promise<{ ok: boolean }>
    closePeriod:       (id: string)                                              => Promise<{ ok: boolean }>
    reopenPeriod:      (id: string)                                              => Promise<{ ok: boolean }>
    exportReport:      (companyId: string, reportType: string, periodLabel: string, month?: number, year?: number, format?: 'xlsx' | 'pdf') => Promise<{ ok: boolean; filePath?: string }>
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
    openHandbook:      (path: string)            => Promise<void>
    getAppVersion:     ()                        => Promise<string>
    isPackaged:        ()                        => Promise<boolean>
    onUpdateStatus:    (cb: (status: unknown) => void) => () => void
  }
}
