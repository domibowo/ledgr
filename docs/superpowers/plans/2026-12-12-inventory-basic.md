# Persediaan dasar (barang dagang) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a basic inventory module for trading goods: items, purchase/sale/adjustment movements that post their own journals at weighted-average cost, and a stock report reconciled to the ledger.

**Architecture:** One pure costing module (`electron/inventoryCosting.ts`) does all arithmetic. One IPC module (`electron/ipc/inventory.ts`) owns two new tables and writes posted `ADJUSTMENT` journals directly with SQL, the way `electron/ipc/fixedAssets.ts` does. A new `/inventory` page (items table, movement dialog, history dialog, stock report) talks to it through the usual bridge. Handlers run unchanged in the desktop app and the web edition.

**Tech Stack:** TypeScript, Electron IPC + better-sqlite3 (web edition: SQLite WASM through the same handlers), React 18, vitest (`yarn test`, and `yarn test:web` for `web/web.webtest.ts`), Docusaurus handbook.

**Spec:** `docs/superpowers/specs/2026-12-12-inventory-basic-design.md`

## Global Constraints

- **Do not commit.** The user asks for commits explicitly ("commit ke development, lalu merge ke main dan push"). Leave all work uncommitted; record test results in the ledger instead of commit ranges.
- Costing is **weighted moving average**; quantities round to **4 decimals**, money to **whole cents** (`Math.round((n + Number.EPSILON) * 100) / 100`).
- Inventory journals: `entry_type = 'ADJUSTMENT'` (the table's CHECK only allows `MANUAL | IMPORT | RECURRING | ADJUSTMENT`), posted, entry number `PERS-<yyyymmdd>-<movementId first 6 chars>`.
- A movement is dated **on or after the item's latest movement**; `assertNotLocked(db, companyId, date, label)` from `electron/ipc/periods.ts` guards closed periods. Only an item's **latest** movement can be cancelled.
- **Stock never goes negative.** An item with movements cannot be deleted and its inventory/HPP accounts cannot change.
- Account rules: inventory account = active, non-header **ASSET**; HPP account = active, non-header **EXPENSE**; counter and "akun selisih" accounts active, non-header, never the item's inventory account; all in the item's company.
- Ledger balance for reconciliation counts **every** journal entry dated `<= asOf` (drafts included), exactly like `queryBalanceSheet` in `electron/ipc/reports.ts`.
- UI text is Indonesian first via `t('id', 'en')` from `useTranslation()`; error messages thrown by handlers are Indonesian.
- Web tests use dates in **2027**: the demo company has closed periods in early 2026.
- Migration is numbered **`023_inventory`** (next after `022_asset_disposal` in `electron/db.ts`).
- Verification commands (all must stay green): `yarn -s test`, `yarn -s test:web`, `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s lint` (7 existing warnings, 0 errors is the baseline), `yarn -s handbook:test`, `yarn -s handbook:build`.
- Windows/macOS quirk: `sed -i` needs a backup suffix on macOS; edit with python or the Edit tool.

## Review Focus

1. A purchase or sale dated before the item's latest movement is refused and writes nothing (it would change costs already booked). → Task 3 test.
2. Selling more than is on hand is refused; selling exactly what is on hand leaves value exactly 0, also with fractional quantities and prices that do not divide evenly. → Task 1 and Task 3 tests.
3. A movement, or the cancelling of one, in a closed period is refused. → Task 3 test.
4. A manual journal on the inventory account makes the stock report show a difference against the ledger instead of hiding it; drafts count like they do in the reports. → Task 4 test.
5. Items and accounts of another company are not usable: an account or vendor from company B on company A's item/movement is refused. → Task 2 and Task 3 tests.

---

### Task 1: Costing core (pure arithmetic)

**Files:**
- Create: `electron/inventoryCosting.ts`
- Test: `electron/inventoryCosting.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type StockState = { quantity: number; value: number }
  export type MovementKind = 'IN' | 'OUT' | 'ADJUST_IN' | 'ADJUST_OUT'
  export const round2: (n: number) => number
  export const round4: (n: number) => number
  export function averageCost(s: StockState): number            // 0 when nothing on hand
  export function applyMovement(
    state: StockState,
    m: { kind: MovementKind; quantity: number; unitCost?: number },
  ): { unitCost: number; totalCost: number; after: StockState }
  ```
  `applyMovement` is pure and throws `Error` with Indonesian messages: quantity not a finite number > 0 → `/jumlah/i`; taking more than on hand → `/stok tidak cukup/i`; `IN` without `unitCost > 0` → `/biaya/i`; `ADJUST_IN` with nothing on hand and no `unitCost > 0` → `/biaya/i`.

- [ ] **Step 1: Write the failing tests** (`electron/inventoryCosting.test.ts`) with these cases and assertions:
  - purchase 10 @ 1000 then 10 @ 1200 from `{0,0}` → state `{ quantity: 20, value: 22000 }`, `averageCost` 1100.
  - then sale of 5 → `totalCost` 5500, `unitCost` 1100, `after` `{ 15, 16500 }`.
  - then sale of the remaining 15 → `totalCost` 16500, `after` `{ 0, 0 }`.
  - fractional: buy 3 @ 333.33 (`totalCost` 999.99), sell 1 → 333.33, sell the remaining 2 → 666.66 and `after.value` 0.
  - quantity 0.1 + 0.2 accumulates to exactly 0.3 (round4).
  - `ADJUST_IN` of 3 on `{15, 16500}` → `totalCost` 3300 (current average); `ADJUST_IN` on `{0,0}` without `unitCost` throws `/biaya/i`, with `unitCost: 50` gives `totalCost` = `round2(qty*50)`.
  - `ADJUST_OUT` behaves like `OUT`.
  - `OUT` of 16 on `{15, 16500}` throws `/stok tidak cukup/i`; quantity `0`, `-1`, `NaN`, `Infinity` throw `/jumlah/i`; `IN` without `unitCost` throws `/biaya/i`.
  - conservation, over a deterministic loop of 200 mixed `IN`/`OUT` steps with awkward prices (e.g. 7.77, 13.13, 0.01): quantity and value never go negative, and `sum(IN totalCost) − sum(OUT totalCost) === final value` to the cent.

- [ ] **Step 2: Run** `yarn -s vitest run electron/inventoryCosting.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `electron/inventoryCosting.ts` per the Interfaces. Rules: `IN`/`ADJUST_IN` add `round2(quantity × unitCost)` to value (for `ADJUST_IN` with stock on hand the unit cost is `averageCost(state)`); `OUT`/`ADJUST_OUT` cost is the **whole remaining value** when `quantity === on hand`, else `round2(value × quantity ÷ on hand)`; returned `unitCost` is `round4(totalCost ÷ quantity)` for outflows.

- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 2: Tables and item handlers

**Files:**
- Modify: `electron/db.ts` (append migration `023_inventory` after `022_asset_disposal`)
- Create: `electron/ipc/inventory.ts`
- Modify: `electron/main.ts` (import + call `registerInventoryHandlers()` next to `registerFixedAssetHandlers()`), `web/handlers.ts` (same)
- Test: `web/web.webtest.ts` (new `it` blocks before `'exports Excel as a download'`)

**Interfaces:**
- Consumes: nothing from earlier tasks yet.
- Produces (channels, all invoked via `call('channel', ...)` in web tests):
  - `inventory:items(companyId: string)` → `ItemRow[]` where
    `ItemRow = { id, company_id, code, name, unit, inventory_account_id, cogs_account_id, is_active: number, quantity: number, avgCost: number, value: number, lastMovementDate: string | null, hasMovements: boolean }`. Ordered by `code`. `quantity`/`value` come from the latest movement's `qty_after`/`value_after` (0 when none).
  - `inventory:item-save(input: { id?: string; company_id: string; code: string; name: string; unit: string; inventory_account_id: string; cogs_account_id: string; is_active?: boolean })` → `{ ok: true; id: string }`. Creates when `id` is absent, else updates.
  - `inventory:item-delete(id: string)` → `{ ok: true }`.
- Tables (migration `023_inventory`):
  - `inventory_items(id TEXT PK, company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, code TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL, inventory_account_id TEXT NOT NULL REFERENCES accounts(id), cogs_account_id TEXT NOT NULL REFERENCES accounts(id), is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(company_id, code))`.
  - `inventory_movements(id TEXT PK, company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES inventory_items(id), date TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('IN','OUT','ADJUST_IN','ADJUST_OUT')), quantity REAL NOT NULL CHECK(quantity > 0), unit_cost REAL NOT NULL, total_cost REAL NOT NULL, qty_after REAL NOT NULL, value_after REAL NOT NULL, counter_account_id TEXT REFERENCES accounts(id), party_id TEXT, reference TEXT, description TEXT, journal_entry_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))` plus an index on `(item_id, date)`.

- [ ] **Step 1: Write failing web tests** (names and assertions):
  - `'inventory items: create, list, update, and refuse bad accounts and a duplicate code'`: pick, from `accounts:list`, an active non-header ASSET account (not CASH_BANK) as inventory and an EXPENSE account as HPP. Save `{code:'BRG-001', name:'Kertas A4', unit:'rim'}` → `ok`; `inventory:items` lists it with `quantity 0, value 0, avgCost 0, lastMovementDate null, hasMovements false`. Update its name → listed with the new name. Refused (each `rejects.toThrow`): same code again `/kode barang sudah dipakai/i`; empty name/unit/code `/wajib/i`; an INCOME account as HPP `/hpp/i`; an EXPENSE account as inventory `/persediaan/i`; a non-existent account id `/akun/i`.
  - `'inventory items are per company: accounts from another company are refused, and an item can be deleted while it has no movements'`: create a second company with `companies:create` (see how other web tests or `electron/ipc/companies.ts` shape the input) and one account in it; saving an item for company C using that account throws `/akun/i`; `inventory:items` for the second company is `[]`; deleting an item with no movements succeeds and it disappears from the list.

- [ ] **Step 2: Run** `yarn -s test:web`. Expected: the new tests FAIL (channel not available).

- [ ] **Step 3: Add migration `023_inventory`** with the DDL above.

- [ ] **Step 4: Implement `registerInventoryHandlers()`** in `electron/ipc/inventory.ts` with the three channels; trim strings; messages: `'Kode barang sudah dipakai.'`, `'Kode, nama, dan satuan barang wajib diisi.'`, `'Akun persediaan harus akun aset yang aktif dan bukan akun header di perusahaan ini.'`, `'Akun HPP harus akun beban yang aktif dan bukan akun header di perusahaan ini.'`. Updating an item that has movements must keep `inventory_account_id`/`cogs_account_id` unchanged: throw `'Akun barang yang sudah punya mutasi tidak bisa diubah.'` when they differ. `item-delete` refuses with `'Barang ini sudah punya mutasi dan tidak bisa dihapus. Nonaktifkan saja.'` (tested in Task 3). Use a small local helper `accountUsable(db, companyId, accountId, types?)` that Task 3 reuses.

- [ ] **Step 5: Register** the handlers in `electron/main.ts` and `web/handlers.ts`.

- [ ] **Step 6: Run** `yarn -s test:web` and `yarn -s tsc --noEmit -p tsconfig.json`. Expected: PASS, no type errors.

---

### Task 3: Movements, history, cancel

**Files:**
- Modify: `electron/ipc/inventory.ts`
- Test: `web/web.webtest.ts`

**Interfaces:**
- Consumes: `applyMovement`, `StockState`, `MovementKind` (Task 1); tables and `accountUsable` (Task 2); `assertNotLocked` (`electron/ipc/periods.ts`); `resolveLineParties` (`electron/ipc/journal.ts`); the audit-log insert pattern from `electron/ipc/fixedAssets.ts`.
- Produces:
  - `inventory:move(input: { item_id: string; kind: MovementKind; date: string; quantity: number; unit_cost?: number; counter_account_id?: string | null; party_id?: string | null; reference?: string | null; description?: string | null })` → `{ ok: true; id: string; entry_id: string; entry_number: string; totalCost: number; unitCost: number; quantity_after: number; value_after: number }`.
  - `inventory:history(itemId: string)` → `MovementRow[]` oldest first: `{ id, date, kind, quantity, unit_cost, total_cost, qty_after, value_after, counter_account_id, party_id, reference, description, journal_entry_id, entry_number, isLatest: boolean }`.
  - `inventory:cancel-last(movementId: string)` → `{ ok: true }`.

- [ ] **Step 1: Write failing web tests.**
  - `'inventory: purchases and a sale are costed at weighted average and post balanced journals'` — item "Kertas A4"/"rim". Purchase 10 @ 1000 on `2027-02-01` against a CASH_BANK account; purchase 10 @ 1200 on `2027-02-05` against the AP control account with a vendor (create via the parties handler); sale of 5 on `2027-02-10`. Assert: sale `totalCost` 5500, `unitCost` 1100; `inventory:items` row has `quantity 15, avgCost 1100, value 16500, lastMovementDate '2027-02-10', hasMovements true`; `journal:get(entry_id)` of the sale is posted, `entry_type 'ADJUSTMENT'`, number matches `/^PERS-20270210-/`, with a DEBIT of 5500 on the HPP account and a CREDIT of 5500 on the inventory account; the credit purchase's counter line carries the vendor `party_id`; for every movement journal debits equal credits.
  - `'inventory: adjustments value found stock at the average cost and lost stock against the chosen account'` — `ADJUST_OUT` 1 with an EXPENSE "selisih" account → DEBIT selisih 1100, CREDIT inventory 1100; `ADJUST_IN` 2 → DEBIT inventory 2200, CREDIT the selisih account; `OUT`/`ADJUST` need no counter account except adjustments.
  - `'inventory refuses a wrong movement and writes nothing'` — each `rejects.toThrow` and `inventory:history` length and `journal:list` count unchanged afterwards: backdated purchase (date before the latest movement) `/sebelum mutasi terakhir/i`; sale of more than on hand `/stok tidak cukup/i`; quantity 0 `/jumlah/i`; purchase without unit cost `/biaya/i`; purchase without counter account `/akun lawan/i`; counter account equal to the inventory account `/akun lawan/i`; counter account from another company `/akun/i`; invalid or missing date `/tanggal/i`; inactive item `/nonaktif/i`.
  - `'inventory respects closed periods'` — create period "Mar 2027" (`2027-03-01`..`2027-03-31`) with `periods:create`, close it, a purchase dated `2027-03-05` throws `/sudah ditutup/i`; a movement dated `2027-02-20` is created, then a period covering `2027-02-20` is closed and `inventory:cancel-last` on it throws `/sudah ditutup/i`; reopen and delete the periods afterwards.
  - `'inventory: only the latest movement can be cancelled, and an item with movements cannot be deleted or re-accounted'` — cancelling the first movement while others exist throws `/hanya mutasi terakhir/i`; cancelling the latest removes its journal (`journal:get` → `null`), restores the previous `qty_after`/`value_after` in `inventory:items`, and the history shrinks by one; after cancelling everything the item can be deleted; with movements `inventory:item-delete` throws `/sudah punya mutasi/i` and `inventory:item-save` with a different `inventory_account_id` throws `/tidak bisa diubah/i`.

- [ ] **Step 2: Run** `yarn -s test:web`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement `inventory:move`** in one `db().transaction`: validate (item active and in a company; date well-formed and `>= latest movement date`; `assertNotLocked(db, companyId, date, 'Mutasi persediaan')`; counter account via `accountUsable`, required for `IN`, `ADJUST_IN`, `ADJUST_OUT`, ignored for `OUT`; `IN` needs `unit_cost > 0`) → `applyMovement` with the item's current state (latest movement's `qty_after`/`value_after`) → insert the posted `ADJUSTMENT` journal (entry, lines run through `resolveLineParties`, audit-log row) → insert the movement with `journal_entry_id`. Journal lines by kind: `IN` Dr inventory / Cr counter (the counter line carries `party_id`); `OUT` Dr item HPP / Cr inventory; `ADJUST_IN` Dr inventory / Cr counter; `ADJUST_OUT` Dr counter / Cr inventory. Descriptions: `Pembelian <name>`, `Penjualan (HPP) <name>`, `Penyesuaian stok <name>`. Messages (Indonesian): `'Tanggal mutasi tidak valid.'`, `'Tanggal tidak boleh sebelum mutasi terakhir barang ini (<date>).'`, `'Pilih akun lawan yang aktif, bukan header, dan bukan akun persediaan barang ini.'`, `'Barang ini nonaktif.'`.

- [ ] **Step 4: Implement `inventory:history`** (joins `journal_entries.entry_number`, marks the last row `isLatest`) and **`inventory:cancel-last`** (movement must be its item's latest; `assertNotLocked` on its date; delete its journal lines, entry and the movement; audit-log row with action `DELETE`, like Task `fixed-assets:cancel-disposal`).

- [ ] **Step 5: Run** `yarn -s test:web` and `yarn -s vitest run electron/inventoryCosting.test.ts`. Expected: PASS.

---

### Task 4: Stock report with ledger reconciliation

**Files:**
- Modify: `electron/ipc/inventory.ts`
- Test: `web/web.webtest.ts`

**Interfaces:**
- Consumes: tables and movements (Tasks 2–3).
- Produces: `inventory:report(companyId: string, asOf: string)` →
  ```ts
  { asOf: string
    rows: { item_id: string; code: string; name: string; unit: string; quantity: number; avgCost: number; value: number; inventory_account_id: string }[]
    totalValue: number
    accounts: { account_id: string; code: string; name: string; itemsValue: number; ledgerBalance: number; difference: number }[]
    ledgerTotal: number
    difference: number }   // ledgerTotal − totalValue, rounded to cents
  ```
  A row's figures are those after the item's last movement dated `<= asOf` (by date, then insertion order); an item with none yet has `quantity 0, value 0, avgCost 0`. Inactive items stay in the report when they still hold stock. `accounts` lists every distinct inventory account used by any item of the company; `ledgerBalance` is Σ debit − Σ credit over **all** journal entries dated `<= asOf` on that account (drafts included).

- [ ] **Step 1: Write failing web tests** `'inventory report: values at a date and reconciles with the ledger, showing a difference when a manual journal touched the inventory account'`: reuse the "Kertas A4" scenario in a fresh item/accounts. `asOf 2027-02-07` → `totalValue 22000`, row quantity 20, `avgCost 1100`; `asOf 2027-02-10` → `totalValue 16500`; for module-only journals `difference` is 0 and `accounts[0]` has `itemsValue === ledgerBalance` (the account must be one no earlier test touched, or compare the change); an item with no movement by `asOf` appears with zeros; then post a manual draft journal that debits the inventory account 1000 (`journal:upsert`, not posted) and the report's `difference` becomes 1000 and that account's `difference` 1000.

- [ ] **Step 2: Run** `yarn -s test:web`. Expected: FAIL.

- [ ] **Step 3: Implement `inventory:report`** as specified.

- [ ] **Step 4: Run** `yarn -s test:web`. Expected: PASS.

---

### Task 5: Renderer plumbing, navigation, Persediaan page with items

**Files:**
- Modify: `electron/bridge.ts`, `electron/electron-env.d.ts`, `src/lib/db.ts`, `src/App.tsx`, `src/components/Layout/Sidebar.tsx`, `src/guide/content.ts`
- Create: `src/pages/Inventory/index.tsx`, `src/pages/Inventory/ItemModal.tsx`
- Test: `src/guide/content.test.ts` (existing, must pass unchanged)

**Interfaces:**
- Consumes: the Task 2–4 channels.
- Produces:
  - Bridge methods (`electron/bridge.ts`, typed in `electron/electron-env.d.ts`): `listInventoryItems(companyId)`, `saveInventoryItem(input)`, `deleteInventoryItem(id)`, `moveInventory(input)`, `inventoryHistory(itemId)`, `cancelInventoryMove(movementId)`, `inventoryReport(companyId, asOf)` → channels `inventory:items`, `inventory:item-save`, `inventory:item-delete`, `inventory:move`, `inventory:history`, `inventory:cancel-last`, `inventory:report`.
  - In `src/lib/db.ts`: exported types `InventoryItem` (the `ItemRow` shape), `InventoryMovement` (the history row), `InventoryReport`, `InventoryMoveInput`, and `inventoryDb = { items, saveItem, deleteItem, move, history, cancelLast, report }`.
  - `Inventory` page component exported from `src/pages/Inventory/index.tsx`; `ItemModal({ companyId, accounts, item?, onClose, onSaved })`.
  - Guide entry `page.inventory` in `src/guide/content.ts`: `section: 'records'`, `route: '/inventory'`, `handbook: '/harian/persediaan'` (chapter written in Task 7), title `['Persediaan', 'Inventory']`, a `short` and a `long` explaining items, movements, average cost and the ledger reconciliation, in both languages; the page renders `<InfoTip id="page.inventory" />` next to its heading (the guide test requires every entry to be referenced).

- [ ] **Step 1: Wire the bridge, types and `inventoryDb`** (follow the `fixedAssetDb` pattern in `src/lib/db.ts`).

- [ ] **Step 2: Add the route and sidebar entry** — `{ to: '/inventory', icon: Package, label: 'Persediaan', labelEn: 'Inventory' }` right after `/parties` (import `Package` from `lucide-react`); route `inventory` in `src/App.tsx`.

- [ ] **Step 3: Build the page shell** following `src/pages/FixedAssets/index.tsx`: heading with InfoTip, `NoCompanyNotice` when no active company, two tabs **Barang** and **Laporan Stok** (the report tab is filled in Task 6; render a placeholder paragraph until then). **Barang** tab: table with code, name, unit, stock, average cost, value, status; a totals row; button **Tambah Barang** opening `ItemModal`; per-row actions limited to edit and deactivate/activate and delete (delete shown only when `hasMovements` is false). `ItemModal`: code, name, unit, inventory account (ASSET accounts), HPP account (EXPENSE accounts); when editing an item that has movements the two account selects are disabled with a hint. Show a hint when the chart has no EXPENSE account for HPP, pointing to the Buku Besar.

- [ ] **Step 4: Add the Guide entry** and the `InfoTip`.

- [ ] **Step 5: Verify** `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s eslint src/pages/Inventory src/guide`, `yarn -s vitest run src/guide`. Expected: clean, guide tests PASS (the handbook link test needs the chapter from Task 7: if it fails only for that reason, create the chapter file with the heading now and fill it in Task 7).

- [ ] **Step 6: Check in the browser** (`preview_start` with name `web`, a Playwright script run from `handbook/` as in earlier tasks): with no company the notice shows and the page does not break; after creating the sample company (Pengaturan → Data Contoh) add an item, see it listed with zeros, edit it, deactivate it, delete it. No console errors. Stop the server you started.

---

### Task 6: Movement dialog, history dialog, stock report tab

**Files:**
- Create: `src/pages/Inventory/MovementModal.tsx`, `src/pages/Inventory/HistoryModal.tsx`, `src/pages/Inventory/StockReport.tsx`
- Modify: `src/pages/Inventory/index.tsx`

**Interfaces:**
- Consumes: `inventoryDb`, `InventoryItem`, `InventoryMovement`, `InventoryReport` (Task 5); `applyMovement`, `averageCost` from `electron/inventoryCosting.ts` (Task 1; `src` already imports from `electron/` for pure modules, e.g. `electron/assetDisposal`).
- Produces: `MovementModal({ item, kind, accounts, parties, onClose, onDone })` with `kind: 'IN' | 'OUT' | 'ADJUST'` (the dialog chooses `ADJUST_IN`/`ADJUST_OUT` from a found/lost choice); `HistoryModal({ item, accounts, onClose, onChanged })`; `StockReport({ companyId })`.

- [ ] **Step 1: `MovementModal`** — fields: date (default today via `localToday()` from `src/utils/date`), quantity, unit cost (purchase only; for a found-stock adjustment shown and required only when nothing is on hand), counter account (purchase: any active non-header account except the item's inventory account; adjustment: the "akun selisih"), vendor select shown when the chosen counter account has `sub_type === 'AP_CONTROL'`, reference, note. A live summary uses `applyMovement` with the item's current state to show the total cost, the new stock and value, and the two journal lines that will be posted; if it throws, show its message and disable Save. A short line on a sale says revenue is recorded separately as a journal and this only books stock and HPP. The error text from the handler is shown inline.

- [ ] **Step 2: `HistoryModal`** — the item's movements, oldest first, with date, kind label (Masuk / Keluar / Penyesuaian +/−), quantity, unit cost, total, running stock and value, journal number; **Batalkan** appears only on the latest row (confirm first), calls `cancelLast`, then `onChanged`.

- [ ] **Step 3: `StockReport`** — as-of date input (default today), table per item (code, name, unit, quantity, average cost, value) with a total, and a reconciliation block: per inventory account its items' value, ledger balance and difference, and a total line. A non-zero difference is shown in the warning colour with a sentence that a manual journal on that account is the usual cause. Empty state when there are no items.

- [ ] **Step 4: Wire into the page** — per-row actions **Masuk**, **Keluar**, **Sesuaikan**, **Riwayat** (Keluar is disabled when stock is 0; Sesuaikan stays enabled because found stock can be booked at zero stock), the **Laporan Stok** tab renders `StockReport`; reload the items after every change.

- [ ] **Step 5: Verify** `yarn -s tsc --noEmit -p tsconfig.json` and `yarn -s eslint src/pages/Inventory`. Expected: clean.

- [ ] **Step 6: Check in the browser** against the sample company: create an item (inventory = an existing asset account, HPP = an expense account), buy 10 @ 1000 on credit from a vendor, buy 10 @ 1200 cash, sell 5 → the table shows stock 15, average 1,100, value 16,500; the Jurnal list has three `PERS-` entries; the report's total equals its ledger line (difference 0, or only the difference caused by journals already on that account); cancel the sale from Riwayat and the stock returns to 20; a sale of more than the stock shows the refusal inline; Keluar with stock 0 is disabled. Switch the language to English once and read the new dialogs for untranslated text. No console errors. Stop the server.

---

### Task 7: Handbook, Guide polish, full verification

**Files:**
- Create: `handbook/docs/harian/persediaan.mdx`
- Modify: `handbook/docs.test.ts` (add `'harian/persediaan'` to `REQUIRED`), `handbook/docs/referensi/pertanyaan-umum.mdx`, `handbook/docs/referensi/kamus-istilah.mdx`; search `handbook/docs` and `src/guide/content.ts` for any sentence claiming Ledgr has no inventory or that persediaan is only manual, and correct it.

**Interfaces:**
- Consumes: the finished feature (Tasks 1–6).

- [ ] **Step 1: Write the chapter** `harian/persediaan.mdx` in Indonesian, in the style of `harian/piutang-utang.mdx`: what it is (barang dagang, not production), setting up (accounts: inventory asset account and HPP expense account; the standard chart has Persediaan Barang 1-1200 and Harga Pokok Penjualan 5-1000), adding items, **Masuk** (purchase, opening balance), **Keluar** (sale: only stock and HPP, revenue stays a normal journal), **Sesuaikan** (stocktake), weighted-average cost with a worked example (10 @ 1,000 + 10 @ 1,200, sell 5 → HPP 5,500, stock 15 at 1,100), the Laporan Stok and the reconciliation, the rules (no negative stock, no movement before the latest one, closed periods, only the latest movement can be cancelled), and limits (no FIFO, production, selling prices, several warehouses). Use `:::caution` for the closed-period and the manual-journal-on-inventory-account notes. No `<Shot>` (no screenshot spec is added).

- [ ] **Step 2: Add** the chapter to `REQUIRED` in `handbook/docs.test.ts`; add a FAQ entry ("Apakah Ledgr mencatat persediaan?") and glossary terms (Persediaan, HPP, Rata-rata tertimbang, Stok opname) in the existing formats.

- [ ] **Step 3: Run** `yarn -s handbook:test` and `yarn -s handbook:build`. Expected: PASS, `[SUCCESS] Generated static files`. A broken-anchor warning counts as a failure.

- [ ] **Step 4: Full verification:** `yarn -s test`, `yarn -s test:web`, `yarn -s tsc --noEmit -p tsconfig.json`, `yarn -s lint` (7 warnings, 0 errors), `yarn -s vitest run src/guide`. Expected: all green; report the counts.

- [ ] **Step 5: Final read-through of the diff** for leftovers (debug output, unused imports, English text outside `t()`), confirm no file was committed, and stop any preview server you started.
