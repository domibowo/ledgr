# Modul penjualan (faktur + penerimaan pembayaran) — design

Status: approved by the user in conversation on 2026-12-12 ("lanjutkan" to the design stated in chat; scope chosen: invoices + payments, no quotations or sales orders). Not committed yet (the user commits on request).

## Intent and why

Ledgr tracks receivables per customer (journal lines on an `AR_CONTROL` account carry a customer and a due date; receipts are matched to them with *allocations*), reports PPN Keluaran, and now has Persediaan for stock and cost of goods sold. But there is no way to *issue* a sale: the user types every invoice as a manual journal. The user is showing Ledgr to their father, an accountant for several foreign-owned companies in Indonesia. A sales module lets them issue invoices to customers, see who has not paid, and record the payments, with all the journals made correctly by the program.

## Goals

- **Sales invoices** (Faktur Penjualan): customer, date, terms (due date), lines (description, optional inventory item, quantity, unit price, revenue account, PPN yes/no), PPN rate, totals. Drafts can be edited and deleted.
- **Issue** an invoice: assigns the number `FP-<year>-<4-digit sequence>` and posts one journal entry — Dr Piutang Usaha (with the customer and due date), Cr Pendapatan per line, Cr PPN Keluaran. Lines that name an inventory item also book the stock and cost of goods sold through the existing Persediaan module.
- **Receive payment** on an invoice, in full or in parts, into a cash/bank account, optionally with one deduction line (a customer-withheld PPh 23, a transfer fee, a settlement discount). It posts the journal and settles the invoice through the existing allocation table, so Aging Piutang and the customer card stay right.
- **Status** per invoice: Draf, Terbit, Sebagian dibayar, Lunas, and an Overdue flag (jatuh tempo lewat, still unpaid).
- **Cancel** a payment, or cancel the issuing of an invoice (journal and stock movements removed, invoice back to draft), when nothing built on it exists and the period is open.
- **Print / save as PDF** of the invoice (same print engine as the reports, desktop and web).
- Works in the desktop app and the web edition (same handlers).

## Non-goals

Quotations and sales orders; credit notes and returns; the Faktur Pajak (e-Faktur) — it is issued in Coretax, Ledgr only prepares Coretax files elsewhere; foreign currency; recurring invoices; emailing invoices; discounts on lines; PPh withholding *records* for customer-withheld tax (the deduction is booked, but no tax record is created); delivery notes; price lists; customer-specific numbering.

## Anti-goals (a failure even if it "works")

- An invoice whose journal does not balance, or a stock deduction without its journal (or the reverse). Issuing is all-or-nothing.
- A receivable that disagrees with the sub-ledger: invoices must appear in Aging Piutang and the customer card as ordinary receivable items.
- A cancelled invoice that leaves stock removed, or a paid invoice that can be cancelled and orphans its payments.
- Invoice numbers reused for different invoices.

## Constraints from the codebase

- Receivables: a line on an account with `sub_type = 'AR_CONTROL'` with `party_id` and `due_date` is an open item; `settlements(origin_line_id, settling_line_id, amount)` matches a receipt (credit line) to an invoice (debit line). `electron/subledger.ts` holds the pure rules (`checkAllocation`, `isIsoDate`, `addDays`); `electron/ipc/journal.ts` has `resolveLineParties`. Deleting a journal entry cascades to its settlements (`ON DELETE CASCADE` on the line ids).
- PPN Keluaran accounts are those with `sub_type = 'PPN_KELUARAN'`; the company's PPN rate is `companies.tax_rate` (default 0.11).
- `journal_entries.entry_type` only allows `MANUAL | IMPORT | RECURRING | ADJUSTMENT`, and `UNIQUE(company_id, entry_number)`; sales journals use `ADJUSTMENT` with the invoice number (`FP-…`) or `TRM-<yyyymmdd>-<id6>` for payments, like fixed assets (`PELEPASAN-…`) and inventory (`PERS-…`).
- Journal-writing handlers insert directly with SQL in a transaction after `assertNotLocked(db, companyId, date, label)` (`electron/ipc/periods.ts`), and add an `audit_log` row (see `electron/ipc/inventory.ts`).
- Inventory: `inventory:move` / `inventory:cancel-last` hold the movement logic inside `ipcMain.handle` callbacks. The sales module needs to call that logic from inside its own transaction, so the logic is extracted into exported functions (`postInventoryMovement`, `cancelInventoryMovement`) first, with behaviour unchanged. Only an item's *latest* movement can be cancelled, so cancelling an issued invoice is refused when a later movement exists for one of its items.
- Printing: `htmlToPdf(html)` (`electron/pdf.ts`) plus `dialog.showSaveDialog` as in `reports:export`; the web shim turns it into the browser print view.
- New handlers are registered in `electron/main.ts` and `web/handlers.ts`; a renderer call needs entries in `electron/bridge.ts`, `electron/electron-env.d.ts`, `src/lib/db.ts`. Handbook chapters must be listed in `REQUIRED` in `handbook/docs.test.ts`; Guide entries need `handbook` links that exist. Next migration is `024`.

## Approaches considered

1. **Invoice tables + handlers that post journals directly (chosen).** Same pattern as fixed assets and inventory: the invoice is a document table, issuing writes the journal in one transaction, payments settle through the existing `settlements` table. Trade-off: a second place (invoice tables) records amounts that are also in the journal; they are written together and the journal stays the source of truth for reports.
2. **Generate the invoice as an ordinary draft journal and decorate it.** Fewer tables, but invoice data (lines, PPN, number, items) does not fit a journal, printing needs the lines, and stock integration is awkward. Rejected.
3. **A full order-to-cash chain (quotation → order → delivery → invoice).** The right long-term shape but far more than needed; quotations and orders can be added in front of invoices later without changing them. Deferred.

## Design

### Data (migration `024_sales`)

- `sales_invoices`: `id`, `company_id`, `number` (NULL while draft; unique per company when set), `customer_id` → `parties`, `date`, `due_date`, `tax_rate` (REAL), `status` (`DRAFT` | `ISSUED`), `subtotal`, `tax_amount`, `total` (stored when issued; recomputed for drafts on read), `journal_entry_id`, `ar_line_id` (the receivable journal line settled by payments), `notes`, `created_at`.
- `sales_invoice_lines`: `id`, `invoice_id` (cascade), `sort_order`, `description`, `item_id` (nullable → `inventory_items`), `quantity`, `unit_price`, `revenue_account_id`, `taxable` (0/1), `movement_id` (nullable → the inventory movement booked at issue).
- `sales_payments`: `id`, `invoice_id`, `date`, `amount` (cash received), `account_id`, `deduction_amount` (default 0), `deduction_account_id`, `reference`, `journal_entry_id`, `ar_line_id` (the receivable credit line used in the settlement), `created_at`.

### Calculation (pure, `electron/salesCalc.ts`)

- Line subtotal = `round2(quantity × unit_price)`; invoice subtotal = Σ line subtotals; taxable base = Σ taxable line subtotals; `tax = round2(base × tax_rate)`; `total = round2(subtotal + tax)`. Quantities to 4 decimals, money to whole cents.
- Number = `FP-<year of invoice date>-<NNNN>`, NNNN = highest existing sequence for that company and year + 1, 4 digits, zero-padded.
- Status from `total`, settled amount, `due_date` and today: `Lunas` when outstanding ≤ 0.005; `Sebagian dibayar` when something is settled but not all; `Terbit` otherwise; `overdue` is a separate flag (outstanding > 0 and due date before today).

### Rules

- A draft needs a customer (active party of type CUSTOMER or BOTH in the company), a valid date and due date (≥ date), and ≥ 1 line with a non-empty description, quantity > 0, unit price ≥ 0 and an active non-header INCOME revenue account of the company. A line with an inventory item uses that company's active item and a whole or fractional quantity ≤ stock at issue.
- **Issue** (all in one transaction): requires a draft, `assertNotLocked` on the date, an active non-header `AR_CONTROL` account (first by code; refusal text tells the user to mark one in Pelanggan & Pemasok), a `PPN_KELUARAN` account when tax > 0, total > 0. Number assigned if the invoice has none. For each line with an item, in order: `postInventoryMovement` OUT dated the invoice date with reference = invoice number (refused when stock is short or the date is before the item's latest movement). Then the sales journal (posted, `ADJUSTMENT`, entry number = invoice number, reference = invoice number): Dr AR (total; customer, due date), Cr revenue per line, Cr PPN Keluaran. Stores totals, `journal_entry_id`, `ar_line_id`, line `movement_id`s; audit log `CREATE`.
- **Cancel issue**: refused when any settlement touches the invoice's AR line (payments, or allocations made by hand in Pelanggan & Pemasok — the message says cancel them first), when the period is closed, or when a later inventory movement exists for one of its items. Otherwise removes the stock movements (and their journals), the sales journal, clears the issue fields and returns the invoice to `DRAFT` (it keeps its number). Audit log `DELETE`.
- **Pay**: requires an issued invoice, `assertNotLocked` on the date, a date not before the invoice date, `amount > 0` (or a deduction > 0), `amount + deduction ≤ outstanding` (never an overpayment), an active non-header account of the company for the cash side (not the AR or PPN account) and, when `deduction > 0`, a deduction account (active, non-header, not the AR account). Posts `TRM-<yyyymmdd>-<id6>`: Dr cash account (amount), Dr deduction account (deduction), Cr AR (amount + deduction, customer set). Inserts one settlement of amount + deduction between the invoice's AR line and this credit line. Audit `CREATE`.
- **Cancel payment**: removes its journal (settlement cascades); `assertNotLocked`; audit `DELETE`.
- **Delete** only drafts.
- **Outstanding** of an issued invoice = `total` − Σ settlements whose `origin_line_id` is the invoice's AR line (so allocations made by hand count too).

### Screens

- Sidebar **Penjualan** (`/sales`) after Pelanggan & Pemasok: list (number, date, customer, total, outstanding, status badge, overdue marker), status filter (Semua / Draf / Belum lunas / Lunas), search by number or customer; **Faktur Baru**.
- **Faktur** dialog: customer, date, terms (days; fills the due date from the customer's `payment_terms_days`, due date editable), PPN rate (default company rate), lines table (item picker optional — choosing an item fills description and offers its stock; revenue account select; PPN checkbox), live totals, notes; Save draft.
- **Detail** dialog: header with status, lines, totals, payments list (cancel each), actions: Terbitkan, Batalkan Penerbitan, Terima Pembayaran, Cetak / PDF, Edit and Hapus (draft only).
- **Terima Pembayaran** dialog: date, amount (default outstanding), received-in account (cash/bank), optional deduction (amount + account), reference; shows what is left after.
- The notice for "no active company" as on the other pages.

### Documentation

Handbook chapter `harian/penjualan` (setup: AR and PPN accounts, revenue accounts; draft → issue → payment; inventory lines; PPN; cancelling; printing; limits) added to `REQUIRED`; a FAQ line and glossary terms (Faktur, Piutang Usaha already exists?, PPN Keluaran); Guide entry `page.sales`; `harian/piutang-utang` gets a pointer that invoices made in Penjualan show up there.

## Left to the builder

Column names beyond those above, dialog layout and wording, the invoice HTML layout (A4, company header, customer, lines table, totals, notes, bank details are not included), query shape for the invoice list, and Guide text. Follow the neighbouring pages (Persediaan, Aset Tetap).

## Success

A user marks the AR and PPN accounts, creates a customer, makes an invoice of 10 × Rp 100.000 with PPN 11%, issues it (number `FP-2026-0001`, receivable Rp 1.110.000, revenue Rp 1.000.000, PPN Rp 110.000), receives Rp 500.000 then the rest, and sees it become Lunas, with Aging Piutang empty for that customer and the trial balance balanced. An invoice with a stock item reduces stock and books HPP; cancelling it brings the stock back. Wrong input is refused with a clear message and writes nothing.
