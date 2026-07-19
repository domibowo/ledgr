"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("ipcRenderer", {
  on(...args) {
    const [channel, listener] = args;
    return electron.ipcRenderer.on(channel, (event, ...args2) => listener(event, ...args2));
  },
  off(...args) {
    const [channel, ...omit] = args;
    return electron.ipcRenderer.off(channel, ...omit);
  },
  send(...args) {
    const [channel, ...omit] = args;
    return electron.ipcRenderer.send(channel, ...omit);
  },
  invoke(...args) {
    const [channel, ...omit] = args;
    return electron.ipcRenderer.invoke(channel, ...omit);
  }
});
electron.contextBridge.exposeInMainWorld("db", {
  // Companies
  listCompanies: () => electron.ipcRenderer.invoke("companies:list"),
  getCompany: (id) => electron.ipcRenderer.invoke("companies:get", id),
  upsertCompany: (row) => electron.ipcRenderer.invoke("companies:upsert", row),
  deleteCompany: (id) => electron.ipcRenderer.invoke("companies:delete", id),
  // Accounts
  listAccounts: (companyId) => electron.ipcRenderer.invoke("accounts:list", companyId),
  upsertAccount: (row) => electron.ipcRenderer.invoke("accounts:upsert", row),
  deleteAccount: (id) => electron.ipcRenderer.invoke("accounts:delete", id),
  bulkAccounts: (rows) => electron.ipcRenderer.invoke("accounts:bulk-insert", rows),
  // Journal
  listJournal: (companyId, filters) => electron.ipcRenderer.invoke("journal:list", companyId, filters),
  getEntry: (id) => electron.ipcRenderer.invoke("journal:get", id),
  upsertEntry: (entry, lines) => electron.ipcRenderer.invoke("journal:upsert", entry, lines),
  deleteEntry: (id) => electron.ipcRenderer.invoke("journal:delete", id),
  bulkJournal: (entries, lines) => electron.ipcRenderer.invoke("journal:bulk-insert", entries, lines),
  getLedger: (companyId, accountId, from, to) => electron.ipcRenderer.invoke("journal:ledger", companyId, accountId, from, to),
  exportJournal: (companyId, filters) => electron.ipcRenderer.invoke("journal:export-excel", companyId, filters),
  dedupFingerprints: (companyId) => electron.ipcRenderer.invoke("journal:dedup-fingerprints", companyId),
  postEntry: (id) => electron.ipcRenderer.invoke("journal:post", id),
  unpostEntry: (id) => electron.ipcRenderer.invoke("journal:unpost", id),
  getAuditLog: (entryId) => electron.ipcRenderer.invoke("journal:audit-log", entryId),
  // Attachments
  listAttachments: (entryId) => electron.ipcRenderer.invoke("attachments:list", entryId),
  addAttachment: (entryId, companyId) => electron.ipcRenderer.invoke("attachments:add", entryId, companyId),
  removeAttachment: (id) => electron.ipcRenderer.invoke("attachments:remove", id),
  openAttachment: (id) => electron.ipcRenderer.invoke("attachments:open", id),
  // Fixed Assets
  listFixedAssets: (companyId) => electron.ipcRenderer.invoke("fixed-assets:list", companyId),
  createFixedAsset: (asset) => electron.ipcRenderer.invoke("fixed-assets:create", asset),
  deleteFixedAsset: (id) => electron.ipcRenderer.invoke("fixed-assets:delete", id),
  toggleFixedAsset: (id, isActive) => electron.ipcRenderer.invoke("fixed-assets:toggle-active", id, isActive),
  generateDepreciation: (companyId, month, year) => electron.ipcRenderer.invoke("fixed-assets:generate-depreciation", companyId, month, year),
  // Budgets
  listBudgetGrid: (companyId, year) => electron.ipcRenderer.invoke("budgets:list-grid", companyId, year),
  saveBudgetGrid: (companyId, year, rows) => electron.ipcRenderer.invoke("budgets:save-grid", companyId, year, rows),
  getBudgetVariance: (companyId, month, year) => electron.ipcRenderer.invoke("budgets:variance", companyId, month, year),
  // Bank Reconciliation
  listCashAccounts: (companyId) => electron.ipcRenderer.invoke("bank-recon:cash-accounts", companyId),
  importBankStatement: (companyId, accountId, lines) => electron.ipcRenderer.invoke("bank-recon:import", companyId, accountId, lines),
  autoMatchBank: (companyId, accountId) => electron.ipcRenderer.invoke("bank-recon:auto-match", companyId, accountId),
  matchBankLine: (statementLineId, journalLineId) => electron.ipcRenderer.invoke("bank-recon:match", statementLineId, journalLineId),
  unmatchBankLine: (statementLineId) => electron.ipcRenderer.invoke("bank-recon:unmatch", statementLineId),
  deleteBankLine: (id) => electron.ipcRenderer.invoke("bank-recon:delete-line", id),
  clearBankStatement: (companyId, accountId) => electron.ipcRenderer.invoke("bank-recon:clear", companyId, accountId),
  getBankReconSummary: (companyId, accountId, from, to) => electron.ipcRenderer.invoke("bank-recon:summary", companyId, accountId, from, to),
  // Periods (tutup buku)
  listPeriods: (companyId) => electron.ipcRenderer.invoke("periods:list", companyId),
  createPeriod: (period) => electron.ipcRenderer.invoke("periods:create", period),
  deletePeriod: (id) => electron.ipcRenderer.invoke("periods:delete", id),
  closePeriod: (id) => electron.ipcRenderer.invoke("periods:close", id),
  reopenPeriod: (id) => electron.ipcRenderer.invoke("periods:reopen", id),
  // Reports
  exportReport: (companyId, reportType, periodLabel, month, year) => electron.ipcRenderer.invoke("reports:export", companyId, reportType, periodLabel, month, year),
  listReportHistory: (companyId) => electron.ipcRenderer.invoke("reports:history-list", companyId),
  addReportHistory: (row) => electron.ipcRenderer.invoke("reports:history-add", row),
  getPL: (companyId, from, to) => electron.ipcRenderer.invoke("reports:pl", companyId, from, to),
  getTrialBalance: (companyId, from, to) => electron.ipcRenderer.invoke("reports:trial-balance", companyId, from, to),
  getProfitLoss: (companyId, month, year) => electron.ipcRenderer.invoke("reports:profit-loss", companyId, month, year),
  getBalanceSheet: (companyId, month, year) => electron.ipcRenderer.invoke("reports:balance-sheet", companyId, month, year),
  getTrialBalanceSummary: (companyId, month, year) => electron.ipcRenderer.invoke("reports:trial-balance-summary", companyId, month, year),
  getPpn: (companyId, month, year) => electron.ipcRenderer.invoke("reports:ppn", companyId, month, year),
  getCashFlow: (companyId, month, year) => electron.ipcRenderer.invoke("reports:cash-flow", companyId, month, year),
  // Dashboard
  getDashboardSummary: (companyId, range) => electron.ipcRenderer.invoke("dashboard:summary", companyId, range),
  getDashboardChart: (companyId, range) => electron.ipcRenderer.invoke("dashboard:chart", companyId, range),
  getDashboardRecent: (companyId, limit) => electron.ipcRenderer.invoke("dashboard:recent", companyId, limit),
  // Backup / restore
  backupExport: () => electron.ipcRenderer.invoke("backup:export"),
  backupRestore: () => electron.ipcRenderer.invoke("backup:restore"),
  // Email / SMTP
  getEmailConfig: () => electron.ipcRenderer.invoke("email:get-config"),
  saveEmailConfig: (config) => electron.ipcRenderer.invoke("email:save-config", config),
  clearEmailConfig: () => electron.ipcRenderer.invoke("email:clear-config"),
  testEmailConnection: (config) => electron.ipcRenderer.invoke("email:test-connection", config),
  sendReportEmail: (payload) => electron.ipcRenderer.invoke("email:send", payload),
  // Auto-update
  checkForUpdate: () => electron.ipcRenderer.invoke("update:check"),
  installUpdate: () => electron.ipcRenderer.invoke("update:install"),
  openReleasePage: (url) => electron.ipcRenderer.invoke("update:open-release-page", url),
  getAppVersion: () => electron.ipcRenderer.invoke("app:get-version"),
  onUpdateStatus: (cb) => {
    const listener = (_e, status) => cb(status);
    electron.ipcRenderer.on("update:status", listener);
    return () => electron.ipcRenderer.off("update:status", listener);
  }
});
