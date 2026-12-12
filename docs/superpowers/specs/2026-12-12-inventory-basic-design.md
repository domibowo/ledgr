# Persediaan dasar (barang dagang) — design

Status: approved by the user in conversation on 2026-12-12 ("lanjutkan" to the design stated in chat). Not committed yet (the user commits on request).

## Intent and why

Ledgr has no inventory: "Persediaan Barang" is one ordinary account and a note in the financial statements. Stock is typed in by hand as journals, with no quantities, so no cost of goods sold (HPP) can be computed from anything.

The user is showing Ledgr to their father, an accountant for several foreign-owned companies in Indonesia. A trading business needs to know, per item, how many are in stock, what they cost, and what a sale cost the business. This adds a basic inventory module for **trading goods** (bought, then sold). The stock side and the cost side are automatic; revenue stays as it is today.

## Goals

- A list of items (code, name, unit) with their inventory account and HPP account.
- Three kinds of movement per item: **masuk** (purchase or opening balance), **keluar** (sale or use), **penyesuaian** (stocktake difference, gain or loss).
- Every movement creates one **posted journal entry** itself, so the ledger, trial balance and reports pick it up without further work.
- Cost by **weighted average** (rata-rata tertimbang), the method PSAK 14 allows besides FIFO.
- A stock report: quantity, average cost and value per item at a date, and a **reconciliation** line against the ledger balance of the inventory accounts.
- Works in the desktop app and the web edition (same handlers, same SQLite).

## Non-goals

FIFO; production (bills of materials, work in progress, finished goods); selling prices, sales invoices or revenue entries; several warehouses; batch/serial numbers; barcodes; net-realisable-value write-downs; foreign currency; Excel import of items. Each can follow later; none is needed for the first version.

## Anti-goals (a failure even if it "works")

- Stock value that silently disagrees with the Buku Besar. The report must show the difference when there is one (manual journals on the inventory account), never hide it.
- A cost that changes after the journal for it is posted (backdated purchase changing earlier sales' HPP).
- Negative stock.

## Constraints from the codebase

- `journal_entries.entry_type` has a CHECK for `MANUAL | IMPORT | RECURRING | ADJUSTMENT`. SQLite cannot alter a CHECK without rebuilding the table, so inventory journals use `ADJUSTMENT` with a number prefix `PERS-`, as fixed assets do (`PENYST-`, `PELEPASAN-`).
- Posted journals created by a handler are written directly with SQL (see `electron/ipc/fixedAssets.ts`): entry, lines, audit-log row, all in one transaction, after `assertNotLocked(db, companyId, date, label)` from `electron/ipc/periods.ts`.
- A line on a receivable/payable control account may carry a party; `resolveLineParties` (`electron/ipc/journal.ts`) validates it. A purchase on credit therefore uses the Utang Usaha account plus a vendor.
- New handlers are registered in both `electron/main.ts` and `web/handlers.ts`; a renderer call needs entries in `electron/bridge.ts`, `electron/electron-env.d.ts`, `src/lib/db.ts`.
- Handbook: a new chapter must be added to `REQUIRED` in `handbook/docs.test.ts`; Guide entries need `handbook` links that exist.
- The app commits nothing by itself; migrations are numbered steps in `electron/db.ts` (next is `023`).

## Approaches considered

1. **Movements table, cost computed when a movement is saved (chosen).** Each movement stores the quantity and value *after* it, so current stock is the last row and the cost of a sale is fixed at the moment it is saved. Simple, auditable, matches how fixed-asset depreciation and disposal already work. Trade-off: movements cannot be inserted before the item's latest one (see rules).
2. **Recompute everything from the movement history on every read.** Allows backdating freely, but a backdated purchase would change the cost of sales whose journals are already posted. That breaks the second anti-goal.
3. **Add item and quantity columns to `journal_lines`.** Makes every journal able to carry stock, but touches the core journal form and every report, and invites stock that disagrees with the ledger. Too invasive for a first version.

Costing: weighted *moving* average (recomputed after each purchase). FIFO is not built because it needs cost layers and is rarely what small companies use; adding it later is possible because each movement keeps its own value.

## Design

### Data (migration `023_inventory`)

- `inventory_items`: `id`, `company_id`, `code`, `name`, `unit`, `inventory_account_id`, `cogs_account_id`, `is_active`, `created_at`; unique `(company_id, code)`.
- `inventory_movements`: `id`, `company_id`, `item_id`, `date`, `kind` (`IN` | `OUT` | `ADJUST_IN` | `ADJUST_OUT`), `quantity` (> 0), `unit_cost`, `total_cost`, `qty_after`, `value_after`, `counter_account_id`, `party_id`, `reference`, `description`, `journal_entry_id`, `created_at`.

### Costing rules (pure arithmetic, `electron/inventoryCosting.ts`)

- Quantities are rounded to 4 decimals, money to whole cents.
- **Purchase / adjust-in:** value grows by `round2(quantity × unit_cost)`; average = value ÷ quantity on hand.
- **Sale / adjust-out:** cost = `round2(value_after_previous × quantity ÷ on_hand)`; when the quantity taken equals the quantity on hand the cost is the whole remaining value, so stock at zero always has value zero and cents never drift.
- Stock may not go negative: a movement that takes more than is on hand is refused.
- Adjust-in (stock found) is valued at the current average cost (or, with nothing on hand, at a unit cost the user gives).

### Journals created by a movement (entry type `ADJUSTMENT`, posted, number `PERS-<yyyymmdd>-<id6>`)

| Kind | Debit | Credit |
|---|---|---|
| Masuk | the item's inventory account | the counter account chosen (Kas/Bank, Utang Usaha with a vendor, Modal for an opening balance, …) |
| Keluar | the item's HPP account | the item's inventory account |
| Penyesuaian, found | the inventory account | the "akun selisih" chosen |
| Penyesuaian, lost | the "akun selisih" chosen | the inventory account |

### Rules

- A movement is dated on or after the item's latest movement; a closed period refuses it (`assertNotLocked`). This is what keeps costs already booked from changing.
- Only an item's **latest** movement can be cancelled (its journal is deleted, audit-logged); to correct an older one, cancel back to it.
- An item with movements cannot be deleted (deactivate it) and its inventory/HPP accounts cannot be changed.
- Accounts: the inventory account must be an active, non-header Asset account; the HPP account an active, non-header Expense account; the counter and "akun selisih" accounts active and non-header, never the item's inventory account.
- A purchase's counter account on a payable control account takes an optional vendor, validated like any journal line.

### Screens

- New sidebar entry **Persediaan** (`/inventory`), placed after Pelanggan & Pemasok.
- **Barang** table: code, name, unit, stock, average cost, value, status; actions Masuk / Keluar / Sesuaikan / Riwayat / Nonaktifkan; a button Tambah Barang. Totals row.
- A movement dialog: item, date, quantity, unit cost (for masuk), counter account (masuk, penyesuaian), vendor (when the counter account is a payable), reference, note; shows the total and the journal that will be created.
- **Riwayat** dialog per item: its movements with the running quantity and value, and Batalkan on the latest one.
- **Laporan stok**: as-of date; per item quantity, average cost, value; total value against the ledger balance of the item inventory accounts, with the difference shown.
- The notice for "no active company" as on the other pages.

### Documentation

Handbook chapter `harian/persediaan` (what it is, how to set up, purchase/sale/adjustment, the report, correcting, limits), `REQUIRED` entry, FAQ line; Guide entry `page.inventory`; the existing aset-tetap and "Dari Excel ke Ledgr" chapters are not changed.

## Left to the builder

Exact table/column naming beyond the above, dialog layout and wording, how the as-of ledger balance is queried (it must treat drafts the same way the reports do), and the Guide text. Choose what matches the neighbouring pages.

## Success

A user can set up an item, buy 10 at 1,000 and 10 at 1,200, sell 5, and see stock 15, average 1,100, HPP 5,500, a trial balance that balances, and a stock report whose value equals the ledger balance. Wrong input is refused with a clear message and writes nothing.
