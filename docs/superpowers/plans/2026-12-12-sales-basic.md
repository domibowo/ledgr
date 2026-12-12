# Modul penjualan (faktur + penerimaan pembayaran) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add sales invoices (draft → issue → payments → cancel, print as PDF) that post their own journals, settle through the existing receivable allocations, and book stock and cost of goods sold through the Persediaan module.

**Architecture:** A pure calculation module (`electron/salesCalc.ts`) does totals, numbering and status. `electron/ipc/sales.ts` owns three new tables and writes posted `ADJUSTMENT` journals directly with SQL (as `fixedAssets.ts` and `inventory.ts` do), inserting `settlements` rows for payments. The inventory movement logic is first extracted into exported functions so sales can call it inside its own transaction. A new `/sales` page (list, invoice dialog, detail dialog, payment dialog) talks to it through the usual bridge.

**Tech Stack:** TypeScript, Electron IPC + better-sqlite3 (web edition: SQLite WASM through the same handlers), React 18, vitest (`yarn test`, `yarn test:web` for `web/web.webtest.ts`), Docusaurus handbook.

**Spec:** `docs/superpowers/specs/2026-12-12-sales-basic-design.md`

## Global Constraints

- **Do not commit.** The user asks for commits explicitly ("commit ke development, lalu merge ke main dan push"). Leave all work uncommitted and record test results in your report instead.
- Money to whole cents (`Math.round((n + Number.EPSILON) * 100) / 100 + 0`, the `+ 0` removes `-0`); quantities to 4 decimals. Import `round2`/`round4` from `electron/inventoryCosting.ts`; do not re-define them in new modules.
- Invoice number `FP-<year of invoice date>-<NNNN>` (sequence per company per year, zero-padded to 4 digits); payment journal number `TRM-<yyyymmdd>-<id first 6 chars>`. Sales journals: `entry_type = 'ADJUSTMENT'`, posted, invoice journal `entry_number` = the invoice number and `reference` = the invoice number.
- Every journal-writing action first calls `assertNotLocked(db, companyId, date, label)` from `electron/ipc/periods.ts` and writes an `audit_log` row (`entity_type 'journal_entry'`, action `CREATE`/`DELETE`, the same insert as `electron/ipc/inventory.ts`). Validate everything **before** writing; writes happen in one `db().transaction`.
- Receivable lines are written with `party_id` and `due_date` on the `AR_CONTROL` account; PPN on the `PPN_KELUARAN` account. Settlements: `INSERT INTO settlements (id, company_id, party_id, origin_line_id, settling_line_id, amount)`.
- Error messages thrown by handlers are Indonesian. UI text is Indonesian first via `t('id', 'en')` from `useTranslation()`.
- Web tests use dates in **2027** (the demo company has closed periods in early 2026); helpers `call`, `C`, `newItem`, `invAccounts`, `jbal`, `lineSum` already exist in `web/web.webtest.ts`. New tests that create extra companies or periods must delete them again (a later test expects only the demo company).
- Migration is numbered **`024_sales`** (after `023_inventory` in `electron/db.ts`).
- Verification commands (all must stay green): `yarn -s test`, `yarn -s test:web`, `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s lint` (baseline: 7 warnings, 0 errors), `yarn -s handbook:test`, `yarn -s handbook:build`, `yarn -s vitest run src/guide`.
- macOS: `sed -i` needs a backup suffix; edit with python or the Edit tool. Playwright is only resolvable from `/Users/user/Development/portofolio/ledgr/handbook` (write `_x.mjs` there, run `cd handbook && node _x.mjs`, delete it afterwards). The web dev server is `preview_start {name:"web"}` (port 5175); stop it afterwards. The sample company (`Pengaturan → Data Contoh`) has no Persediaan/HPP accounts: add them with `window.db.upsertAccount` as in earlier browser checks.

## Review Focus

1. Issuing with short stock, or with a missing AR/PPN account, leaves nothing behind: no journal, no stock movement, no invoice number consumed, invoice still a draft. → Task 3 tests.
2. Cancelling an issue is refused when a payment (or a hand-made allocation) exists, when a later movement exists for one of its items, or when the period is closed; nothing changes. → Task 3 tests.
3. A payment larger than the outstanding amount is refused; two partial payments settle the invoice exactly (to the cent, also with PPN rounding); a deduction counts toward the settlement. → Task 4 tests.
4. A closed period refuses issuing, paying and cancelling. → Tasks 3 and 4 tests.
5. An invoice with PPN rate 0 or only non-taxable lines needs no PPN account; odd amounts (e.g. 3 × 33.333,33 at 11%) still give a balanced journal. → Tasks 1 and 3 tests.

---

### Task 1: Calculation core (pure)

**Files:**
- Create: `electron/salesCalc.ts`
- Test: `electron/salesCalc.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type CalcLine = { quantity: number; unit_price: number; taxable: boolean }
  export function computeInvoice(lines: CalcLine[], taxRate: number): {
    lines: { subtotal: number }[]; subtotal: number; taxableBase: number; tax: number; total: number
  }
  export function nextInvoiceNumber(existing: string[], year: number): string   // 'FP-2027-0001' …
  export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID'
  export function invoiceStatus(i: { status: 'DRAFT' | 'ISSUED'; total: number; settled: number }): InvoiceStatus
  export function isOverdue(i: { status: 'DRAFT' | 'ISSUED'; total: number; settled: number; due_date: string }, today: string): boolean
  export const outstanding: (total: number, settled: number) => number   // round2, never below 0
  ```
  `computeInvoice` throws `Error` (Indonesian) for a non-finite or negative quantity/price, quantity 0, or a tax rate outside 0–1. `nextInvoiceNumber` looks only at strings matching `^FP-<year>-(\d+)$`, takes the highest sequence + 1; other strings and other years are ignored.

- [ ] **Step 1: Write the failing tests** (`electron/salesCalc.test.ts`):
  - 10 × 100.000, taxable, rate 0.11 → `subtotal 1_000_000, tax 110_000, total 1_110_000`.
  - Mixed lines: taxable 2 × 50.000 and non-taxable 1 × 25.000 at 0.11 → `subtotal 125_000, taxableBase 100_000, tax 11_000, total 136_000`.
  - Rounding: 3 × 33.333,33 taxable at 0.11 → subtotal 99.999,99, tax `round2(99_999.99 × 0.11)` = 11.000 (assert the exact value 10_999.9989 → 11_000), total = subtotal + tax to the cent; per-line `subtotal` equals `round2(qty × price)`.
  - Rate 0 → tax 0; empty line list → all zeros.
  - Invalid: quantity 0, quantity −1, price −1, `NaN`, rate 1.5 each throw.
  - `nextInvoiceNumber([], 2027)` → `'FP-2027-0001'`; `['FP-2027-0007','FP-2026-0099','X']` → `'FP-2027-0008'`; ten thousand-th: `['FP-2027-9999']` → `'FP-2027-10000'`.
  - `invoiceStatus`: DRAFT stays `DRAFT`; ISSUED with settled 0 → `ISSUED`; settled 500 of 1000 → `PARTIAL`; settled 1000 → `PAID`; settled 999.996 of 1000 → `PAID` (tolerance 0.005); `isOverdue` true only for unpaid ISSUED with `due_date < today`, false for draft, paid, or due today.

- [ ] **Step 2: Run** `yarn -s vitest run electron/salesCalc.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `electron/salesCalc.ts` per the Interfaces: line subtotal `round2(round4(qty) × price)`; `tax = round2(taxableBase × taxRate)`.

- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 2: Tables and draft handlers

**Files:**
- Modify: `electron/db.ts` (append migration `024_sales`), `electron/main.ts`, `web/handlers.ts` (register `registerSalesHandlers()`)
- Create: `electron/ipc/sales.ts`
- Test: `web/web.webtest.ts`

**Interfaces:**
- Consumes: `computeInvoice`, `invoiceStatus`, `isOverdue`, `outstanding` (Task 1); `accountUsable` from `electron/ipc/inventory.ts` (add `export` if missing — it is already exported); `isIsoDate`, `addDays` from `electron/subledger.ts`.
- Tables (migration `024_sales`):
  - `sales_invoices(id TEXT PK, company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, number TEXT, customer_id TEXT NOT NULL REFERENCES parties(id), date TEXT NOT NULL, due_date TEXT NOT NULL, tax_rate REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ISSUED')), subtotal REAL NOT NULL DEFAULT 0, tax_amount REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, journal_entry_id TEXT, ar_line_id TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))` plus `CREATE UNIQUE INDEX idx_sales_inv_number ON sales_invoices(company_id, number) WHERE number IS NOT NULL`.
  - `sales_invoice_lines(id TEXT PK, invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE, sort_order INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL, item_id TEXT REFERENCES inventory_items(id), quantity REAL NOT NULL, unit_price REAL NOT NULL, revenue_account_id TEXT NOT NULL REFERENCES accounts(id), taxable INTEGER NOT NULL DEFAULT 1, movement_id TEXT)`.
  - `sales_payments(id TEXT PK, invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE, date TEXT NOT NULL, amount REAL NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id), deduction_amount REAL NOT NULL DEFAULT 0, deduction_account_id TEXT REFERENCES accounts(id), reference TEXT, journal_entry_id TEXT, ar_line_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`.
- Channels:
  - `sales:list(companyId: string)` → `InvoiceRow[]`, newest first (date desc, number desc): `{ id, company_id, number: string | null, customer_id, customer_name, date, due_date, tax_rate, status: 'DRAFT'|'ISSUED', displayStatus: InvoiceStatus, overdue: boolean, subtotal, tax_amount, total, settled, outstanding, notes }`. For drafts `subtotal/tax_amount/total` are computed from the lines on read (`computeInvoice` with the invoice's `tax_rate`); `settled` is Σ settlements on `ar_line_id` (0 for drafts).
  - `sales:get(id: string)` → `InvoiceRow & { lines: { id, sort_order, description, item_id, item_code: string|null, quantity, unit_price, revenue_account_id, taxable: boolean, subtotal }[]; payments: { id, date, amount, account_id, deduction_amount, deduction_account_id, reference, journal_entry_id }[] }` or `null`.
  - `sales:save(input: { id?: string; company_id: string; customer_id: string; date: string; due_date?: string; tax_rate?: number; notes?: string | null; lines: { description: string; item_id?: string | null; quantity: number; unit_price: number; revenue_account_id: string; taxable?: boolean }[] })` → `{ ok: true; id: string }`. Creates a draft, or replaces the lines of an existing **draft**. `due_date` defaults to `addDays(date, customer.payment_terms_days)`; `tax_rate` defaults to the company's `tax_rate`.
  - `sales:delete(id: string)` → `{ ok: true }`, drafts only.

- [ ] **Step 1: Write failing web tests** in `web/web.webtest.ts` (before `'exports Excel as a download'`):
  - `'sales drafts: create, read back with totals, edit, and delete'`: a CUSTOMER via `parties:upsert` with `payment_terms_days: 14`; an INCOME account for revenue. Save `{ date: '2027-07-01', lines: [{ description: 'Jasa konsultasi', quantity: 10, unit_price: 100000, revenue_account_id }] }` with `tax_rate: 0.11` → `ok`; `sales:get` returns `status 'DRAFT', number null, due_date '2027-07-15', subtotal 1_000_000, tax_amount 110_000, total 1_110_000, outstanding 1_110_000`'s *draft* equivalents (`settled 0`) and one line with `subtotal 1_000_000, taxable true`. `sales:list` shows it with `displayStatus 'DRAFT'`. Saving again with `id` and two lines replaces them (`lines.length 2`). Omitting `tax_rate` takes the company's rate (`0.11` for the demo company). `sales:delete` removes it (`sales:get` → `null`).
  - `'sales drafts refuse bad input and write nothing'` (each `rejects.toThrow`, and `sales:list` length unchanged): no lines `/baris/i`; empty description `/uraian/i`; quantity 0 `/jumlah/i`; negative price `/harga/i`; a vendor-only party or a party of another company as customer `/pelanggan/i`; a non-INCOME or foreign-company revenue account `/pendapatan/i`; invalid date `/tanggal/i`; due date before the date `/jatuh tempo/i`; an inventory item of another company `/barang/i`; tax rate 2 `/tarif/i`.
  - `'sales: only drafts can be edited or deleted'` is added in Task 3 once issuing exists.

- [ ] **Step 2: Run** `yarn -s test:web`. Expected: the new tests FAIL ("Fitur ini belum tersedia di edisi web").

- [ ] **Step 3: Add migration `024_sales`** with the DDL above; **create `registerSalesHandlers()`** with the four channels and register it in both entry points. Validation order in `sales:save`: company/customer (party in the company, type `CUSTOMER` or `BOTH`, active) → dates (`isIsoDate`, due ≥ date) → tax rate (0–1) → lines (≥ 1; description, quantity, price via `computeInvoice` messages; revenue account via `accountUsable(db, companyId, id, ['INCOME'])`; item belongs to the company). Messages: `'Pilih pelanggan yang aktif di perusahaan ini.'`, `'Tanggal faktur tidak valid.'`, `'Tanggal jatuh tempo tidak boleh sebelum tanggal faktur.'`, `'Tarif PPN harus antara 0 dan 1.'`, `'Faktur harus punya minimal satu baris.'`, `'Uraian setiap baris wajib diisi.'`, `'Akun pendapatan harus akun pendapatan yang aktif dan bukan akun header.'`, `'Barang tidak ditemukan di perusahaan ini.'`. Saving over an `ISSUED` invoice throws `'Faktur yang sudah terbit tidak bisa diubah. Batalkan penerbitannya dulu.'`.

- [ ] **Step 4: Run** `yarn -s test:web` and `yarn -s tsc --noEmit -p tsconfig.json`. Expected: PASS, no type errors.

---

### Task 3: Issue and cancel the issue (journal + stock)

**Files:**
- Modify: `electron/ipc/inventory.ts` (extract exported functions), `electron/ipc/sales.ts`
- Test: `web/web.webtest.ts` (existing inventory tests must stay green untouched)

**Interfaces:**
- Consumes: Task 2 tables and handlers; `computeInvoice`, `nextInvoiceNumber` (Task 1); `assertNotLocked`; `resolveLineParties` (`electron/ipc/journal.ts`).
- Produces in `electron/ipc/inventory.ts` (behaviour of the existing channels unchanged — they now call these):
  ```ts
  export function postInventoryMovement(db: Db, input: MoveInput): { id: string; entry_id: string; entry_number: string; totalCost: number; unitCost: number; quantity_after: number; value_after: number }
  export function cancelInventoryMovement(db: Db, movementId: string): void
  ```
  (`MoveInput` and `Db` become exported types.) Both run their own `db.transaction`, which nests as a savepoint inside the caller's transaction.
- Produces channels: `sales:issue(id: string)` → `{ ok: true; number: string; entry_id: string; total: number }`; `sales:cancel-issue(id: string)` → `{ ok: true }`.

- [ ] **Step 1: Extract** the bodies of `inventory:move` and `inventory:cancel-last` into the two exported functions (the `ipcMain.handle` callbacks become one-line wrappers). Run `yarn -s test:web`: all existing inventory tests stay green.

- [ ] **Step 2: Write failing web tests.** Fixture: customer, INCOME revenue account, `invAccounts` for bank/AP; the AR account is the company's `AR_CONTROL` account and the PPN account its `PPN_KELUARAN` account (look them up from `accounts:list`).
  - `'sales: issuing posts the receivable, revenue and PPN, numbers the invoice, and shows in the receivable ledger'`: draft of 10 × 100.000 + PPN 11%, issue dated `2027-07-01` → `{ ok, number: 'FP-2027-0001' }` (use a company where no earlier test issued an invoice, or compare `/^FP-2027-\d{4}$/` and then assert the next issue is +1). `jbal(entry_id)`: `is_posted 1`, `entry_type 'ADJUSTMENT'`, `entry_number` = the number, `reference` = the number, debit = credit = 1_110_000; `lineSum` Dr AR 1_110_000 with the AR line carrying `party_id` = customer and `due_date`; Cr revenue 1_000_000; Cr PPN 110_000. `sales:get` → `status 'ISSUED', displayStatus 'ISSUED', total 1_110_000, outstanding 1_110_000`. `subledger:aging` (call it as the sub-ledger tests/handlers define: `('subledger:aging', C, 'AR', '2027-07-31')`) lists the customer with 1_110_000. A second invoice issued the same year gets the next number.
  - `'sales: odd amounts still balance, and a rate of 0 needs no PPN account'`: 3 × 33.333,33 at 0.11 → journal debit = credit; an invoice with `tax_rate: 0` issues even in a company whose only PPN account is temporarily not marked (set `sub_type` of the PPN account to null with `accounts:upsert`, assert issuing a taxed invoice then throws `/ppn keluaran/i`, assert the rate-0 invoice issues, then restore the sub_type).
  - `'sales: an invoice with stock items books the stock and HPP, and cancelling brings it back'`: item with stock (buy 10 @ 1.000 via `inventory:move`), invoice line with `item_id` quantity 4, price 5.000 → issue → item stock 6, value 6_000; a `PERS-` journal Dr HPP 4_000 / Cr inventory 4_000 with `reference` = the invoice number; `sales:get` line has `movement_id` set (not exposed: assert via `inventory:history` last row `kind 'OUT'`). `sales:cancel-issue` → invoice `DRAFT`, **keeps its number**, journal gone (`journal:get` → null), stock 10 again, history length back to 1; re-issuing gives the same number.
  - `'sales: issuing is all-or-nothing'`: (a) a line with an item and quantity larger than stock → `/stok tidak cukup/i`; (b) no AR account marked → `/piutang usaha/i`; (c) taxed invoice without PPN account → `/ppn keluaran/i`; (d) zero total → `/total/i`; (e) date in a closed period → `/sudah ditutup/i`; (f) issue date before an item's latest movement → `/sebelum mutasi terakhir/i`. After each: invoice still `DRAFT` with `number null`, `journal:list` count and the item's `inventory:history` length unchanged, and the next successful issue still gets `…-0001`-style sequence without a gap (number not consumed).
  - `'sales: cancelling an issue is refused when it would break something'`: with a payment present (use `sales:pay` from Task 4 — write this test in Task 4's step 1 instead), with a hand-made allocation (post a manual receipt journal on the AR account for the customer, `subledger:allocate` it to the invoice's AR line) → `/dibayar|dialokasikan/i`; with a later inventory movement on one of its items → `/mutasi/i`; in a closed period → `/sudah ditutup/i`; invoice and stock unchanged after each. `sales:issue` on an already issued invoice → `/sudah terbit/i`; `sales:save` over it → `/tidak bisa diubah/i`; `sales:delete` of an issued invoice → `/sudah terbit/i`; `sales:cancel-issue` on a draft → `/belum terbit/i`.

- [ ] **Step 3: Run** `yarn -s test:web`. Expected: new tests FAIL (unknown channel).

- [ ] **Step 4: Implement `sales:issue`** in one transaction after validating: invoice is a draft; `assertNotLocked(…, 'Penerbitan faktur')`; AR account = first active non-header `AR_CONTROL` account by code, refusal `'Tandai satu akun sebagai Piutang Usaha di Pelanggan & Pemasok sebelum menerbitkan faktur.'`; PPN account (`PPN_KELUARAN`) only when `tax > 0`, refusal `'Tandai satu akun sebagai PPN Keluaran di Buku Besar (Klasifikasi Khusus) sebelum menerbitkan faktur ber-PPN.'`; `total > 0` else `'Total faktur harus lebih dari nol.'`. Number: `nextInvoiceNumber(existing numbers of this company, year of the date)` when the invoice has none. Then, in line order, `postInventoryMovement` OUT for lines with an item (date = invoice date, `reference` = number, no counter account), storing the returned movement id on the line; then insert the journal entry and lines (AR line first, party + due date resolved through `resolveLineParties`), audit row, and update the invoice (`status 'ISSUED'`, totals, `number`, `journal_entry_id`, `ar_line_id`). Any throw rolls everything back. **Implement `sales:cancel-issue`** per the spec's rules (settlement check uses `settlements.origin_line_id = ar_line_id OR settling_line_id = ar_line_id`), calling `cancelInventoryMovement` for each line's movement in reverse order, deleting the sales journal (lines, entry), audit `DELETE`, clearing `journal_entry_id`, `ar_line_id`, line `movement_id`, totals, and returning `status` to `'DRAFT'`.

- [ ] **Step 5: Run** `yarn -s test:web` and `yarn -s vitest run electron/inventoryCosting.test.ts electron/salesCalc.test.ts`. Expected: PASS.

---

### Task 4: Payments, status and the receivable ledger

**Files:**
- Modify: `electron/ipc/sales.ts`
- Test: `web/web.webtest.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces channels: `sales:pay(id: string, input: { date: string; amount: number; account_id: string; deduction_amount?: number; deduction_account_id?: string | null; reference?: string | null })` → `{ ok: true; payment_id: string; entry_id: string; outstanding: number }`; `sales:cancel-payment(paymentId: string)` → `{ ok: true }`.

- [ ] **Step 1: Write failing web tests.**
  - `'sales: partial payments settle the invoice exactly and show in the receivable ledger'`: issue 10 × 100.000 + 11% (1_110_000). Pay 500_000 on `2027-07-10` into a CASH_BANK account → `outstanding 610_000`; `sales:get` has `displayStatus 'PARTIAL'`, one payment; the payment journal is posted, number matches `/^TRM-20270710-/`, Dr bank 500_000 / Cr AR 500_000 with the customer on the AR line; pay 610_000 → `outstanding 0`, `displayStatus 'PAID'`; the customer no longer appears in `subledger:aging` for `2027-07-31` (or shows 0). Settlement rows exist: Σ amount on the invoice's AR line = 1_110_000 (query `settlements` through `getDb()` as other tests do).
  - `'sales: a deduction settles part of the invoice'`: pay `amount 1_087_800` with `deduction_amount 22_200` (PPh 23 withheld on a 1_110_000 invoice) and an ASSET deduction account (e.g. the `PPH_PREPAID` account, else any other asset) → `outstanding 0`, `PAID`; journal Dr bank 1_087_800, Dr deduction 22_200, Cr AR 1_110_000, balanced.
  - `'sales: refuses a wrong payment and writes nothing'` (`rejects.toThrow`, with `journal:list` count and `settlements` count unchanged): amount above outstanding `/melebihi/i`; amount 0 with no deduction `/jumlah/i`; negative `/jumlah/i`; date before the invoice date `/tanggal/i`; invalid date `/tanggal/i`; pay on a draft `/belum terbit/i`; account of another company or the AR account itself or a header `/akun/i`; deduction without account `/akun potongan/i`; closed period `/sudah ditutup/i`; pay on an already `PAID` invoice `/melebihi/i`.
  - `'sales: cancelling a payment reopens the invoice; an invoice with a payment cannot have its issue cancelled'`: after one payment, `sales:cancel-issue` throws `/dibayar|dialokasikan/i`; `sales:cancel-payment` removes the payment journal (`journal:get` → null) and settlement, `outstanding` back to the full total, status `ISSUED`; closed period → `/sudah ditutup/i`; now `sales:cancel-issue` succeeds.
  - `'sales: overdue is flagged for unpaid invoices past their due date'`: an issued invoice with `due_date '2020-01-01'` has `overdue true` in `sales:list`; once paid, `overdue false`; a draft never.

- [ ] **Step 2: Run** `yarn -s test:web`. Expected: FAIL (unknown channel).

- [ ] **Step 3: Implement `sales:pay` and `sales:cancel-payment`** per the spec's rules: validate first (issued; `isIsoDate`; `date >= invoice.date`; `assertNotLocked(…, 'Penerimaan pembayaran')`; `amount ≥ 0`, `deduction ≥ 0`, `amount + deduction > 0` else `'Jumlah pembayaran harus lebih dari nol.'`; `amount + deduction ≤ outstanding` else `'Pembayaran melebihi sisa tagihan (Rp …).'`; cash account via `accountUsable`, not the AR or PPN account of the invoice journal; deduction account required when `deduction > 0` (`'Pilih akun potongan.'`), usable and not the AR account). Then in one transaction: payment journal (posted, `ADJUSTMENT`, `TRM-…`, reference = invoice number), the AR credit line carries the customer (via `resolveLineParties`) with a pre-generated id saved in `sales_payments.ar_line_id`; insert the `sales_payments` row; insert one `settlements` row (`origin_line_id` = invoice `ar_line_id`, `settling_line_id` = the new credit line, amount = amount + deduction); audit `CREATE`. `sales:cancel-payment` validates `assertNotLocked` on the payment's date, deletes the payment journal (settlement cascades) and the payment row, audit `DELETE`. Extend `sales:list`/`sales:get` `settled` to Σ settlements on `ar_line_id` (hand-made allocations count too).

- [ ] **Step 4: Run** `yarn -s test:web`. Expected: PASS.

---

### Task 5: Printing, renderer plumbing, navigation, Guide entry

**Files:**
- Create: `electron/invoiceHtml.ts`, `electron/invoiceHtml.test.ts`
- Modify: `electron/ipc/sales.ts`, `electron/bridge.ts`, `electron/electron-env.d.ts`, `src/lib/db.ts`, `src/App.tsx`, `src/components/Layout/Sidebar.tsx`, `src/guide/content.ts`, `web/web.webtest.ts`

**Interfaces:**
- Produces:
  ```ts
  // electron/invoiceHtml.ts (pure)
  export function invoiceHtml(d: {
    company: { name: string; legal_name?: string | null; npwp?: string | null; address?: string | null; phone?: string | null; email?: string | null }
    customer: { name: string; npwp?: string | null; address?: string | null }
    number: string; date: string; due_date: string; notes?: string | null
    lines: { description: string; quantity: number; unit_price: number; subtotal: number; taxable: boolean }[]
    subtotal: number; tax_rate: number; tax_amount: number; total: number; settled: number; outstanding: number
  }): string   // a complete A4 HTML document with @page { size: A4 }, every text value HTML-escaped
  ```
  Channel `sales:print(id: string)` → `{ ok: true; path?: string; canceled?: boolean }`: issued invoices only (`'Faktur belum terbit.'` otherwise), builds the HTML, `htmlToPdf` (`electron/pdf.ts`), `dialog.showSaveDialog` with default name `<number>.pdf` (the same save pattern as `reports:export`).
  Bridge methods (channels in brackets): `listSalesInvoices` [`sales:list`], `getSalesInvoice` [`sales:get`], `saveSalesInvoice` [`sales:save`], `deleteSalesInvoice` [`sales:delete`], `issueSalesInvoice` [`sales:issue`], `cancelSalesIssue` [`sales:cancel-issue`], `paySalesInvoice` [`sales:pay`], `cancelSalesPayment` [`sales:cancel-payment`], `printSalesInvoice` [`sales:print`]. In `src/lib/db.ts`: exported types `SalesInvoice` (list row), `SalesInvoiceDetail`, `SalesInvoiceInput`, `SalesPaymentInput`, and `salesDb = { list, get, save, remove, issue, cancelIssue, pay, cancelPayment, print }`. Guide entry `page.sales` (`section: 'records'`, `route: '/sales'`, `handbook: '/harian/penjualan'`, title `['Penjualan', 'Sales']`, a `short` and a `long` explaining draft → issue → payment, in both languages with equal paragraph counts); the page renders `<InfoTip id="page.sales" />`. Sidebar `{ to: '/sales', icon: Receipt, label: 'Penjualan', labelEn: 'Sales' }` right after `/parties`; route `sales` in `src/App.tsx`; `Receipt` from `lucide-react`.

- [ ] **Step 1: Write failing tests.** `electron/invoiceHtml.test.ts`: the document contains the invoice number, company name, customer name, each line description, and the formatted total `1.110.000` for a sample; text containing `<script>` or `&` in company, customer, description and notes is escaped (`&lt;script&gt;`, `&amp;`) and never appears raw; `@page` with `A4` is present; a zero `tax_amount` omits the PPN row; `outstanding > 0` shows a "Sisa tagihan" row and a fully paid one does not. In `web/web.webtest.ts`: `'sales: an issued invoice can be saved as PDF, a draft cannot'` — `sales:print` on an issued invoice resolves `ok` with a PDF written (the web shim turns the "PDF" into the print view: assert `printed.length` grew, as other print tests do, or follow the pattern used by the `reports:export` PDF test); on a draft it throws `/belum terbit/i`.

- [ ] **Step 2: Run** `yarn -s vitest run electron/invoiceHtml.test.ts` and `yarn -s test:web`. Expected: FAIL.

- [ ] **Step 3: Implement** `invoiceHtml` (inline CSS, Indonesian labels: FAKTUR, Kepada, Tanggal, Jatuh Tempo, Uraian, Jumlah, Harga, Subtotal, PPN <rate>%, Total, Sudah dibayar, Sisa tagihan, Catatan; amounts through the project's Indonesian currency formatting — reuse `formatIDR` from `src/utils/currency` only if it is import-safe from `electron/`, otherwise a local `Intl.NumberFormat('id-ID')` helper), `sales:print`, the bridge/types/`salesDb`, the sidebar entry, the route (page component comes in Task 6: create a minimal `src/pages/Sales/index.tsx` exporting `Sales` that renders the heading with the InfoTip and `NoCompanyNotice`, so the app compiles), and the Guide entry. Create `handbook/docs/harian/penjualan.mdx` containing only a front-matter title and a heading for now (Task 7 writes it) so the guide link test passes.

- [ ] **Step 4: Run** `yarn -s vitest run electron/invoiceHtml.test.ts src/guide`, `yarn -s test:web`, `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s eslint src/pages/Sales src/guide electron/ipc/sales.ts electron/invoiceHtml.ts`. Expected: PASS, clean.

---

### Task 6: The Penjualan page (list, invoice dialog, detail, payment)

**Files:**
- Modify: `src/pages/Sales/index.tsx`
- Create: `src/pages/Sales/InvoiceFormModal.tsx`, `src/pages/Sales/InvoiceDetailModal.tsx`, `src/pages/Sales/PaymentModal.tsx`, `src/pages/Sales/statusLabels.ts`

**Interfaces:**
- Consumes: `salesDb`, types (Task 5); `inventoryDb`, `accountDb`, `partyDb` from `src/lib/db.ts`; shared dialog/button/input styles from `src/pages/Inventory/styles.ts` (import them; do not copy); `computeInvoice` from `electron/salesCalc.ts` for live totals; `localToday`, `formatIDR`, `formatDate`, `addDays` (from `electron/subledger.ts`) for the due-date default.
- Produces: `statusLabels.ts` exporting `statusLabel(status: InvoiceStatus, t)` → translated label and `statusColors`; `Sales` page; `InvoiceFormModal({ companyId, invoice?, customers, accounts, items, taxRate, onClose, onSaved })`; `InvoiceDetailModal({ invoiceId, accounts, onClose, onChanged })`; `PaymentModal({ invoice, accounts, onClose, onDone })`.

- [ ] **Step 1: `Sales` list** — loads invoices, parties (customers: `CUSTOMER`/`BOTH`, active), accounts and inventory items; `NoCompanyNotice` when no company; filter buttons Semua / Draf / Belum lunas / Lunas and a search box (number or customer); table of number (a dash for drafts), date, customer, total, outstanding, status badge plus an "Jatuh tempo" marker for overdue; clicking a row opens the detail dialog; button **Faktur Baru**; empty-state hint that links the user to mark AR/PPN accounts when no `AR_CONTROL` account exists (text only).
- [ ] **Step 2: `InvoiceFormModal`** — fields as in the spec's Screens; choosing a customer fills the due date from that customer's `payment_terms_days` (date + days) unless the user already edited it; the lines table (description, optional item select that fills the description and shows stock, quantity, unit price, revenue account select limited to active non-header INCOME accounts, PPN checkbox default on, remove-row), "Tambah baris", live subtotal / PPN / total via `computeInvoice`; PPN rate input in percent (default from `taxRate`); Save draft calls `salesDb.save` and shows handler errors inline.
- [ ] **Step 3: `InvoiceDetailModal`** — shows header, lines, totals, payments (each with **Batalkan** after confirm); actions by state: draft → **Edit**, **Hapus** (confirm), **Terbitkan** (confirm, with a line saying stock and HPP will be booked when items are used); issued → **Terima Pembayaran** (when outstanding > 0), **Cetak / PDF**, **Batalkan Penerbitan** (confirm; the refusal message from the handler is shown inline); every action reloads the list.
- [ ] **Step 4: `PaymentModal`** — date (default today, not before the invoice date), amount (default outstanding), received-in account (active non-header ASSET accounts, default the first `CASH_BANK`), an expandable "Potongan" section (amount + account select of active non-header accounts excluding AR), reference; live "Sisa setelah pembayaran" using `outstanding − amount − deduction` and a disabled Save when it would go below zero or the total is 0.
- [ ] **Step 5: Verify** `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s eslint src/pages/Sales` (clean), `yarn -s vitest run src/guide`.
- [ ] **Step 6: Check in the browser** (`preview_start` name `web`, Playwright script from `handbook/`): load the sample company, add the Persediaan/HPP accounts with `window.db.upsertAccount`, mark an `AR_CONTROL` and a `PPN_KELUARAN` account if the sample chart lacks them (it has them), create an inventory item with stock; then: new invoice (service line + item line, PPN 11%) → live totals correct → save draft → open → **Terbitkan** → number `FP-<year>-0001`, status Terbit, stock reduced, journal `FP-…` and `PERS-…` present in Jurnal; **Terima Pembayaran** partial → status "Sebagian dibayar", then the rest → Lunas; the customer card in Pelanggan & Pemasok / Aging Piutang shows the receivable correct at each step; **Cetak / PDF** opens the print view (web) without errors; cancel a payment; **Batalkan Penerbitan** is refused while a payment exists and works after cancelling it; a short-stock issue shows the inline refusal. Switch language to English and read the new dialogs for untranslated text. No console errors. Stop the server you started.

---

### Task 7: Handbook, polish, full verification

**Files:**
- Modify: `handbook/docs/harian/penjualan.mdx` (full chapter), `handbook/docs.test.ts` (add `'harian/penjualan'` to `REQUIRED`), `handbook/docs/referensi/pertanyaan-umum.mdx`, `handbook/docs/referensi/kamus-istilah.mdx`, `handbook/docs/harian/piutang-utang.mdx`; search `handbook/docs` and `src/guide/content.ts` for statements that Ledgr has no sales/invoice feature and correct them.

- [ ] **Step 1: Write the chapter** `harian/penjualan.mdx` in Indonesian, in the style of `harian/persediaan.mdx` (`sidebar_position: 6`, an `:::info[Di Excel → di Ledgr]` box for "Excel faktur dan daftar tagihan"): setting up (Piutang Usaha and PPN Keluaran marked in Klasifikasi Khusus, revenue accounts, customers with their payment terms), creating a draft, issuing (what the journal looks like with a worked example of 10 × Rp 100.000 + PPN 11% = Rp 1.110.000), invoices with stock items (stock and HPP booked automatically, refused when stock is short), receiving payments (partial payments, the **Potongan** line for a withheld PPh 23 with the example Rp 1.087.800 + Rp 22.200), statuses and overdue, cancelling a payment and cancelling an issue (when it is refused), printing/PDF, and a "Yang belum ada" list: Faktur Pajak e-Faktur (issued in Coretax), quotations/orders, credit notes, foreign currency, recurring invoices, emailing invoices, PPh withholding records for customer-withheld tax. `:::caution` boxes for closed periods and for the Faktur Pajak limit.
- [ ] **Step 2: Add** the chapter to `REQUIRED`; add a FAQ entry ("Bagaimana membuat faktur penjualan?") and glossary terms (Faktur, PPN Keluaran if not already present, Termin, Potongan); add a pointer line in `harian/piutang-utang.mdx` that invoices made in Penjualan appear in Pelanggan & Pemasok automatically.
- [ ] **Step 3: Run** `yarn -s handbook:test` and `yarn -s handbook:build`. Expected: PASS, `[SUCCESS] Generated static files`; a broken-anchor or broken-link warning counts as a failure.
- [ ] **Step 4: Full verification:** `yarn -s test`, `yarn -s test:web`, `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s lint` (7 warnings, 0 errors), `yarn -s vitest run src/guide`. Report the counts.
- [ ] **Step 5: Final read-through of the diff** for leftovers (debug output, unused imports, English text outside `t()`), confirm nothing was committed, and stop any preview server you started.
