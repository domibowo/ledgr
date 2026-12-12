// The typed `window.db` object: one thin method per IPC channel. Shared by the desktop preload script and the
// web edition's page script, so both expose exactly the same API to the renderer.
export type IpcLike = {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown
  off(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown
}

export function createDbBridge(ipcRenderer: IpcLike) {
  return {
    // Companies
    listCompanies:  ()                                          => ipcRenderer.invoke('companies:list'),
    getCompany:     (id: string)                               => ipcRenderer.invoke('companies:get', id),
    upsertCompany:  (row: unknown)                             => ipcRenderer.invoke('companies:upsert', row),
    deleteCompany:  (id: string)                               => ipcRenderer.invoke('companies:delete', id),

    // Accounts
    listAccounts:   (companyId: string)                        => ipcRenderer.invoke('accounts:list', companyId),
    upsertAccount:  (row: unknown)                             => ipcRenderer.invoke('accounts:upsert', row),
    deleteAccount:  (id: string)                               => ipcRenderer.invoke('accounts:delete', id),
    bulkAccounts:   (rows: unknown[])                          => ipcRenderer.invoke('accounts:bulk-insert', rows),

    // Journal
    listJournal:    (companyId: string, filters?: unknown)     => ipcRenderer.invoke('journal:list', companyId, filters),
    getEntry:       (id: string)                               => ipcRenderer.invoke('journal:get', id),
    upsertEntry:    (entry: unknown, lines: unknown[])         => ipcRenderer.invoke('journal:upsert', entry, lines),
    deleteEntry:    (id: string)                               => ipcRenderer.invoke('journal:delete', id),
    bulkJournal:    (entries: unknown[], lines: unknown[])     => ipcRenderer.invoke('journal:bulk-insert', entries, lines),
    getLedger:      (companyId: string, accountId: string, from?: string, to?: string) =>
                      ipcRenderer.invoke('journal:ledger', companyId, accountId, from, to),
    exportJournal:  (companyId: string, filters?: unknown) =>
                      ipcRenderer.invoke('journal:export-excel', companyId, filters),
    dedupFingerprints: (companyId: string) =>
                      ipcRenderer.invoke('journal:dedup-fingerprints', companyId),
    postEntry:      (id: string)                               => ipcRenderer.invoke('journal:post', id),
    unpostEntry:    (id: string)                                => ipcRenderer.invoke('journal:unpost', id),
    getAuditLog:    (entryId: string)                           => ipcRenderer.invoke('journal:audit-log', entryId),

    // Attachments
    listAttachments:  (entryId: string)                        => ipcRenderer.invoke('attachments:list', entryId),
    addAttachment:    (entryId: string, companyId: string)      => ipcRenderer.invoke('attachments:add', entryId, companyId),
    removeAttachment: (id: string)                              => ipcRenderer.invoke('attachments:remove', id),
    openAttachment:   (id: string)                              => ipcRenderer.invoke('attachments:open', id),

    // Customers / vendors (receivable & payable sub-ledger)
    listParties:      (companyId: string)                        => ipcRenderer.invoke('parties:list', companyId),
    upsertParty:      (row: unknown)                             => ipcRenderer.invoke('parties:upsert', row),
    setPartyActive:   (id: string, active: boolean)              => ipcRenderer.invoke('parties:set-active', id, active),
    deleteParty:      (id: string)                               => ipcRenderer.invoke('parties:delete', id),
    listUnassignedLines: (companyId: string)                     => ipcRenderer.invoke('parties:unassigned', companyId),
    suggestPartyAccount: (companyId: string, partyId: string, side: string) =>
                        ipcRenderer.invoke('parties:suggest-account', companyId, partyId, side),
    assignParty:      (lineIds: string[], partyId: string, dueDate?: string | null) =>
                        ipcRenderer.invoke('parties:assign', lineIds, partyId, dueDate),

    // Receivable / payable sub-ledger
    getAging:         (companyId: string, kind: string, asOf: string) => ipcRenderer.invoke('subledger:aging', companyId, kind, asOf),
    getPartyCard:     (companyId: string, partyId: string, today: string) =>
                        ipcRenderer.invoke('subledger:party-card', companyId, partyId, today),
    suggestAllocation: (creditLineId: string)                    => ipcRenderer.invoke('subledger:suggest', creditLineId),
    allocate:         (items: unknown[])                         => ipcRenderer.invoke('subledger:allocate', items),
    unallocate:       (id: string)                               => ipcRenderer.invoke('subledger:unallocate', id),

    // Repair of journal lines left unlinked by older Excel imports
    getOrphanStatus:  (companyId: string) => ipcRenderer.invoke('import:orphan-status', companyId),
    repairOrphans:    (companyId: string) => ipcRenderer.invoke('import:orphan-repair', companyId),

    // Recurring journals
    listRecurring:    (companyId: string, today: string)         => ipcRenderer.invoke('recurring:list', companyId, today),
    recurringSummary: (companyId: string, today: string)         => ipcRenderer.invoke('recurring:summary', companyId, today),
    upsertRecurring:  (tpl: unknown, lines: unknown[])           => ipcRenderer.invoke('recurring:upsert', tpl, lines),
    setRecurringActive: (id: string, active: boolean)            => ipcRenderer.invoke('recurring:set-active', id, active),
    deleteRecurring:  (id: string)                               => ipcRenderer.invoke('recurring:delete', id),
    generateRecurring: (companyId: string, today: string, templateId?: string | null) =>
                        ipcRenderer.invoke('recurring:generate', companyId, today, templateId),

    // Income-tax withholding (PPh 23 / 4(2))
    listWithholdingTypes: (companyId: string)                    => ipcRenderer.invoke('withholding:types', companyId),
    upsertWithholdingType: (row: unknown)                        => ipcRenderer.invoke('withholding:type-upsert', row),
    deleteWithholdingType: (id: string)                          => ipcRenderer.invoke('withholding:type-delete', id),
    listWithholdings: (companyId: string, direction: string, masa?: string | null) =>
                        ipcRenderer.invoke('withholding:list', companyId, direction, masa),
    setWithholdingProof: (id: string, proofNumber: string | null, proofDate: string | null) =>
                        ipcRenderer.invoke('withholding:set-proof', id, proofNumber, proofDate),
    withholdingSummary: (companyId: string, direction: string, masa: string) =>
                        ipcRenderer.invoke('withholding:summary', companyId, direction, masa),
    exportWithholdingRecap: (companyId: string, direction: string, masa: string) =>
                        ipcRenderer.invoke('withholding:export-recap', companyId, direction, masa),
    exportWithholdingCoretax: (companyId: string, masa: string) =>
                        ipcRenderer.invoke('withholding:export-coretax', companyId, masa),
    sptMasaUnifikasi:   (companyId: string, masa: string, today: string) => ipcRenderer.invoke('unifikasi:spt-masa', companyId, masa, today),
    recordUnifikasiDeposit: (companyId: string, masa: string, date: string, amount: number, bankAccountId: string, reference: string | null, today: string) => ipcRenderer.invoke('unifikasi:record-deposit', companyId, masa, date, amount, bankAccountId, reference, today),
    exportSptMasaUnifikasi: (companyId: string, masa: string, today: string) => ipcRenderer.invoke('unifikasi:export-spt', companyId, masa, today),

    // Payroll (PPh 21)
    listEmployees:      (companyId: string)                   => ipcRenderer.invoke('payroll:employees', companyId),
    upsertEmployee:     (row: unknown)                        => ipcRenderer.invoke('payroll:employee-upsert', row),
    deleteEmployee:     (id: string)                          => ipcRenderer.invoke('payroll:employee-delete', id),
    setPayrollProof:    (lineId: string, proofNumber: string | null, proofDate: string | null) => ipcRenderer.invoke('payroll:set-proof', lineId, proofNumber, proofDate),
    getPayrollSettings: (companyId: string)                   => ipcRenderer.invoke('payroll:settings-get', companyId),
    setPayrollSettings: (companyId: string, s: unknown)       => ipcRenderer.invoke('payroll:settings-set', companyId, s),
    computePayrollRun:  (companyId: string, masa: string, inputs?: unknown) => ipcRenderer.invoke('payroll:run-compute', companyId, masa, inputs),
    savePayrollRun:     (companyId: string, masa: string, payDate: string | null, inputs: unknown) => ipcRenderer.invoke('payroll:run-save', companyId, masa, payDate, inputs),
    listPayrollRuns:    (companyId: string)                   => ipcRenderer.invoke('payroll:runs', companyId),
    getPayrollRun:      (runId: string)                       => ipcRenderer.invoke('payroll:run-get', runId),
    deletePayrollRun:   (runId: string)                       => ipcRenderer.invoke('payroll:run-delete', runId),
    postPayrollRun:     (runId: string)                       => ipcRenderer.invoke('payroll:run-post', runId),
    exportPayrollRun:   (runId: string)                       => ipcRenderer.invoke('payroll:export-run', runId),
    exportPayrollBpmp:  (companyId: string, masa: string)     => ipcRenderer.invoke('payroll:export-bpmp', companyId, masa),
    sptMasaPph21:       (companyId: string, masa: string, today: string) => ipcRenderer.invoke('payroll:spt-masa', companyId, masa, today),
    recordPph21Deposit: (companyId: string, masa: string, date: string, amount: number, bankAccountId: string | null, reference: string | null, today: string) => ipcRenderer.invoke('payroll:record-deposit', companyId, masa, date, amount, bankAccountId, reference, today),
    exportSptMasaPph21: (companyId: string, masa: string, today: string) => ipcRenderer.invoke('payroll:export-spt', companyId, masa, today),
    exportPayrollA1:    (companyId: string, year: number)     => ipcRenderer.invoke('payroll:export-a1', companyId, year),

    // Demo data
    seedDemoCompany:  ()                                         => ipcRenderer.invoke('demo:seed'),

    // Document reading (local PDF text extraction)
    readDocument:     ()                                         => ipcRenderer.invoke('documents:read'),
    attachDocument:   (token: string, entryId: string, companyId: string) =>
                        ipcRenderer.invoke('documents:attach', token, entryId, companyId),

    // Fixed Assets
    listFixedAssets:    (companyId: string)                     => ipcRenderer.invoke('fixed-assets:list', companyId),
    createFixedAsset:   (asset: unknown)                        => ipcRenderer.invoke('fixed-assets:create', asset),
    deleteFixedAsset:   (id: string)                             => ipcRenderer.invoke('fixed-assets:delete', id),
    toggleFixedAsset:   (id: string, isActive: boolean)          => ipcRenderer.invoke('fixed-assets:toggle-active', id, isActive),
    generateDepreciation: (companyId: string, month: number, year: number) =>
                            ipcRenderer.invoke('fixed-assets:generate-depreciation', companyId, month, year),
    disposeFixedAsset:  (id: string, input: unknown)             => ipcRenderer.invoke('fixed-assets:dispose', id, input),
    cancelAssetDisposal: (id: string)                            => ipcRenderer.invoke('fixed-assets:cancel-disposal', id),

    // Inventory (persediaan)
    listInventoryItems:  (companyId: string)                     => ipcRenderer.invoke('inventory:items', companyId),
    saveInventoryItem:   (input: unknown)                        => ipcRenderer.invoke('inventory:item-save', input),
    deleteInventoryItem: (id: string)                            => ipcRenderer.invoke('inventory:item-delete', id),
    moveInventory:       (input: unknown)                        => ipcRenderer.invoke('inventory:move', input),
    inventoryHistory:    (itemId: string)                        => ipcRenderer.invoke('inventory:history', itemId),
    cancelInventoryMove: (movementId: string)                    => ipcRenderer.invoke('inventory:cancel-last', movementId),
    inventoryReport:     (companyId: string, asOf: string)       => ipcRenderer.invoke('inventory:report', companyId, asOf),
    listSalesInvoices:   (companyId: string)                     => ipcRenderer.invoke('sales:list', companyId),
    getSalesInvoice:     (id: string)                            => ipcRenderer.invoke('sales:get', id),
    saveSalesInvoice:    (input: unknown)                        => ipcRenderer.invoke('sales:save', input),
    deleteSalesInvoice:  (id: string)                            => ipcRenderer.invoke('sales:delete', id),
    issueSalesInvoice:   (id: string)                            => ipcRenderer.invoke('sales:issue', id),
    cancelSalesIssue:    (id: string)                            => ipcRenderer.invoke('sales:cancel-issue', id),
    paySalesInvoice:     (id: string, input: unknown)            => ipcRenderer.invoke('sales:pay', id, input),
    cancelSalesPayment:  (paymentId: string)                     => ipcRenderer.invoke('sales:cancel-payment', paymentId),
    printSalesInvoice:   (id: string)                            => ipcRenderer.invoke('sales:print', id),

    // Budgets
    listBudgetGrid: (companyId: string, year: number)            => ipcRenderer.invoke('budgets:list-grid', companyId, year),
    saveBudgetGrid: (companyId: string, year: number, rows: unknown[]) => ipcRenderer.invoke('budgets:save-grid', companyId, year, rows),
    getBudgetVariance: (companyId: string, month: number, year: number) => ipcRenderer.invoke('budgets:variance', companyId, month, year),

    // Bank Reconciliation
    listCashAccounts:   (companyId: string)                     => ipcRenderer.invoke('bank-recon:cash-accounts', companyId),
    importBankStatement: (companyId: string, accountId: string, lines: unknown[]) =>
                            ipcRenderer.invoke('bank-recon:import', companyId, accountId, lines),
    autoMatchBank:      (companyId: string, accountId: string)  => ipcRenderer.invoke('bank-recon:auto-match', companyId, accountId),
    matchBankLine:      (statementLineId: string, journalLineId: string) => ipcRenderer.invoke('bank-recon:match', statementLineId, journalLineId),
    unmatchBankLine:    (statementLineId: string)                => ipcRenderer.invoke('bank-recon:unmatch', statementLineId),
    deleteBankLine:     (id: string)                             => ipcRenderer.invoke('bank-recon:delete-line', id),
    clearBankStatement: (companyId: string, accountId: string)   => ipcRenderer.invoke('bank-recon:clear', companyId, accountId),
    getBankReconSummary: (companyId: string, accountId: string, from: string, to: string) =>
                            ipcRenderer.invoke('bank-recon:summary', companyId, accountId, from, to),

    // Periods (tutup buku)
    listPeriods:    (companyId: string)                        => ipcRenderer.invoke('periods:list', companyId),
    createPeriod:   (period: unknown)                           => ipcRenderer.invoke('periods:create', period),
    deletePeriod:   (id: string)                                => ipcRenderer.invoke('periods:delete', id),
    closePeriod:    (id: string)                                => ipcRenderer.invoke('periods:close', id),
    reopenPeriod:   (id: string)                                => ipcRenderer.invoke('periods:reopen', id),

    // Reports
    exportReport:   (companyId: string, reportType: string, periodLabel: string, month?: number, year?: number, format?: 'xlsx' | 'pdf') =>
                      ipcRenderer.invoke('reports:export', companyId, reportType, periodLabel, month, year, format),
    listReportHistory: (companyId: string)                     => ipcRenderer.invoke('reports:history-list', companyId),
    addReportHistory:  (row: unknown)                          => ipcRenderer.invoke('reports:history-add', row),
    getPL:             (companyId: string, from: string, to: string) => ipcRenderer.invoke('reports:pl', companyId, from, to),
    getTrialBalance:   (companyId: string, from: string, to: string) => ipcRenderer.invoke('reports:trial-balance', companyId, from, to),
    getProfitLoss:     (companyId: string, month: number, year: number) => ipcRenderer.invoke('reports:profit-loss', companyId, month, year),
    getBalanceSheet:   (companyId: string, month: number, year: number) => ipcRenderer.invoke('reports:balance-sheet', companyId, month, year),
    getTrialBalanceSummary: (companyId: string, month: number, year: number) => ipcRenderer.invoke('reports:trial-balance-summary', companyId, month, year),
    getPpn:            (companyId: string, month: number, year: number) => ipcRenderer.invoke('reports:ppn', companyId, month, year),
    getCashFlow:       (companyId: string, month: number, year: number) => ipcRenderer.invoke('reports:cash-flow', companyId, month, year),

    // Dashboard
    getDashboardSummary: (companyId: string, range: string) => ipcRenderer.invoke('dashboard:summary', companyId, range),
    getDashboardChart:   (companyId: string, range: string) => ipcRenderer.invoke('dashboard:chart', companyId, range),
    getDashboardRecent:  (companyId: string, limit?: number) => ipcRenderer.invoke('dashboard:recent', companyId, limit),

    // Backup / restore
    backupExport:  ()                          => ipcRenderer.invoke('backup:export'),
    backupRestore: ()                          => ipcRenderer.invoke('backup:restore'),

    // Email / SMTP
    getEmailConfig:      ()                    => ipcRenderer.invoke('email:get-config'),
    saveEmailConfig:     (config: unknown)      => ipcRenderer.invoke('email:save-config', config),
    clearEmailConfig:    ()                    => ipcRenderer.invoke('email:clear-config'),
    testEmailConnection: (config: unknown)      => ipcRenderer.invoke('email:test-connection', config),
    sendReportEmail:     (payload: unknown)     => ipcRenderer.invoke('email:send', payload),

    // Auto-update
    checkForUpdate:    ()                      => ipcRenderer.invoke('update:check'),
    installUpdate:     ()                      => ipcRenderer.invoke('update:install'),
    openReleasePage:   (url: string)            => ipcRenderer.invoke('update:open-release-page', url),
    openHandbook:      (path: string)           => ipcRenderer.invoke('handbook:open', path),
    getAppVersion:     ()                       => ipcRenderer.invoke('app:get-version'),
    isPackaged:        ()                       => ipcRenderer.invoke('app:is-packaged'),
    onUpdateStatus:    (cb: (status: unknown) => void) => {
      const listener = (_e: unknown, status: unknown) => cb(status)
      ipcRenderer.on('update:status', listener)
      return () => ipcRenderer.off('update:status', listener)
    },
  }
}
