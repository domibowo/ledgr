# Ledgr

A desktop accounting application for Indonesian small businesses, built with Electron, React and SQLite.
Everything is stored in a local database on your own computer.

**Live demo: https://ledgr-kxj.pages.dev** — runs in your browser, nothing to install. It starts empty; open
*Settings → Data Contoh* to fill every screen with a sample company. Your data stays in your browser (see [Web edition](#web-edition-trial)).

## Demo

https://github.com/user-attachments/assets/36d40eff-22bb-4849-a63b-1740424ccc2c

## What it does

- **Books** — double-entry journals (manual, from a PDF invoice, or imported from Excel), recurring journals,
  chart of accounts, general ledger, period closing, fixed assets and depreciation, budgets, bank reconciliation.
- **Receivables and payables** — customers and vendors, settlements, aging reports that tie out to the ledger.
- **Reports** — profit & loss, balance sheet, cash flow, trial balance, VAT (PPN), aging; export to **Excel and PDF**.
- **Tax (beta)** — PPh 23 / 4(2) withholding records with proof numbers, monthly return workpapers (SPT Masa),
  payroll with PPh 21 (monthly effective rates and the last-month calculation), and filling DJP's official
  *Excel to XML* templates (BPPU, BPMP, BPA1) for Coretax.
- **Multi-company**, dark / light theme, Indonesian and English.

A one-click **sample company** (Settings → Data Contoh) fills every screen with realistic data to try things out.

### The tax modules are in beta

They are calculation aids and workpapers, **not tax advice**. The rules (PP 58/2023, PMK 168/2023, PMK 81/2024, …)
were last checked in December 2026 and can change, and the files for Coretax have not yet been tested on the real
Coretax. Check the results with an accountant or tax consultant before filing anything.

## Install

Download the installer for your system from the Releases page. The first releases are **not code-signed**, so your
system will warn you once:

- **macOS** — if it says the app cannot be opened or is damaged, right-click the app → *Open*, or run
  `xattr -dr com.apple.quarantine /Applications/Ledgr.app`.
- **Windows** — SmartScreen: *More info* → *Run anyway*.

Automatic updates work on Windows; on macOS and Linux the app tells you when a new release exists and links to it.

## Web edition (trial)

The same app also runs in the browser, for trying it without installing anything. The handlers that normally run in
Electron's main process run in a Web Worker instead, on SQLite compiled to WebAssembly, and the data is kept in the
browser's private file system (OPFS). The page is a plain static site: no server, no account, nothing is uploaded.

- **Data stays in that browser** on that device and that address. Another browser, device or URL (including a new
  preview URL) is a different, empty database; clearing the site's data deletes it. Use **Settings → Backup** often.
  Only one tab can open the data at a time.
- Not available on the web: reading PDF documents, evidence attachments, email, auto-update. "Export PDF" opens the
  browser's print window (choose *Save as PDF*). Everything else, including the tax modules and the sample company, works.
- Like the desktop app's, the tax modules are beta. The database is not encrypted.

```bash
yarn dev:web        # http://localhost:5175
yarn build:web      # static site in dist-web/
yarn test:web       # the real handlers on the WebAssembly adapter (in Node, in memory)
```

Deploy `dist-web/` to any static host. **Cloudflare** (Workers static assets, configured by `wrangler.jsonc`): connect the
repository, build command `yarn install --ignore-scripts && yarn build:web`, deploy command `npx wrangler deploy`,
variable `NODE_VERSION=22`; or from your machine `yarn build:web && npx wrangler deploy`. **Vercel**: `vercel.json` is
included (`--ignore-scripts` skips the Electron rebuild, which the web build does not need). Check the host's terms
for non-commercial plans before using it for real business data.

How it works: `web/shim/` holds browser stand-ins for `electron`, `better-sqlite3` (same API, same binding rules and
error messages), `fs` (in memory; saving a file becomes a download), `path`, `crypto` and `os`. `vite.web.config.ts` aliases them
in, so `electron/ipc/*` compiles unchanged for both editions. `web/bridge.ts` exposes the same `window.db` the preload script does.

## Handbook

`handbook/` is a separate [Docusaurus](https://docusaurus.io) site (Indonesian) that walks people who keep their books in
Excel through moving to Ledgr, with annotated screenshots. It is its own project with its own `package.json`; the app does
not depend on it.

```bash
yarn --cwd handbook install   # once
yarn handbook:dev             # http://localhost:3100
yarn handbook:build           # static site in handbook/build/
yarn handbook:test
yarn handbook:shots           # retake every screenshot from the real web edition (needs Playwright's browser)
```

The screenshots and the boxes drawn on them are committed (`handbook/static/shots/`), so building the site does not need a browser.
After the app's screens change, run `yarn handbook:shots` and commit the result.

**Deploy (a second Cloudflare Pages project, separate from the demo):** connect the same repository, production branch `main`,
*Root directory* `handbook`, build command `yarn install && yarn build`, output directory `build`, variable `NODE_VERSION=22`.
Optionally set *Build watch paths* so that changes under `handbook/` do not rebuild the demo and the other way round.
Once the project has an address, put it in `HANDBOOK_ORIGIN` in `electron/handbook.ts`: until then the app shows no handbook links.

## Your data

- It lives only on your computer, in one SQLite file — nothing is sent anywhere. The only network request the app
  makes is the update check (GitHub's public API).
- Installed app: `~/Library/Application Support/Ledgr-App/` (macOS), `%APPDATA%\Ledgr-App\` (Windows),
  `~/.config/Ledgr-App/` (Linux). The database is `data/ledgr.db`.
- Another computer has its own, separate data. To move or protect your books use **Settings → Backup** (a copy of the
  database that can be restored on any machine).
- Before an update changes the database structure the app copies the database to `backups/` (the five newest are kept).
- Problems are written to `logs/ledgr.log` (no accounting data in it).
- The database is **not encrypted**, and it holds names, NPWP/NIK and salaries: use your system's disk encryption
  and keep backups and exported files somewhere safe.

## Development

Requirements: Node.js 22+ and **yarn** (classic, 1.22).

```bash
yarn install        # also rebuilds better-sqlite3 for Electron (postinstall)
yarn dev            # Vite + Electron
yarn test           # unit tests (vitest)
yarn lint
yarn test:web       # web edition: the real handlers on SQLite WebAssembly (in Node)
yarn verify:demo    # end-to-end check of the sample company in the real Electron runtime
yarn build          # type-check, bundle, package for the current OS (output in release/<version>/)
```

`yarn verify:demo` can also exercise DJP's templates: set `BPPU_TEMPLATE`, `BPMP_TEMPLATE` and `BPA1_TEMPLATE` to the
files downloaded from pajak.go.id, and `BPMP_TEMPLATE` for `yarn verify:ter` (compares the TER tables in the app with
the ones inside DJP's workbook).

Installers can only be built on their own OS (macOS → dmg, Windows → NSIS, Linux → AppImage).
`yarn release` also publishes to GitHub (needs `GH_TOKEN`) as a draft release.

## Project structure

```
electron/          # main process
  ipc/             # IPC handlers (journal, reports, payroll, withholding, …)
  db.ts            # SQLite connection and migrations
  preload.ts       # contextBridge API surface
  bridge.ts        # the typed window.db object, shared by the preload script and the web edition
  pph21.ts, payroll.ts, withholding.ts, corporateTax.ts, sptMasa.ts   # tax rules (pure, unit-tested)
  coretax.ts, coretaxPph21.ts, excelTemplate.ts                      # DJP template filling
src/
  pages/           # route-level screens
  components/      # shared UI
  lib/             # bridge to the main process, hooks
web/               # web edition: worker, page bridge, browser stand-ins for Electron/Node/better-sqlite3
scripts/           # verify-demo.mjs, check-ter-tables.mjs
```
