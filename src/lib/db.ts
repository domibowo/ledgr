import type { Employee, EmployeeInput, PayInputs, PayrollComputation, PayrollRunSummary, PayrollSettings, SavedPayrollRun, SptMasaReport } from '../types/payroll.types'
import type { Company } from '../types/company.types'
import type { Account } from '../types/account.types'
import type { JournalEntry, JournalLine } from '../types/transaction.types'
import type { Party, PartyWithBalance, ControlKind } from '../types/party.types'
import type { UnifikasiReport, WithholdingDirection, WithholdingRecord, WithholdingSummary, WithholdingType } from '../types/withholding.types'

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

// ── Parties (customers / vendors) ───────────────────────────────────────────

export type PartyInput = Omit<Party, 'created_at' | 'updated_at'>

/** A receivable/payable line that has no customer/vendor assigned yet. */
export type UnassignedLine = {
  id: string; entry_id: string; entry_number: string; date: string; entry_desc: string
  reference: string | null; is_posted: number
  account_code: string; account_name: string
  kind: ControlKind; type: 'DEBIT' | 'CREDIT'; amount: number; due_date: string | null
}

/** The account a party's earlier documents were usually booked to. */
export type SuggestedAccount = { accountId: string; code: string; name: string; uses: number; lastUsed: string }

export const partyDb = {
  list:      (companyId: string) => bridge().listParties(companyId) as Promise<PartyWithBalance[]>,
  upsert:    (row: PartyInput)   => bridge().upsertParty(row) as Promise<{ ok: boolean; party: Party }>,
  setActive: (id: string, active: boolean) => bridge().setPartyActive(id, active),
  delete:    (id: string)        => bridge().deleteParty(id),
  unassigned: (companyId: string) => bridge().listUnassignedLines(companyId) as Promise<UnassignedLine[]>,
  suggestAccount: (companyId: string, partyId: string, side: 'DEBIT' | 'CREDIT') =>
               bridge().suggestPartyAccount(companyId, partyId, side) as Promise<SuggestedAccount | null>,
  assign:    (lineIds: string[], partyId: string, dueDate?: string | null) =>
               bridge().assignParty(lineIds, partyId, dueDate),
}

// ── Receivable / payable sub-ledger ──────────────────────────────────────────

export type AgingBucket = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90plus'

export type AgingRow = {
  kind: 'invoice' | 'credit'
  lineId: string
  partyId: string | null
  /** null = lines no customer/vendor has been assigned to yet. */
  party: string | null
  entryNumber: string
  reference: string | null
  date: string
  dueDate: string | null
  daysPastDue: number
  amount: number
  /** Positive for invoices, negative for unapplied credits. */
  open: number
  buckets: Record<AgingBucket, number>
  unapplied: number
}

export type AgingResult = {
  kind: ControlKind
  asOf: string
  rows: AgingRow[]
  totals: Record<AgingBucket, number> & { unapplied: number; total: number }
  /** Balance of the control account(s) straight from the journal, for the tie-out. */
  ledgerBalance: number
  difference: number
  /** How many accounts are tagged AR_CONTROL / AP_CONTROL (0 → nothing to report on yet). */
  controlAccounts: number
}

type OpenLineBase = {
  id: string; entryId: string; entryNumber: string; date: string; reference: string | null
  description: string; isPosted: boolean; type: 'DEBIT' | 'CREDIT'; amount: number
  dueDate: string | null; partyId: string | null; partyName: string | null
  allocated: number; open: number
}
export type OpenInvoice = OpenLineBase & { daysPastDue: number; overdue: boolean }
export type OpenCredit = OpenLineBase

export type AllocationRecord = {
  id: string; amount: number
  originEntryNumber: string; originReference: string | null; originDate: string
  settlingEntryNumber: string; settlingReference: string | null; settlingDate: string
}

export type PartyCardSection = {
  kind: ControlKind
  origins: OpenInvoice[]
  credits: OpenCredit[]
  totals: { open: number; overdue: number; unapplied: number }
  allocations: AllocationRecord[]
}

export type PartyCard = { party: Party; sections: PartyCardSection[] }

export type AllocationItem = { originLineId: string; settlingLineId: string; amount: number }

export const subledgerDb = {
  aging:      (companyId: string, kind: ControlKind, asOf: string) =>
                bridge().getAging(companyId, kind, asOf) as Promise<AgingResult>,
  partyCard:  (companyId: string, partyId: string, today: string) =>
                bridge().getPartyCard(companyId, partyId, today) as Promise<PartyCard>,
  suggest:    (creditLineId: string) => bridge().suggestAllocation(creditLineId),
  allocate:   (items: AllocationItem[]) => bridge().allocate(items),
  unallocate: (id: string) => bridge().unallocate(id),
}

// ── Repair of lines left unlinked by older Excel imports ───────────────────

export type OrphanStatus = { total: number; fixable: number; /** matched, but in a closed period */ locked: number; unresolved: { ref: string; lines: number }[] }
export type OrphanRepairResult = { ok: boolean; lines: number; entries: number; skippedLocked: number }

export const importRepairDb = {
  status: (companyId: string) => bridge().getOrphanStatus(companyId) as Promise<OrphanStatus>,
  repair: (companyId: string) => bridge().repairOrphans(companyId) as Promise<OrphanRepairResult>,
}

// ── Recurring journals ─────────────────────────────────────────────────────

export type RecurrenceFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY'

export type RecurringLine = {
  id: string; template_id: string; account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number
  description: string | null; sort_order: number; party_id: string | null
  account_code: string; account_name: string; party_name: string | null
}

export type RecurringTemplate = {
  id: string; company_id: string; name: string; description: string | null
  frequency: RecurrenceFrequency; interval_n: number; start_date: string; end_date: string | null
  auto_post: number; is_active: number
  lines: RecurringLine[]
  total: number
  /** Occurrences that can be generated now / that sit in a closed period. */
  pendingCount: number; blockedCount: number
  /** The earliest pending date, else the next one coming up (null once the schedule ended). */
  nextDate: string | null
  lastRunDate: string | null
  runCount: number
}

export type RecurringInput = {
  id?: string; company_id: string; name: string; description: string
  frequency: RecurrenceFrequency; interval_n: number; start_date: string; end_date: string | null
  auto_post: boolean; is_active?: number
}

export type RecurringLineInput = {
  account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number; description?: string; party_id?: string | null
}

export type RecurringGenerateResult = {
  ok: boolean
  created: { template: string; date: string; entryNumber: string; posted: boolean }[]
  blocked: { template: string; date: string; period: string }[]
  failed: { template: string; date: string; reason: string }[]
  /** More than the per-template limit was pending; run again for the rest. */
  truncated: boolean
}

export const recurringDb = {
  list:      (companyId: string, today: string) => bridge().listRecurring(companyId, today) as Promise<RecurringTemplate[]>,
  summary:   (companyId: string, today: string) => bridge().recurringSummary(companyId, today),
  upsert:    (tpl: RecurringInput, lines: RecurringLineInput[]) => bridge().upsertRecurring(tpl, lines),
  setActive: (id: string, active: boolean) => bridge().setRecurringActive(id, active),
  delete:    (id: string) => bridge().deleteRecurring(id),
  generate:  (companyId: string, today: string, templateId?: string | null) =>
               bridge().generateRecurring(companyId, today, templateId) as Promise<RecurringGenerateResult>,
}

// ── Income-tax withholding (PPh 23 / 4(2)) ───────────────────────────────

export type WithholdingTypeInput = Omit<WithholdingType, 'sort_order' | 'id'> & { id?: string }

export const withholdingDb = {
  types:      (companyId: string) => bridge().listWithholdingTypes(companyId) as Promise<WithholdingType[]>,
  upsertType: (row: WithholdingTypeInput) => bridge().upsertWithholdingType(row),
  deleteType: (id: string) => bridge().deleteWithholdingType(id),
  list:       (companyId: string, direction: WithholdingDirection, masa?: string | null) =>
                bridge().listWithholdings(companyId, direction, masa) as Promise<WithholdingRecord[]>,
  setProof:   (id: string, proofNumber: string | null, proofDate: string | null) => bridge().setWithholdingProof(id, proofNumber, proofDate),
  summary:    (companyId: string, direction: WithholdingDirection, masa: string) =>
                bridge().withholdingSummary(companyId, direction, masa) as Promise<WithholdingSummary>,
  exportRecap: (companyId: string, direction: WithholdingDirection, masa: string) =>
                bridge().exportWithholdingRecap(companyId, direction, masa),
  /** Fills DJP's official BPPU Excel-to-XML workbook (picked by the user) with the PPh withheld in a masa. */
  exportCoretax: (companyId: string, masa: string) =>
                bridge().exportWithholdingCoretax(companyId, masa) as Promise<CoretaxExportResult>,
  /** Workpaper for the monthly PPh Unifikasi return (PPh 23 / 4(2) withheld): tax per records, slips, ledger tie-out and deposits. */
  sptMasa:     (companyId: string, masa: string, today: string) => bridge().sptMasaUnifikasi(companyId, masa, today) as Promise<UnifikasiReport>,
  recordDeposit: (companyId: string, masa: string, date: string, amount: number, bankAccountId: string, reference: string | null, today: string) =>
                bridge().recordUnifikasiDeposit(companyId, masa, date, amount, bankAccountId, reference, today),
  exportSptMasa: (companyId: string, masa: string, today: string) => bridge().exportSptMasaUnifikasi(companyId, masa, today),
}

export type CoretaxExportResult = {
  ok: boolean; filePath?: string; exported?: number; totalTax?: number; reason?: string
  notes?: string[]; issues?: { recordId: string; label: string; problem: string }[]
}

// ── Payroll (PPh 21) ───────────────────────────────────────────────────────

export const payrollDb = {
  employees:   (companyId: string) => bridge().listEmployees(companyId) as Promise<Employee[]>,
  saveEmployee: (row: EmployeeInput) => bridge().upsertEmployee(row),
  deleteEmployee: (id: string) => bridge().deleteEmployee(id),
  settings:    (companyId: string) => bridge().getPayrollSettings(companyId) as Promise<PayrollSettings>,
  saveSettings: (companyId: string, s: PayrollSettings) => bridge().setPayrollSettings(companyId, s),
  compute:     (companyId: string, masa: string, inputs?: Partial<PayInputs & { employee_id: string }>[]) =>
                 bridge().computePayrollRun(companyId, masa, inputs) as Promise<PayrollComputation>,
  saveRun:     (companyId: string, masa: string, payDate: string | null, inputs: Partial<PayInputs & { employee_id: string }>[]) =>
                 bridge().savePayrollRun(companyId, masa, payDate, inputs),
  runs:        (companyId: string) => bridge().listPayrollRuns(companyId) as Promise<PayrollRunSummary[]>,
  run:         (runId: string) => bridge().getPayrollRun(runId) as Promise<SavedPayrollRun>,
  deleteRun:   (runId: string) => bridge().deletePayrollRun(runId),
  postRun:     (runId: string) => bridge().postPayrollRun(runId),
  exportRun:   (runId: string) => bridge().exportPayrollRun(runId),
  setProof:    (lineId: string, proofNumber: string | null, proofDate: string | null) => bridge().setPayrollProof(lineId, proofNumber, proofDate),
  /** Fills DJP's BPMP workbook (picked by the user) with the monthly PPh 21 slips of a posted run. */
  exportBpmp:  (companyId: string, masa: string) => bridge().exportPayrollBpmp(companyId, masa) as Promise<PayrollCoretaxResult>,
  /** Fills DJP's BPA1 workbook with the year-end (last month) slips. */
  exportA1:    (companyId: string, year: number) => bridge().exportPayrollA1(companyId, year) as Promise<PayrollCoretaxResult>,
  /** Workpaper for the monthly PPh 21 return: tax per payroll, slips issued, ledger tie-out and deposits. */
  sptMasa:     (companyId: string, masa: string, today: string) => bridge().sptMasaPph21(companyId, masa, today) as Promise<SptMasaReport>,
  recordDeposit: (companyId: string, masa: string, date: string, amount: number, bankAccountId: string | null, reference: string | null, today: string) =>
                 bridge().recordPph21Deposit(companyId, masa, date, amount, bankAccountId, reference, today),
  exportSptMasa: (companyId: string, masa: string, today: string) => bridge().exportSptMasaPph21(companyId, masa, today),
}

export type PayrollCoretaxResult = {
  ok: boolean; filePath?: string; exported?: number; reason?: string
  issues?: { recordId: string; label: string; problem: string }[]; notes?: string[]
  comparison?: { name: string; taxYear: number; taxDue: number; withheldBefore: number; lastMonth: number }[]
}

// ── Demo data ──────────────────────────────────────────────────────────────

export type DemoSummary = {
  companyId: string; accounts: number; parties: number; entries: number; posted: number; drafts: number
  settlements: number; withheld: number; received: number; recurringTemplates: number; assets: number
  budgetLines: number; statementLines: number; closedPeriods: number
  employees: number; payrollRuns: number
}

export const demoDb = {
  /** Adds one new, clearly named sample company; never touches existing companies. */
  seed: () => bridge().seedDemoCompany() as Promise<DemoSummary & { ok: boolean }>,
}

// ── Attachments ────────────────────────────────────────────────────────────

export type Attachment = {
  id: string; entry_id: string; company_id: string
  file_name: string; stored_path: string; mime_type: string | null
  size_bytes: number; uploaded_at: string
}

export const attachmentDb = {
  list:   (entryId: string) => bridge().listAttachments(entryId) as Promise<Attachment[]>,
  add:    (entryId: string, companyId: string) =>
            bridge().addAttachment(entryId, companyId) as Promise<{ ok: boolean; added?: string[]; rejected?: string[] }>,
  remove: (id: string) => bridge().removeAttachment(id) as Promise<{ ok: boolean }>,
  open:   (id: string) => bridge().openAttachment(id) as Promise<string>,
}

// ── Document reading (local PDF → draft journal) ───────────────────────────

export type DocumentKind = 'faktur_pajak' | 'invoice' | 'receipt' | 'unknown'
export type DocumentParty = { name: string | null; npwp: string | null }
export type DocumentWarning = 'date_not_found' | 'total_not_found' | 'total_computed' | 'amounts_mismatch'

export type ParsedDocument = {
  kind: DocumentKind
  date: string | null
  /** Payment due date from the document, if it states one. */
  dueDate: string | null
  number: string | null
  seller: DocumentParty
  buyer: DocumentParty
  subtotal: number | null
  ppn: number | null
  total: number | null
  warnings: DocumentWarning[]
}

export type DocumentReadError = 'too_large' | 'no_text' | 'password' | 'invalid'

export type DocumentReadResult =
  | { ok: true; token: string; fileName: string; pageCount: number; lines: string[]; parsed: ParsedDocument }
  | { ok: false; canceled?: boolean; fileName?: string; error?: DocumentReadError }

export const documentDb = {
  read:   () => bridge().readDocument() as Promise<DocumentReadResult>,
  attach: (token: string, entryId: string, companyId: string) =>
            bridge().attachDocument(token, entryId, companyId) as Promise<{ ok: boolean }>,
}

// ── Fixed Assets ───────────────────────────────────────────────────────────

export type FixedAssetInput = {
  company_id: string; name: string; category?: string
  asset_account_id: string; depreciation_account_id: string; accum_depr_account_id: string
  acquisition_date: string; acquisition_cost: number; salvage_value: number; useful_life_months: number
}

export type FixedAsset = FixedAssetInput & {
  id: string; is_active: number; created_at: string
  monthlyDepreciation: number; accumulatedDepreciation: number; bookValue: number; fullyDepreciated: boolean
  disposed: boolean; disposed_date: string | null; disposalProceeds: number | null; disposalGainLoss: number | null
  lastDepreciation: { year: number; month: number } | null
}

export type AssetDisposalInput = { date: string; proceeds: number; proceeds_account_id?: string | null; gain_loss_account_id?: string | null }

export const fixedAssetDb = {
  list:   (companyId: string) => bridge().listFixedAssets(companyId) as Promise<FixedAsset[]>,
  create: (asset: FixedAssetInput) => bridge().createFixedAsset(asset) as Promise<{ ok: boolean; id?: string }>,
  delete: (id: string) => bridge().deleteFixedAsset(id) as Promise<{ ok: boolean }>,
  toggleActive: (id: string, isActive: boolean) => bridge().toggleFixedAsset(id, isActive) as Promise<{ ok: boolean }>,
  generateDepreciation: (companyId: string, month: number, year: number) =>
    bridge().generateDepreciation(companyId, month, year) as Promise<{ ok: boolean; generated: string[]; skipped: string[] }>,
  dispose: (id: string, input: AssetDisposalInput) =>
    bridge().disposeFixedAsset(id, input) as Promise<{ ok: boolean; entry_id: string; entry_number: string; bookValue: number; gainLoss: number }>,
  cancelDisposal: (id: string) => bridge().cancelAssetDisposal(id) as Promise<{ ok: boolean }>,
}

// ── Inventory (persediaan) ───────────────────────────────────────────────────────────

export type InventoryKind = 'IN' | 'OUT' | 'ADJUST_IN' | 'ADJUST_OUT'

export type InventoryItem = {
  id: string; company_id: string; code: string; name: string; unit: string
  inventory_account_id: string; cogs_account_id: string; is_active: number
  quantity: number; avgCost: number; value: number
  lastMovementDate: string | null; hasMovements: boolean
}

export type InventoryItemInput = {
  id?: string; company_id: string; code: string; name: string; unit: string
  inventory_account_id: string; cogs_account_id: string; is_active?: boolean
}

export type InventoryMoveInput = {
  item_id: string; kind: InventoryKind; date: string; quantity: number; unit_cost?: number
  counter_account_id?: string | null; party_id?: string | null; reference?: string | null; description?: string | null
}

export type InventoryMovement = {
  id: string; date: string; kind: InventoryKind; quantity: number; unit_cost: number; total_cost: number
  qty_after: number; value_after: number; counter_account_id: string | null; party_id: string | null
  reference: string | null; description: string | null; journal_entry_id: string | null
  entry_number: string | null; isLatest: boolean
}

export type InventoryReport = {
  asOf: string
  rows: { item_id: string; code: string; name: string; unit: string; quantity: number; avgCost: number; value: number; inventory_account_id: string }[]
  totalValue: number
  accounts: { account_id: string; code: string; name: string; itemsValue: number; ledgerBalance: number; difference: number }[]
  ledgerTotal: number
  difference: number
}

export const inventoryDb = {
  items:      (companyId: string) => bridge().listInventoryItems(companyId) as Promise<InventoryItem[]>,
  saveItem:   (input: InventoryItemInput) => bridge().saveInventoryItem(input) as Promise<{ ok: boolean; id: string }>,
  deleteItem: (id: string) => bridge().deleteInventoryItem(id) as Promise<{ ok: boolean }>,
  move:       (input: InventoryMoveInput) =>
    bridge().moveInventory(input) as Promise<{ ok: boolean; id: string; entry_id: string; entry_number: string; totalCost: number; unitCost: number; quantity_after: number; value_after: number }>,
  history:    (itemId: string) => bridge().inventoryHistory(itemId) as Promise<InventoryMovement[]>,
  cancelLast: (movementId: string) => bridge().cancelInventoryMove(movementId) as Promise<{ ok: boolean }>,
  report:     (companyId: string, asOf: string) => bridge().inventoryReport(companyId, asOf) as Promise<InventoryReport>,
}

// ── Sales (penjualan) ──────────────────────────────────────────────────────

export type SalesStatus = 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID'

export type SalesInvoice = {
  id: string; company_id: string; number: string | null; customer_id: string; customer_name: string
  date: string; due_date: string; tax_rate: number; status: 'DRAFT' | 'ISSUED'; displayStatus: SalesStatus; overdue: boolean
  subtotal: number; tax_amount: number; total: number; settled: number; outstanding: number; notes: string | null
}

export type SalesInvoiceLine = {
  id: string; sort_order: number; description: string; item_id: string | null; item_code: string | null
  quantity: number; unit_price: number; revenue_account_id: string; taxable: boolean; subtotal: number
}

export type SalesPayment = {
  id: string; date: string; amount: number; account_id: string; deduction_amount: number
  deduction_account_id: string | null; reference: string | null; journal_entry_id: string | null
}

export type SalesInvoiceDetail = SalesInvoice & { lines: SalesInvoiceLine[]; payments: SalesPayment[] }

export type SalesInvoiceInput = {
  id?: string; company_id: string; customer_id: string; date: string; due_date?: string; tax_rate?: number; notes?: string | null
  lines: { description: string; item_id?: string | null; quantity: number; unit_price: number; revenue_account_id: string; taxable?: boolean }[]
}

export type SalesPaymentInput = {
  date: string; amount: number; account_id: string
  deduction_amount?: number; deduction_account_id?: string | null; reference?: string | null
}

export const salesDb = {
  list:          (companyId: string) => bridge().listSalesInvoices(companyId) as Promise<SalesInvoice[]>,
  get:           (id: string) => bridge().getSalesInvoice(id) as Promise<SalesInvoiceDetail | null>,
  save:          (input: SalesInvoiceInput) => bridge().saveSalesInvoice(input) as Promise<{ ok: boolean; id: string }>,
  remove:        (id: string) => bridge().deleteSalesInvoice(id) as Promise<{ ok: boolean }>,
  issue:         (id: string) => bridge().issueSalesInvoice(id) as Promise<{ ok: boolean; number: string; entry_id: string; total: number }>,
  cancelIssue:   (id: string) => bridge().cancelSalesIssue(id) as Promise<{ ok: boolean }>,
  pay:           (id: string, input: SalesPaymentInput) => bridge().paySalesInvoice(id, input) as Promise<{ ok: boolean; payment_id: string; entry_id: string; outstanding: number }>,
  cancelPayment: (paymentId: string) => bridge().cancelSalesPayment(paymentId) as Promise<{ ok: boolean }>,
  print:         (id: string) => bridge().printSalesInvoice(id) as Promise<{ ok: boolean; path?: string; canceled?: boolean }>,
}

// ── Budgets ────────────────────────────────────────────────────────────────

export type BudgetGridRow = { account_id: string; code: string; name: string; type: 'INCOME' | 'EXPENSE'; months: number[] }
export type BudgetVarianceRow = { code: string; name: string; type: 'INCOME' | 'EXPENSE'; budget: number; actual: number; variance: number }

export const budgetDb = {
  listGrid: (companyId: string, year: number) => bridge().listBudgetGrid(companyId, year) as Promise<BudgetGridRow[]>,
  saveGrid: (companyId: string, year: number, rows: { account_id: string; months: number[] }[]) =>
    bridge().saveBudgetGrid(companyId, year, rows) as Promise<{ ok: boolean }>,
  variance: (companyId: string, month: number, year: number) =>
    bridge().getBudgetVariance(companyId, month, year) as Promise<BudgetVarianceRow[]>,
}

// ── Bank Reconciliation ──────────────────────────────────────────────────────

export type CashAccount = { id: string; code: string; name: string }
export type BankStatementLine = { id: string; date: string; description: string; amount: number; matched_line_id: string | null }
export type UnmatchedJournalLine = { id: string; date: string; entry_desc: string; type: 'DEBIT' | 'CREDIT'; amount: number }
export type BankReconSummary = {
  totalStatement: number; matched: number
  unmatchedStatement: BankStatementLine[]; unmatchedJournal: UnmatchedJournalLine[]
}

export const bankReconDb = {
  listCashAccounts: (companyId: string) => bridge().listCashAccounts(companyId) as Promise<CashAccount[]>,
  importStatement: (companyId: string, accountId: string, lines: { date: string; description: string; amount: number }[]) =>
    bridge().importBankStatement(companyId, accountId, lines) as Promise<{ ok: boolean; count: number }>,
  autoMatch: (companyId: string, accountId: string) => bridge().autoMatchBank(companyId, accountId) as Promise<{ ok: boolean; matchedCount: number }>,
  match: (statementLineId: string, journalLineId: string) => bridge().matchBankLine(statementLineId, journalLineId) as Promise<{ ok: boolean }>,
  unmatch: (statementLineId: string) => bridge().unmatchBankLine(statementLineId) as Promise<{ ok: boolean }>,
  deleteLine: (id: string) => bridge().deleteBankLine(id) as Promise<{ ok: boolean }>,
  clear: (companyId: string, accountId: string) => bridge().clearBankStatement(companyId, accountId) as Promise<{ ok: boolean }>,
  summary: (companyId: string, accountId: string, from: string, to: string) =>
    bridge().getBankReconSummary(companyId, accountId, from, to) as Promise<BankReconSummary>,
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
  pph: { amount: number; label: string | null; notes?: string[] }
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
  pph?: { estimate: number; creditsApplied: number; payable: number; label: string | null; notes: string[] }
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
  exportReport:    (companyId: string, reportType: string, periodLabel: string, month?: number, year?: number, format?: 'xlsx' | 'pdf') =>
                     bridge().exportReport(companyId, reportType, periodLabel, month, year, format) as Promise<{ ok: boolean; filePath?: string }>,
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

export const handbookDb = {
  open: (path: string) => bridge().openHandbook(path),
}

export const updateDb = {
  check:          ()               => bridge().checkForUpdate(),
  install:        ()               => bridge().installUpdate(),
  openReleasePage: (url: string)   => bridge().openReleasePage(url),
  getAppVersion:  ()               => bridge().getAppVersion(),
  onStatus:       (cb: (status: UpdateStatus) => void) => bridge().onUpdateStatus(cb as (s: unknown) => void),
}
