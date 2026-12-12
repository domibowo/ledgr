import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { backupBeforeMigration } from './dbBackup'
import { log } from './log'

let _db: Database.Database | null = null

export function getDbPath(): string {
  return path.join(app.getPath('userData'), 'data', 'ledgr.db')
}

export function getDb(): Database.Database {
  if (_db) return _db

  const dbDir = path.dirname(getDbPath())
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true })

  _db = new Database(getDbPath())
  _db.pragma('journal_mode = WAL')
  _db.pragma('foreign_keys = ON')

  migrate(_db)
  return _db
}

// Closes the live connection so its file can be safely overwritten (restore flow).
// getDb() will transparently reopen it on next call.
export function closeDb() {
  if (_db) {
    _db.close()
    _db = null
  }
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      name    TEXT NOT NULL UNIQUE,
      run_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  const ran = new Set(
    (db.prepare('SELECT name FROM migrations').all() as { name: string }[]).map(r => r.name)
  )

  const steps: { name: string; sql: string }[] = [
    {
      name: '001_companies',
      sql: `
        CREATE TABLE IF NOT EXISTS companies (
          id                 TEXT PRIMARY KEY,
          name               TEXT NOT NULL,
          legal_name         TEXT,
          npwp               TEXT,
          address            TEXT,
          phone              TEXT,
          email              TEXT,
          logo_path          TEXT,
          currency           TEXT NOT NULL DEFAULT 'IDR',
          fiscal_year_start  INTEGER NOT NULL DEFAULT 1,
          tax_rate           REAL NOT NULL DEFAULT 0.11,
          is_active          INTEGER NOT NULL DEFAULT 1,
          created_at         TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `,
    },
    {
      name: '002_accounts',
      sql: `
        CREATE TABLE IF NOT EXISTS accounts (
          id             TEXT PRIMARY KEY,
          company_id     TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          code           TEXT NOT NULL,
          name           TEXT NOT NULL,
          name_en        TEXT,
          type           TEXT NOT NULL CHECK(type IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
          sub_type       TEXT,
          parent_id      TEXT REFERENCES accounts(id),
          is_header      INTEGER NOT NULL DEFAULT 0,
          normal_balance TEXT NOT NULL CHECK(normal_balance IN ('DEBIT','CREDIT')),
          description    TEXT,
          is_active      INTEGER NOT NULL DEFAULT 1,
          created_at     TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(company_id, code)
        );
        CREATE INDEX IF NOT EXISTS idx_accounts_company ON accounts(company_id);
      `,
    },
    {
      name: '003_periods',
      sql: `
        CREATE TABLE IF NOT EXISTS periods (
          id          TEXT PRIMARY KEY,
          company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          name        TEXT NOT NULL,
          start_date  TEXT NOT NULL,
          end_date    TEXT NOT NULL,
          is_closed   INTEGER NOT NULL DEFAULT 0,
          closed_at   TEXT,
          created_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_periods_company ON periods(company_id);
      `,
    },
    {
      name: '004_journal_entries',
      sql: `
        CREATE TABLE IF NOT EXISTS journal_entries (
          id           TEXT PRIMARY KEY,
          company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          period_id    TEXT REFERENCES periods(id),
          entry_number TEXT NOT NULL,
          date         TEXT NOT NULL,
          description  TEXT NOT NULL,
          reference    TEXT,
          entry_type   TEXT NOT NULL DEFAULT 'MANUAL'
                         CHECK(entry_type IN ('MANUAL','IMPORT','RECURRING','ADJUSTMENT')),
          is_posted    INTEGER NOT NULL DEFAULT 0,
          posted_at    TEXT,
          created_by   TEXT,
          created_at   TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(company_id, entry_number)
        );
        CREATE INDEX IF NOT EXISTS idx_je_company_date ON journal_entries(company_id, date);
      `,
    },
    {
      name: '005_journal_lines',
      sql: `
        CREATE TABLE IF NOT EXISTS journal_lines (
          id          TEXT PRIMARY KEY,
          entry_id    TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
          account_id  TEXT NOT NULL REFERENCES accounts(id),
          type        TEXT NOT NULL CHECK(type IN ('DEBIT','CREDIT')),
          amount      REAL NOT NULL CHECK(amount >= 0),
          description TEXT,
          sort_order  INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_jl_entry ON journal_lines(entry_id);
        CREATE INDEX IF NOT EXISTS idx_jl_account ON journal_lines(account_id);
      `,
    },
    {
      name: '006_report_history',
      sql: `
        CREATE TABLE IF NOT EXISTS report_history (
          id           TEXT PRIMARY KEY,
          company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          report_type  TEXT NOT NULL,
          period_label TEXT NOT NULL,
          file_name    TEXT,
          file_path    TEXT,
          generated_at TEXT NOT NULL DEFAULT (datetime('now')),
          sent_to_email TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_rh_company ON report_history(company_id);
      `,
    },
    {
      // PPh Badan (corporate income tax) scheme, distinct from the pre-existing `tax_rate`
      // column which is used for PPN. Nullable — no line is shown on reports until set.
      name: '007_company_pph_scheme',
      sql: `ALTER TABLE companies ADD COLUMN pph_scheme TEXT;`,
    },
    {
      // Singleton row (id=1) holding SMTP settings. The password is encrypted with
      // Electron's safeStorage (OS keychain) before it ever reaches this table — the
      // plaintext password is never persisted to disk or sent back to the renderer.
      name: '008_smtp_config',
      sql: `
        CREATE TABLE IF NOT EXISTS smtp_config (
          id                 INTEGER PRIMARY KEY CHECK (id = 1),
          provider           TEXT,
          host               TEXT,
          port               INTEGER,
          secure             INTEGER NOT NULL DEFAULT 0,
          user               TEXT,
          password_encrypted BLOB,
          from_name          TEXT,
          from_email         TEXT,
          updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `,
    },
    {
      // report_history rows were never actually written by reports:export — add
      // period_month/period_year so a later "Kirim ulang" flow can regenerate with
      // the right date range instead of guessing from a free-text period label.
      name: '009_report_history_period',
      sql: `
        ALTER TABLE report_history ADD COLUMN period_month INTEGER;
        ALTER TABLE report_history ADD COLUMN period_year INTEGER;
      `,
    },
    {
      // Immutable change history for journal entries — posted entries can't be
      // silently edited/deleted (see journal:upsert/journal:delete), and every
      // create/update/delete/post/unpost is recorded here with a before/after
      // snapshot so bookkeeping stays defensible under UU KUP Pasal 28.
      name: '010_audit_log',
      sql: `
        CREATE TABLE IF NOT EXISTS audit_log (
          id              TEXT PRIMARY KEY,
          company_id      TEXT NOT NULL,
          entity_type     TEXT NOT NULL,
          entity_id       TEXT NOT NULL,
          entry_number    TEXT,
          action          TEXT NOT NULL CHECK(action IN ('CREATE','UPDATE','DELETE','POST','UNPOST')),
          snapshot_before TEXT,
          snapshot_after  TEXT,
          created_at      TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS idx_audit_company ON audit_log(company_id, created_at);
      `,
    },
    {
      // Supporting documents (receipt/invoice scans) attached to a journal entry.
      // The file itself lives on disk under userData/attachments/<entry_id>/ —
      // only the reference is stored here, matching the pattern already used
      // for report_history/file_path.
      name: '011_attachments',
      sql: `
        CREATE TABLE IF NOT EXISTS attachments (
          id            TEXT PRIMARY KEY,
          entry_id      TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
          company_id    TEXT NOT NULL,
          file_name     TEXT NOT NULL,
          stored_path   TEXT NOT NULL,
          mime_type     TEXT,
          size_bytes    INTEGER NOT NULL,
          uploaded_at   TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_attachments_entry ON attachments(entry_id);
      `,
    },
    {
      // Fixed asset register + monthly straight-line depreciation.
      name: '012_fixed_assets',
      sql: `
        CREATE TABLE IF NOT EXISTS fixed_assets (
          id                  TEXT PRIMARY KEY,
          company_id          TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          name                TEXT NOT NULL,
          category            TEXT,
          asset_account_id    TEXT NOT NULL REFERENCES accounts(id),
          depreciation_account_id TEXT NOT NULL REFERENCES accounts(id),
          accum_depr_account_id   TEXT NOT NULL REFERENCES accounts(id),
          acquisition_date    TEXT NOT NULL,
          acquisition_cost    REAL NOT NULL CHECK(acquisition_cost >= 0),
          salvage_value       REAL NOT NULL DEFAULT 0,
          useful_life_months  INTEGER NOT NULL CHECK(useful_life_months > 0),
          is_active           INTEGER NOT NULL DEFAULT 1,
          created_at          TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_fixed_assets_company ON fixed_assets(company_id);

        CREATE TABLE IF NOT EXISTS depreciation_entries (
          id           TEXT PRIMARY KEY,
          asset_id     TEXT NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
          period_month INTEGER NOT NULL,
          period_year  INTEGER NOT NULL,
          amount       REAL NOT NULL,
          journal_entry_id TEXT REFERENCES journal_entries(id),
          created_at   TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(asset_id, period_month, period_year)
        );
      `,
    },
    {
      // Budget vs. actual — one amount per account per month.
      name: '013_budgets',
      sql: `
        CREATE TABLE IF NOT EXISTS budget_lines (
          id           TEXT PRIMARY KEY,
          company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          account_id   TEXT NOT NULL REFERENCES accounts(id),
          period_month INTEGER NOT NULL,
          period_year  INTEGER NOT NULL,
          amount       REAL NOT NULL DEFAULT 0,
          created_at   TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(company_id, account_id, period_month, period_year)
        );
        CREATE INDEX IF NOT EXISTS idx_budget_company_period ON budget_lines(company_id, period_year, period_month);
      `,
    },
    {
      // Bank reconciliation: imported statement lines matched against Kas/Bank
      // journal_lines (accounts.sub_type = 'CASH_BANK', from the Cash Flow work).
      name: '014_bank_reconciliation',
      sql: `
        CREATE TABLE IF NOT EXISTS bank_statement_lines (
          id           TEXT PRIMARY KEY,
          company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          account_id   TEXT NOT NULL REFERENCES accounts(id),
          date         TEXT NOT NULL,
          description  TEXT NOT NULL,
          amount       REAL NOT NULL,
          matched_line_id TEXT REFERENCES journal_lines(id),
          created_at   TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_bank_lines_company ON bank_statement_lines(company_id, account_id, date);
      `,
    },
    {
      // Customers / vendors. One table with a type (a party can be both). Receivable and
      // payable balances are NOT stored here — they are derived from journal lines that
      // carry a party_id (see 016), so the journal stays the single source of truth.
      name: '015_parties',
      sql: `
        CREATE TABLE IF NOT EXISTS parties (
          id                  TEXT PRIMARY KEY,
          company_id          TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          type                TEXT NOT NULL CHECK(type IN ('CUSTOMER','VENDOR','BOTH')),
          name                TEXT NOT NULL,
          npwp                TEXT,
          address             TEXT,
          email               TEXT,
          phone               TEXT,
          payment_terms_days  INTEGER NOT NULL DEFAULT 30 CHECK(payment_terms_days >= 0),
          is_active           INTEGER NOT NULL DEFAULT 1,
          created_at          TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_parties_company ON parties(company_id, name);
      `,
    },
    {
      // Tags a journal line with the party it belongs to and, for receivable/payable
      // lines, when it falls due. Only meaningful on accounts whose sub_type is
      // AR_CONTROL / AP_CONTROL; journal:upsert clears both columns on any other line.
      // NULL party_id on a control-account line = "no party yet" (imports, history).
      name: '016_journal_line_party',
      sql: `
        ALTER TABLE journal_lines ADD COLUMN party_id TEXT REFERENCES parties(id);
        ALTER TABLE journal_lines ADD COLUMN due_date TEXT;
        CREATE INDEX IF NOT EXISTS idx_jl_party ON journal_lines(party_id);
      `,
    },
    {
      // Settles part of one receivable/payable "origin" line (an invoice) with part of one
      // opposite-side line (a receipt, payment or credit note). The open amount of a line is
      // its amount minus its allocations, so no status is stored anywhere and nothing can
      // drift. Both lines are guaranteed to be on posted entries when created, and unposting
      // such an entry is refused while allocations exist (journal:upsert re-creates lines on
      // edit, which would silently cascade-delete the allocations).
      name: '017_settlements',
      sql: `
        CREATE TABLE IF NOT EXISTS settlements (
          id               TEXT PRIMARY KEY,
          company_id       TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          party_id         TEXT NOT NULL REFERENCES parties(id),
          origin_line_id   TEXT NOT NULL REFERENCES journal_lines(id) ON DELETE CASCADE,
          settling_line_id TEXT NOT NULL REFERENCES journal_lines(id) ON DELETE CASCADE,
          amount           REAL NOT NULL CHECK(amount > 0),
          created_at       TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK(origin_line_id != settling_line_id)
        );
        CREATE INDEX IF NOT EXISTS idx_settlements_origin  ON settlements(origin_line_id);
        CREATE INDEX IF NOT EXISTS idx_settlements_settling ON settlements(settling_line_id);
        CREATE INDEX IF NOT EXISTS idx_settlements_party   ON settlements(company_id, party_id);
      `,
    },
    {
      // Recurring journals (rent, salaries, subscriptions …). A template holds the schedule and
      // the lines; nothing is generated in the background — the user is asked, and each due
      // date produces exactly one journal entry. recurring_runs records every date that has
      // been handled: entry_id is SET NULL when the generated entry is deleted, so declining an
      // occurrence (deleting its draft) is remembered and it does not come back.
      name: '018_recurring_journals',
      sql: `
        CREATE TABLE IF NOT EXISTS recurring_templates (
          id          TEXT PRIMARY KEY,
          company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          name        TEXT NOT NULL,
          description TEXT,
          frequency   TEXT NOT NULL CHECK(frequency IN ('WEEKLY','MONTHLY','QUARTERLY','YEARLY')),
          interval_n  INTEGER NOT NULL DEFAULT 1 CHECK(interval_n BETWEEN 1 AND 60),
          start_date  TEXT NOT NULL,
          end_date    TEXT,
          auto_post   INTEGER NOT NULL DEFAULT 0,
          is_active   INTEGER NOT NULL DEFAULT 1,
          created_at  TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_recurring_company ON recurring_templates(company_id, is_active);

        CREATE TABLE IF NOT EXISTS recurring_template_lines (
          id          TEXT PRIMARY KEY,
          template_id TEXT NOT NULL REFERENCES recurring_templates(id) ON DELETE CASCADE,
          account_id  TEXT NOT NULL REFERENCES accounts(id),
          type        TEXT NOT NULL CHECK(type IN ('DEBIT','CREDIT')),
          amount      REAL NOT NULL CHECK(amount >= 0),
          description TEXT,
          sort_order  INTEGER NOT NULL DEFAULT 0,
          party_id    TEXT REFERENCES parties(id)
        );
        CREATE INDEX IF NOT EXISTS idx_recurring_lines_tpl ON recurring_template_lines(template_id);

        CREATE TABLE IF NOT EXISTS recurring_runs (
          id          TEXT PRIMARY KEY,
          template_id TEXT NOT NULL REFERENCES recurring_templates(id) ON DELETE CASCADE,
          run_date    TEXT NOT NULL,
          entry_id    TEXT REFERENCES journal_entries(id) ON DELETE SET NULL,
          created_at  TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(template_id, run_date)
        );
      `,
    },
    {
      // Income-tax withholding (PPh 23 / 4(2)). The catalog (rates, tax object codes) is data the
      // user can edit; every withholding record is a snapshot of the type it used, so changing
      // the catalog later never rewrites what was already withheld. A record belongs to one
      // journal line (WITHHELD = credit on a PPH_PAYABLE account, RECEIVED = debit on a
      // PPH_PREPAID account); line_id has no FK because journal:upsert re-creates lines.
      name: '019_withholding',
      sql: `
        CREATE TABLE IF NOT EXISTS withholding_types (
          id                   TEXT PRIMARY KEY,
          company_id           TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          article              TEXT NOT NULL CHECK(article IN ('PPH23','PPH4_2')),
          name                 TEXT NOT NULL,
          rate                 REAL CHECK(rate IS NULL OR (rate >= 0 AND rate <= 100)),
          non_npwp_multiplier  REAL NOT NULL DEFAULT 1 CHECK(non_npwp_multiplier >= 1 AND non_npwp_multiplier <= 10),
          tax_object_code      TEXT,
          note                 TEXT,
          is_active            INTEGER NOT NULL DEFAULT 1,
          sort_order           INTEGER NOT NULL DEFAULT 0,
          created_at           TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_wh_types_company ON withholding_types(company_id, sort_order);

        CREATE TABLE IF NOT EXISTS withholdings (
          id               TEXT PRIMARY KEY,
          company_id       TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          direction        TEXT NOT NULL CHECK(direction IN ('WITHHELD','RECEIVED')),
          entry_id         TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
          line_id          TEXT,
          type_id          TEXT NOT NULL REFERENCES withholding_types(id),
          article          TEXT NOT NULL,
          type_name        TEXT NOT NULL,
          tax_object_code  TEXT,
          party_id         TEXT REFERENCES parties(id) ON DELETE SET NULL,
          party_name       TEXT,
          party_npwp       TEXT,
          date             TEXT NOT NULL,
          masa             TEXT NOT NULL,
          base             REAL NOT NULL CHECK(base > 0),
          rate             REAL NOT NULL,
          tax              REAL NOT NULL CHECK(tax > 0),
          proof_number     TEXT,
          proof_date       TEXT,
          created_at       TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_wh_company_masa ON withholdings(company_id, direction, masa);
        CREATE INDEX IF NOT EXISTS idx_wh_entry ON withholdings(entry_id);
      `,
    },
    {
      // Payroll with PPh 21. An employee row holds the standing monthly amounts; a run (one per month) holds
      // the computed lines. The opening table carries what was paid/withheld before the company's first run in
      // Ledgr, which the December (last-month) calculation needs.
      name: '020_payroll',
      sql: `
        CREATE TABLE IF NOT EXISTS employees (
          id                 TEXT PRIMARY KEY,
          company_id         TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          name               TEXT NOT NULL,
          tin                TEXT,
          ptkp_status        TEXT NOT NULL CHECK(ptkp_status IN ('TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3')),
          start_date         TEXT NOT NULL,
          end_date           TEXT,
          new_resident       INTEGER NOT NULL DEFAULT 0,
          base_salary        REAL NOT NULL DEFAULT 0 CHECK(base_salary >= 0),
          fixed_allowance    REAL NOT NULL DEFAULT 0 CHECK(fixed_allowance >= 0),
          employer_insurance REAL NOT NULL DEFAULT 0 CHECK(employer_insurance >= 0),
          employee_pension   REAL NOT NULL DEFAULT 0 CHECK(employee_pension >= 0),
          zakat              REAL NOT NULL DEFAULT 0 CHECK(zakat >= 0),
          other_deduction    REAL NOT NULL DEFAULT 0 CHECK(other_deduction >= 0),
          is_active          INTEGER NOT NULL DEFAULT 1,
          note               TEXT,
          created_at         TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_employees_company ON employees(company_id, name);

        CREATE TABLE IF NOT EXISTS employee_opening (
          employee_id   TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
          year          INTEGER NOT NULL,
          through_month INTEGER NOT NULL CHECK(through_month BETWEEN 1 AND 11),
          gross         REAL NOT NULL DEFAULT 0,
          pension       REAL NOT NULL DEFAULT 0,
          zakat         REAL NOT NULL DEFAULT 0,
          tax           REAL NOT NULL DEFAULT 0,
          PRIMARY KEY (employee_id, year)
        );

        CREATE TABLE IF NOT EXISTS payroll_settings (
          company_id           TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
          expense_account_id   TEXT REFERENCES accounts(id),
          pph21_account_id     TEXT REFERENCES accounts(id),
          deduction_account_id TEXT REFERENCES accounts(id),
          pay_account_id       TEXT REFERENCES accounts(id)
        );

        CREATE TABLE IF NOT EXISTS payroll_runs (
          id         TEXT PRIMARY KEY,
          company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          masa       TEXT NOT NULL,
          pay_date   TEXT NOT NULL,
          status     TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','POSTED')),
          entry_id   TEXT REFERENCES journal_entries(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          posted_at  TEXT,
          UNIQUE(company_id, masa)
        );

        CREATE TABLE IF NOT EXISTS payroll_lines (
          id                 TEXT PRIMARY KEY,
          run_id             TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
          employee_id        TEXT NOT NULL REFERENCES employees(id),
          employee_name      TEXT NOT NULL,
          tin                TEXT,
          ptkp_status        TEXT NOT NULL,
          category           TEXT NOT NULL,
          base_salary        REAL NOT NULL DEFAULT 0,
          allowance          REAL NOT NULL DEFAULT 0,
          overtime           REAL NOT NULL DEFAULT 0,
          bonus              REAL NOT NULL DEFAULT 0,
          employer_insurance REAL NOT NULL DEFAULT 0,
          gross              REAL NOT NULL DEFAULT 0,
          employee_pension   REAL NOT NULL DEFAULT 0,
          zakat              REAL NOT NULL DEFAULT 0,
          other_deduction    REAL NOT NULL DEFAULT 0,
          method             TEXT NOT NULL CHECK(method IN ('TER','LAST_MONTH')),
          ter_rate           REAL,
          pph21              REAL NOT NULL DEFAULT 0,
          net_pay            REAL NOT NULL DEFAULT 0,
          detail             TEXT,
          UNIQUE(run_id, employee_id)
        );
        CREATE INDEX IF NOT EXISTS idx_payroll_lines_employee ON payroll_lines(employee_id);
      `,
    },
    {
      // What the Coretax PPh 21 files need that payroll did not keep yet: nationality/passport and position of an
      // employee, and the bukti potong number (issued by Coretax) of a payroll line.
      name: '021_payroll_coretax',
      sql: `
        ALTER TABLE employees ADD COLUMN foreign_national INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE employees ADD COLUMN passport TEXT;
        ALTER TABLE employees ADD COLUMN position TEXT;
        ALTER TABLE payroll_lines ADD COLUMN proof_number TEXT;
        ALTER TABLE payroll_lines ADD COLUMN proof_date TEXT;
      `,
    },
    {
      // Disposing of (selling / scrapping) a fixed asset: when, what was received, the book value at that moment, and
      // the journal entry that booked it (so it can be cancelled again).
      name: '022_asset_disposal',
      sql: `
        ALTER TABLE fixed_assets ADD COLUMN disposed_date TEXT;
        ALTER TABLE fixed_assets ADD COLUMN disposal_proceeds REAL;
        ALTER TABLE fixed_assets ADD COLUMN disposal_book_value REAL;
        ALTER TABLE fixed_assets ADD COLUMN disposal_journal_id TEXT;
      `,
    },
    {
      // Basic inventory for trading goods. An item names its inventory (asset) and cost-of-goods-sold (expense)
      // accounts. Every stock movement (purchase, sale, adjustment) books its own journal entry and stores the
      // quantity and value left after it, so an item's current stock is simply its latest movement.
      name: '023_inventory',
      sql: `
        CREATE TABLE IF NOT EXISTS inventory_items (
          id                   TEXT PRIMARY KEY,
          company_id           TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          code                 TEXT NOT NULL,
          name                 TEXT NOT NULL,
          unit                 TEXT NOT NULL,
          inventory_account_id TEXT NOT NULL REFERENCES accounts(id),
          cogs_account_id      TEXT NOT NULL REFERENCES accounts(id),
          is_active            INTEGER NOT NULL DEFAULT 1,
          created_at           TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(company_id, code)
        );
        CREATE TABLE IF NOT EXISTS inventory_movements (
          id                 TEXT PRIMARY KEY,
          company_id         TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          item_id            TEXT NOT NULL REFERENCES inventory_items(id),
          date               TEXT NOT NULL,
          kind               TEXT NOT NULL CHECK(kind IN ('IN','OUT','ADJUST_IN','ADJUST_OUT')),
          quantity           REAL NOT NULL CHECK(quantity > 0),
          unit_cost          REAL NOT NULL,
          total_cost         REAL NOT NULL,
          qty_after          REAL NOT NULL,
          value_after        REAL NOT NULL,
          counter_account_id TEXT REFERENCES accounts(id),
          party_id           TEXT,
          reference          TEXT,
          description        TEXT,
          journal_entry_id   TEXT,
          created_at         TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_inv_mov_item ON inventory_movements(item_id, date);
      `,
    },
    {
      // Sales invoices. An invoice is a document: a draft until it is issued, then it has a number, a posted journal
      // entry (journal_entry_id) and the receivable journal line (ar_line_id) that payments are settled against.
      // Payments are journal entries of their own; each settles part of the invoice through the settlements table.
      name: '024_sales',
      sql: `
        CREATE TABLE IF NOT EXISTS sales_invoices (
          id               TEXT PRIMARY KEY,
          company_id       TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          number           TEXT,
          customer_id      TEXT NOT NULL REFERENCES parties(id),
          date             TEXT NOT NULL,
          due_date         TEXT NOT NULL,
          tax_rate         REAL NOT NULL DEFAULT 0,
          status           TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ISSUED')),
          subtotal         REAL NOT NULL DEFAULT 0,
          tax_amount       REAL NOT NULL DEFAULT 0,
          total            REAL NOT NULL DEFAULT 0,
          journal_entry_id TEXT,
          ar_line_id       TEXT,
          notes            TEXT,
          created_at       TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_inv_number ON sales_invoices(company_id, number) WHERE number IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_sales_inv_customer ON sales_invoices(company_id, customer_id);

        CREATE TABLE IF NOT EXISTS sales_invoice_lines (
          id                 TEXT PRIMARY KEY,
          invoice_id         TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
          sort_order         INTEGER NOT NULL DEFAULT 0,
          description        TEXT NOT NULL,
          item_id            TEXT REFERENCES inventory_items(id),
          quantity           REAL NOT NULL,
          unit_price         REAL NOT NULL,
          revenue_account_id TEXT NOT NULL REFERENCES accounts(id),
          taxable            INTEGER NOT NULL DEFAULT 1,
          movement_id        TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sales_lines_invoice ON sales_invoice_lines(invoice_id);

        CREATE TABLE IF NOT EXISTS sales_payments (
          id                   TEXT PRIMARY KEY,
          invoice_id           TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
          date                 TEXT NOT NULL,
          amount               REAL NOT NULL,
          account_id           TEXT NOT NULL REFERENCES accounts(id),
          deduction_amount     REAL NOT NULL DEFAULT 0,
          deduction_account_id TEXT REFERENCES accounts(id),
          reference            TEXT,
          journal_entry_id     TEXT,
          ar_line_id           TEXT,
          created_at           TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_sales_pay_invoice ON sales_payments(invoice_id);
      `,
    },
  ]

  // An existing database that is about to change structure gets a copy first (a new database has nothing to lose).
  const pending = steps.filter(s => !ran.has(s.name))
  if (pending.length > 0 && ran.size > 0) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)')
      const copy = backupBeforeMigration(getDbPath(), pending[0].name)
      log('info', `database backed up before ${pending.length} migration(s) (${pending.map(s => s.name).join(', ')}): ${copy}`)
    } catch (err) {
      // best effort, like the restore flow's safety copy: the upgrade is not blocked by a failed copy
      log('warn', 'could not back up the database before migrating', err)
    }
  }

  const insertMigration = db.prepare('INSERT INTO migrations (name) VALUES (?)')

  for (const step of steps) {
    if (ran.has(step.name)) continue
    // DDL is transactional in SQLite: a step and its bookkeeping row land together, so a
    // crash can never leave e.g. an ALTER TABLE applied but not recorded (which would make
    // the next launch fail with "duplicate column name").
    db.transaction(() => {
      db.exec(step.sql)
      insertMigration.run(step.name)
    })()
  }
}
