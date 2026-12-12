// The handlers the web edition offers: the same ones the desktop app registers, minus the ones that need the
// operating system (attachments on disk, reading PDFs, SMTP email, auto-update). Calls to those channels fail
// with "belum tersedia di edisi web" (see invoke() in shim/electron.ts).
import { ipcMain } from 'electron'
import { registerCompanyHandlers } from '../electron/ipc/companies'
import { registerAccountHandlers } from '../electron/ipc/accounts'
import { registerJournalHandlers } from '../electron/ipc/journal'
import { registerPeriodHandlers } from '../electron/ipc/periods'
import { registerPartyHandlers } from '../electron/ipc/parties'
import { registerSubledgerHandlers } from '../electron/ipc/subledger'
import { registerImportRepairHandlers } from '../electron/ipc/importRepair'
import { registerRecurringHandlers } from '../electron/ipc/recurring'
import { registerWithholdingHandlers } from '../electron/ipc/withholding'
import { registerDemoHandlers } from '../electron/ipc/demo'
import { registerPayrollHandlers } from '../electron/ipc/payroll'
import { registerSptMasaHandlers } from '../electron/ipc/sptMasa'
import { registerUnifikasiHandlers } from '../electron/ipc/unifikasi'
import { registerFixedAssetHandlers } from '../electron/ipc/fixedAssets'
import { registerInventoryHandlers } from '../electron/ipc/inventory'
import { registerSalesHandlers } from '../electron/ipc/sales'
import { registerBudgetHandlers } from '../electron/ipc/budgets'
import { registerBankReconciliationHandlers } from '../electron/ipc/bankReconciliation'
import { registerReportHandlers } from '../electron/ipc/reports'
import { registerDashboardHandlers } from '../electron/ipc/dashboard'
import { registerBackupHandlers } from '../electron/ipc/backup'

export function registerWebHandlers() {
  registerCompanyHandlers()
  registerAccountHandlers()
  registerJournalHandlers()
  registerPeriodHandlers()
  registerPartyHandlers()
  registerSubledgerHandlers()
  registerImportRepairHandlers()
  registerRecurringHandlers()
  registerWithholdingHandlers()
  registerDemoHandlers()
  registerPayrollHandlers()
  registerSptMasaHandlers()
  registerUnifikasiHandlers()
  registerFixedAssetHandlers()
  registerInventoryHandlers()
  registerSalesHandlers()
  registerBudgetHandlers()
  registerBankReconciliationHandlers()
  registerReportHandlers()
  registerDashboardHandlers()
  registerBackupHandlers()
  ipcMain.handle('attachments:list', () => [])
  ipcMain.handle('app:get-version', () => 'web')
  // "Packaged" decides whether sample data is seeded automatically; the web edition starts empty like an install.
  ipcMain.handle('app:is-packaged', () => true)
}
