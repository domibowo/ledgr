// End-to-end check of the sample company against the app's own reports and handlers, run in
// the real Electron + better-sqlite3 runtime (better-sqlite3 is built for Electron, so this
// cannot run under plain Node/vitest).
//
//   yarn verify:demo        (builds first, then runs this file with Electron)
//
// It seeds the demo company into a throw-away database (a fresh folder under the OS temp
// directory) and checks: every journal balances, the trial balance and balance sheet balance,
// cash is never overdrawn, the receivable/payable sub-ledgers and the PPh records tie to the
// ledger every month, recurring journals and depreciation can be generated for November without
// clashing with the seeded history, budget, bank reconciliation and period locking behave, and
// deleting the company leaves nothing behind.
//
// With BPPU_TEMPLATE="/path/to/BPPU Excel to XML v.3.xlsx" (DJP's converter, from pajak.go.id) it also fills
// that workbook with the PPh withheld and checks the result against the template's own schema rules.
// Likewise BPMP_TEMPLATE and BPA1_TEMPLATE (together) exercise the PPh 21 monthly and year-end slip workbooks.
import electron from 'electron'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { app, ipcMain } = electron
const MAINJS = process.env.MAINJS ?? path.resolve('dist-electron/main.js')
const user = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgr-verify-'))
app.setPath('userData', user)
const handlers = new Map(); const orig = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (ch, fn) => { handlers.set(ch, fn); return orig(ch, fn) }
await import(MAINJS)
const results = []; const facts = {}
const check = (name, ok, detail) => results.push({ name, ok: !!ok, ...(ok ? {} : { detail }) })
const call = (ch, ...a) => handlers.get(ch)({}, ...a)
const fails = async (fn) => { try { await fn(); return null } catch (e) { return e.message } }

app.whenReady().then(async () => {
  await new Promise(r => setTimeout(r, 800))
  const Database = createRequire(MAINJS)('better-sqlite3')
  // An unrelated company that the demo must never touch.
  await call('companies:upsert', { id: 'other', name: 'PT Lain', legal_name: null, npwp: null, address: null, phone: null, email: null, pph_scheme: null, currency: 'IDR', fiscal_year_start: 1, tax_rate: 11, created_at: '2025-01-01', updated_at: '2025-01-01', is_active: 1 })

  const before = (await call('companies:list')).map(c => JSON.stringify(c))
  const seeded = await call('demo:seed')
  const C = seeded.companyId
  facts.summary = seeded
  check('seed ok; summary has every module', seeded.ok && seeded.accounts === 34 && seeded.employees === 10 && seeded.payrollRuns === 11 && seeded.parties === 16 && seeded.entries > 200 && seeded.settlements > 60 && seeded.recurringTemplates === 3 && seeded.assets === 4 && seeded.budgetLines === 16 * 12 && seeded.closedPeriods === 9, seeded)
  check('seeding twice is refused with a clear message', /sudah ada/.test(await fails(() => call('demo:seed')) ?? ''))
  const afterList = (await call('companies:list')).map(c => JSON.stringify(c))
  check('exactly one company was added; every existing company is byte-identical', afterList.length === before.length + 1 && before.every(b => afterList.includes(b)), [before.length, afterList.length])

  const db = new Database(path.join(user, 'data', 'ledgr.db'), { readonly: true })
  const one = (sql, ...p) => db.prepare(sql).get(...p)
  const all = (sql, ...p) => db.prepare(sql).all(...p)

  // ── structural integrity ──────────────────────────────────────────────
  const unbalanced = all(`SELECT je.entry_number, SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) AS d FROM journal_entries je JOIN journal_lines jl ON jl.entry_id = je.id WHERE je.company_id = ? GROUP BY je.id HAVING ABS(d) > 0.005`, C)
  check('every journal entry balances', unbalanced.length === 0, unbalanced.slice(0, 3))
  check('dates are ISO and inside 2026-01-01 … 2026-11-30', one(`SELECT COUNT(*) c FROM journal_entries WHERE company_id = ? AND (date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' OR date < '2026-01-01' OR date > '2026-11-30')`, C).c === 0)
  check('every journal line points at a real account of this company', one(`SELECT COUNT(*) c FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE je.company_id = ? AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = jl.account_id AND a.company_id = je.company_id)`, C).c === 0)
  const je = all(`SELECT entry_number, date FROM journal_entries WHERE company_id = ? AND entry_number LIKE 'JE-%' ORDER BY entry_number`, C)
  check('JE numbers are sequential (JE-2026-001 …) and chronological', je.every((e, i) => e.entry_number === `JE-2026-${String(i + 1).padStart(3, '0')}`) && je.every((e, i) => i === 0 || je[i - 1].date <= e.date), je.slice(0, 3))
  check('every posted entry has CREATE + POST in the audit log, every draft only CREATE', one(`SELECT COUNT(*) c FROM journal_entries je WHERE je.company_id = ? AND ((je.is_posted = 1 AND (SELECT COUNT(*) FROM audit_log a WHERE a.entity_id = je.id AND a.action IN ('CREATE','POST')) != 2) OR (je.is_posted = 0 AND (SELECT COUNT(*) FROM audit_log a WHERE a.entity_id = je.id) != 1))`, C).c === 0)
  const bad = all(`SELECT name, npwp FROM parties WHERE company_id = ? AND npwp IS NOT NULL`, C).filter(p => ![15, 16].includes(p.npwp.replace(/\D/g, '').length))
  check('every party NPWP has 15 or 16 digits (one vendor deliberately has none)', bad.length === 0 && one('SELECT COUNT(*) c FROM parties WHERE company_id = ? AND npwp IS NULL', C).c === 1, bad)
  check('settlements never exceed what a line holds', all(`SELECT jl.id FROM journal_lines jl WHERE (SELECT COALESCE(SUM(amount),0) FROM settlements s WHERE s.origin_line_id = jl.id OR s.settling_line_id = jl.id) > jl.amount + 0.005`).length === 0)
  check('every settlement joins two posted entries of one party', one(`SELECT COUNT(*) c FROM settlements s JOIN journal_lines o ON o.id = s.origin_line_id JOIN journal_entries oe ON oe.id = o.entry_id JOIN journal_lines st ON st.id = s.settling_line_id JOIN journal_entries se ON se.id = st.entry_id WHERE s.company_id = ? AND (oe.is_posted = 0 OR se.is_posted = 0 OR o.party_id != st.party_id OR s.party_id != o.party_id)`, C).c === 0)

  // ── cash never goes negative ──────────────────────────────────────────
  const cash = all(`SELECT a.code, je.date, SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) d FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.sub_type = 'CASH_BANK' GROUP BY a.id, je.date ORDER BY a.code, je.date`, C)
  const run = {}; let neg = null
  for (const r of cash) { run[r.code] = (run[r.code] ?? 0) + r.d; if (run[r.code] < 0 && !neg) neg = { code: r.code, date: r.date, bal: run[r.code] } }
  facts.cashBalances = run
  check('no bank/cash account is ever overdrawn', neg === null, neg)

  // ── reports ───────────────────────────────────────────────────────────
  const tb = await call('reports:trial-balance', C, '2026-01-01', '2026-11-30')
  const tbD = tb.reduce((s, r) => s + r.total_debit, 0), tbC = tb.reduce((s, r) => s + r.total_credit, 0)
  check('trial balance: total debit = total credit', Math.abs(tbD - tbC) < 0.01 && tbD > 1e9, { tbD, tbC })
  const bs = await call('reports:balance-sheet', C, 11, 2026)
  facts.balanceSheet = { assets: bs.totalAssets, liabEquity: bs.totalLiabilitiesEquity }
  check('balance sheet balances (assets = liabilities + equity)', Math.abs(bs.totalAssets - bs.totalLiabilitiesEquity) < 0.01 && bs.totalAssets > 0, Object.keys(bs))
  // Estimated PPh Badan (Pasal 31E, turnover under Rp4,8 miliar => 11% of the whole profit) is netted
  // against the PPh 23 the customers withheld this year; recomputed here straight from the ledger.
  const yr = one(`SELECT SUM(CASE WHEN a.type='INCOME' THEN CASE jl.type WHEN 'CREDIT' THEN jl.amount ELSE -jl.amount END END) rev, SUM(CASE WHEN a.type='EXPENSE' THEN CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END END) exp FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND je.date <= '2026-11-30'`, C)
  const credit = one(`SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) c FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.sub_type = 'PPH_PREPAID' AND je.date <= '2026-11-30'`, C).c
  const taxEst = Math.round((yr.rev - yr.exp) * 0.11)
  check('balance sheet: estimated PPh Badan is the 11% Pasal 31E figure, net of PPh 23 credits', bs.pph?.estimate === taxEst && bs.pph.creditsApplied === Math.min(taxEst, credit) && bs.pph.payable === taxEst - bs.pph.creditsApplied && bs.pph.notes.length === 0, bs.pph)
  const taxLine = bs.currentLiabilities.find(l => l.name.startsWith('Utang PPh Badan'))
  const contra = bs.currentAssets.find(a => a.amount < 0 && a.name.includes('dikreditkan'))
  check('balance sheet: the tax liability line shows the payable amount and a matching contra-asset line is present', taxLine?.amount === bs.pph.payable && contra?.amount === -bs.pph.creditsApplied, { taxLine, contra })
  // The other schemes must stay balanced too: 22% is netted like 31E (and flagged, since turnover is under
  // Rp50 miliar); the final UMKM tax is not creditable, so nothing is netted and the PPh 23 asset stays whole.
  const demoRow = (await call('companies:list')).find(c => c.id === C)
  const withScheme = async (scheme, fn) => { await call('companies:upsert', { ...demoRow, pph_scheme: scheme }); try { return await fn() } finally { await call('companies:upsert', demoRow) } }
  await withScheme('NORMAL_22', async () => {
    const b = await call('reports:balance-sheet', C, 11, 2026)
    check('scheme 22%: 22% of profit, netted against credits, balanced, flagged for 31E', b.pph.estimate === Math.round((yr.rev - yr.exp) * 0.22) && b.pph.creditsApplied === Math.min(b.pph.estimate, credit) && Math.abs(b.totalAssets - b.totalLiabilitiesEquity) < 0.01 && b.pph.notes.length === 1, b.pph)
  })
  await withScheme('UMKM_FINAL_0_5', async () => {
    const b = await call('reports:balance-sheet', C, 11, 2026)
    check('scheme final 0,5%: tax on turnover, nothing netted, balanced', b.pph.estimate === Math.round(yr.rev * 0.005) && b.pph.creditsApplied === 0 && b.pph.payable === b.pph.estimate && Math.abs(b.totalAssets - b.totalLiabilitiesEquity) < 0.01, b.pph)
  })
  const plMonth = await call('reports:profit-loss', C, 11, 2026)
  check('profit & loss uses the same Pasal 31E rule (11% of that month\'s profit while turnover < Rp4,8 miliar)', plMonth.pph.amount === Math.round(plMonth.netIncome * 0.11) && plMonth.pph.notes.length === 0, plMonth.pph)
  const pl = await call('reports:profit-loss', C, 11, 2026)
  const plYtd = await call('reports:profit-loss', C, 11, 2026)
  facts.profitLoss = { revenueNov: pl.totalIncome, netNov: pl.netIncome }
  check('profit & loss for November has revenue and expenses', pl.totalIncome > 0 && pl.totalExpenses > 0)
  const ytd = one(`SELECT SUM(CASE WHEN a.type='INCOME' THEN CASE jl.type WHEN 'CREDIT' THEN jl.amount ELSE -jl.amount END END) rev, SUM(CASE WHEN a.type='EXPENSE' THEN CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END END) exp FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ?`, C)
  facts.ytd = { revenue: ytd.rev, expenses: ytd.exp, net: ytd.rev - ytd.exp }
  check('year-to-date: profitable and in a realistic range for a mid-size SME', ytd.rev > 1.5e9 && ytd.rev < 4e9 && ytd.rev - ytd.exp > 0 && (ytd.rev - ytd.exp) / ytd.rev > 0.05 && (ytd.rev - ytd.exp) / ytd.rev < 0.6, facts.ytd)
  void plYtd

  // ── receivable / payable sub-ledger ───────────────────────────────────
  const ar = await call('subledger:aging', C, 'AR', '2026-11-30')
  const ap = await call('subledger:aging', C, 'AP', '2026-11-30')
  facts.arTotals = ar.totals; facts.apTotals = ap.totals
  check('AR aging ties to the ledger and fills EVERY age bucket', ar.difference === 0 && ar.controlAccounts === 1 && ['current', 'd1_30', 'd31_60', 'd61_90', 'd90plus'].every(k => ar.totals[k] > 0), ar.totals)
  check('AR aging has no "no party" lines (all history is attributed)', ar.rows.every(r => r.party !== null))
  check('AP aging ties to the ledger and has overdue items', ap.difference === 0 && ap.totals.total > 0 && (ap.totals.d1_30 + ap.totals.d31_60 + ap.totals.d61_90 + ap.totals.d90plus) > 0, ap.totals)
  let badTie = null
  for (let m = 1; m <= 11; m++) {
    const d = `2026-${String(m).padStart(2, '0')}-${m === 2 ? '28' : [4, 6, 9, 11].includes(m) ? '30' : '31'}`
    for (const k of ['AR', 'AP']) { const r = await call('subledger:aging', C, k, d); if (r.difference !== 0) { badTie = { d, k, diff: r.difference }; break } }
  }
  check('sub-ledgers tie to the ledger at every month-end, both sides', badTie === null, badTie)
  const se = (await call('parties:list', C)).find(p => p.name.includes('Sinar Edukasi'))
  const card = await call('subledger:party-card', C, se.id, '2026-11-30')
  check('party card for a customer shows open invoices and allocation history', card.sections.length === 1 && card.sections[0].origins.length >= 2 && card.sections[0].allocations.length >= 2, card.sections.map(s => [s.kind, s.origins.length, s.allocations.length]))
  const unassigned = await call('parties:unassigned', C)
  check('nothing waits in the "no party" work list', unassigned.length === 0, unassigned.length)

  // ── PPh withholding ───────────────────────────────────────────────────
  let diffs = []; let tot = { WITHHELD: 0, RECEIVED: 0 }
  for (let m = 1; m <= 11; m++) for (const dir of ['WITHHELD', 'RECEIVED']) {
    const masa = `2026-${String(m).padStart(2, '0')}`
    const s = await call('withholding:summary', C, dir, masa)
    tot[dir] += s.totalTax
    if (s.difference !== 0 || s.accountsTagged !== 1) diffs.push([masa, dir, s.difference, s.accountsTagged])
  }
  facts.pphTotals = tot
  check('PPh records tie to the tax accounts in every month, both directions', diffs.length === 0, diffs.slice(0, 4))
  check('PPh 23 withheld and received both have a realistic volume', tot.WITHHELD > 1e6 && tot.RECEIVED > 20e6, tot)
  const jun = await call('withholding:list', C, 'WITHHELD', '2026-06')
  const pandu = jun.find(r => r.party_name === 'CV Pandu Kreatif Studio')
  check('a vendor without NPWP is withheld at double the rate (4%)', pandu && pandu.rate === 4 && pandu.tax === 600000 && pandu.party_npwp === null, jun.map(r => [r.party_name, r.rate]))
  const w3 = await call('withholding:summary', C, 'WITHHELD', '2026-03'), w10 = await call('withholding:summary', C, 'WITHHELD', '2026-10'), r10 = await call('withholding:summary', C, 'RECEIVED', '2026-10')
  check('proof numbers: early months complete, October onwards still missing', w3.withoutProof === 0 && r10.withoutProof > 0 && (await call('withholding:summary', C, 'RECEIVED', '2026-11')).withoutProof > 0, [w3.withoutProof, w10.withoutProof, r10.withoutProof])
  check('the PPh 23 payable account is fully settled up to September (deposits made)', one(`SELECT ROUND(SUM(CASE jl.type WHEN 'CREDIT' THEN jl.amount ELSE -jl.amount END),2) b FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.sub_type = 'PPH_PAYABLE' AND je.date <= '2026-10-31'`, C).b === 0)

  // ── Coretax: fill DJP's official BPPU workbook (only when the template file is supplied) ────
  //   BPPU_TEMPLATE="/path/to/BPPU Excel to XML v.3.xlsx" yarn verify:demo
  if (process.env.BPPU_TEMPLATE) {
    const ExcelJS = createRequire(MAINJS)('exceljs')
    const templatePath = path.resolve(process.env.BPPU_TEMPLATE)
    const outPath = path.join(user, 'bppu-out.xlsx')
    const pick = (open, save) => { electron.dialog.showOpenDialog = async () => ({ canceled: !open, filePaths: open ? [open] : [] }); electron.dialog.showSaveDialog = async () => ({ canceled: !save, filePath: save }) }
    const wh = (m) => call('withholding:list', C, 'WITHHELD', m)
    const clearProofs = async (m) => { for (const r of await wh(m)) await call('withholding:set-proof', r.id, null, null) }

    pick(templatePath, outPath)
    const proofed = await call('withholding:export-coretax', C, '2026-06')
    check('coretax: a masa whose bukti potong were all issued is refused (no duplicate issuance)', proofed.ok === false && /sudah punya nomor/.test(proofed.reason ?? ''), proofed)

    await clearProofs('2026-03'); await clearProofs('2026-06')
    const r3 = await call('withholding:export-coretax', C, '2026-03')
    check('coretax: March exports both PPh 23 withholdings with their own DJP codes', r3.ok && r3.exported === 2 && r3.issues.length === 0, r3)
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(outPath)
    const ws = wb.getWorksheet('DATA')
    const val = (a) => { const v = ws.getCell(a).value; return v && typeof v === 'object' && 'result' in v ? v.result : v }
    const tinCompany = String(val('C1'))
    check('coretax: the withholder TIN is the company NPWP as 16 digits', /^\d{16}$/.test(tinCompany) && tinCompany === '0095127743014000', tinCompany)
    const got = [4, 5].map(r => ({ tin: val('D' + r), tku: val('E' + r), code: val('G' + r), dpp: val('H' + r), rate: val('I' + r), doc: val('K' + r), wTku: val('M' + r), tax: val('R' + r), month: val('B' + r), year: val('C' + r) }))
    const codes = got.map(g => g.code).sort()
    check('coretax: rows carry the REF codes (akuntansi 24-104-06, konsultan 24-104-03), rate from REF, TKU = TIN + 000000', JSON.stringify(codes) === JSON.stringify(['24-104-03', '24-104-06']) && got.every(g => g.rate === 2 && String(g.tku) === String(g.tin) + '000000' && String(g.wTku) === tinCompany + '000000' && g.month === 3 && g.year === 2026 && g.tax === g.dpp * 0.02), got)
    check('coretax: nothing past the last data row (sample rows are gone)', ws.getCell('B6').value === null, ws.getCell('B6').value)
    check('coretax: REF and BPPU sheets are still there', !!wb.getWorksheet('REF') && !!wb.getWorksheet('BPPU') && wb.getWorksheet('REF').rowCount > 150)

    // Emulate Excel's "Export XML" through the workbook's own schema rules and check every element is valid.
    const bpu = [4, 5].map(r => ({ TaxPeriodMonth: val('B' + r), TaxPeriodYear: val('C' + r), CounterpartTin: String(val('D' + r)), IDPlaceOfBusinessActivityOfIncomeRecipient: String(val('E' + r)), TaxCertificate: val('F' + r), TaxObjectCode: val('G' + r), TaxBase: val('H' + r), Rate: val('I' + r), Document: val('J' + r), DocumentNumber: val('K' + r), DocumentDate: val('L' + r), IDPlaceOfBusinessActivity: String(val('M' + r)), GovTreasurerOpt: val('N' + r), WithholdingDate: val('P' + r) }))
    const isDate = d => d instanceof Date && !Number.isNaN(d.getTime())
    const valid = bpu.every(b => Number.isInteger(b.TaxPeriodMonth) && Number.isInteger(b.TaxPeriodYear) && /^\d{15,16}$/.test(b.CounterpartTin) && b.IDPlaceOfBusinessActivityOfIncomeRecipient.length === 22 && b.TaxCertificate === 'N/A' && /^\d\d-\d{3}-\d\d$/.test(b.TaxObjectCode) && b.TaxBase > 0 && b.Rate >= 0 && b.Document === 'CommercialInvoice' && String(b.DocumentNumber).length > 0 && isDate(b.DocumentDate) && b.IDPlaceOfBusinessActivity.length === 22 && b.GovTreasurerOpt === 'N/A' && isDate(b.WithholdingDate) && b.WithholdingDate >= new Date('2026-03-01'))
    check('coretax: every exported element satisfies the template schema (types, patterns, required fields)', valid, bpu)

    const r6 = await call('withholding:export-coretax', C, '2026-06')
    check('coretax: a vendor without NPWP is skipped with a reason, the valid one still goes', r6.ok && r6.exported === 1 && r6.issues.length === 1 && /NPWP\/NIK/.test(r6.issues[0].problem) && /Desain|desain|Pandu|pandu/i.test(r6.issues[0].label), r6)
    check('coretax: saving over the DJP template itself is refused', /nama lain/.test(await (async () => { pick(templatePath, templatePath); return fails(() => call('withholding:export-coretax', C, '2026-03')) })() ?? ''))
    pick(null, null)
    check('coretax: cancelling the file picker is a clean no-op', (await call('withholding:export-coretax', C, '2026-03')).ok === false)
    await call('withholding:export-coretax', C, '2026-12').catch(() => {})
    check('coretax: a masa with no withholding says so', /Tidak ada PPh/.test(await fails(() => call('withholding:export-coretax', C, '2026-12')) ?? ''))
  } else {
    facts.coretax = 'skipped — set BPPU_TEMPLATE to the DJP "BPPU Excel to XML" file to exercise it'
  }

  const types = await call('withholding:types', C)
  check('catalog seeded once: 17 types, DJP codes on the specific ones only, rent of land/building at 10%', types.length === 17 && types.filter(t => t.tax_object_code).length === 15 && types.filter(t => !t.tax_object_code).length === 2 && types.find(t => t.name.includes('Sewa tanah')).rate === 10, types.map(t => [t.name, t.tax_object_code, t.rate]))
  // A catalog created before the codes were confirmed gets the empty ones filled; what the user typed is kept.
  {
    const rent = types.find(t => t.name.includes('Sewa tanah')), kons = types.find(t => t.name.includes('Jasa konsultan'))
    await call('withholding:type-upsert', { ...rent, rate: null, tax_object_code: '' })
    await call('withholding:type-upsert', { ...kons, tax_object_code: '24-104-99' })
    const again = await call('withholding:types', C)
    const rent2 = again.find(t => t.id === rent.id), kons2 = again.find(t => t.id === kons.id)
    check('catalog backfill: empty code/rate on seeded types are restored, a code the user entered is kept', rent2.tax_object_code === '28-403-02' && rent2.rate === 10 && kons2.tax_object_code === '24-104-99', [rent2.tax_object_code, rent2.rate, kons2.tax_object_code])
    await call('withholding:type-upsert', { ...kons2, tax_object_code: '24-104-03' })
  }

  // ── PPN ───────────────────────────────────────────────────────────────
  const ppn = await call('reports:ppn', C, 9, 2026)
  check('PPN report works on the demo data (output VAT present, accounts tagged)', ppn.totalKeluaran > 0 && ppn.hasAccountsTagged, ppn)

  // ── recurring journals ────────────────────────────────────────────────
  const rl = await call('recurring:list', C, '2026-11-30')
  check('3 recurring templates, each with exactly one pending (November) occurrence', rl.length === 3 && rl.every(t => t.pendingCount === 1 && t.blockedCount === 0), rl.map(t => [t.name, t.pendingCount, t.runCount]))
  check('run history: rent 10, insurance 10, subscription 9', rl.find(t => t.name.includes('Sewa')).runCount === 10 && rl.find(t => t.name.includes('asuransi')).runCount === 10 && rl.find(t => t.name.includes('Langganan')).runCount === 9)
  check('banner would offer 3 journals', (await call('recurring:summary', C, '2026-11-30')).ready === 3)
  const gen = await call('recurring:generate', C, '2026-11-30')
  check('generating creates exactly the 3 November journals (so seeded runs match the generator), no failures', gen.created.length === 3 && gen.failed.length === 0 && gen.created.map(c => c.date).sort().join() === '2026-11-01,2026-11-05,2026-11-30', gen)
  check('…and is idempotent afterwards', (await call('recurring:generate', C, '2026-11-30')).created.length === 0)
  check('the October subscription is still a draft, the rest posted', one(`SELECT COUNT(*) c FROM journal_entries WHERE company_id = ? AND entry_type = 'RECURRING' AND is_posted = 0`, C).c >= 1)

  // ── fixed assets ──────────────────────────────────────────────────────
  const fa = await call('fixed-assets:list', C)
  const accum = Object.fromEntries(fa.map(a => [a.name.split(' ')[0], a.accumulatedDepreciation]))
  check('4 assets with the expected accumulated depreciation to October', fa.length === 4 && accum.Laptop === 30_000_000 && accum.Server === 14_000_000 && accum.Meja === 1_875_000 && accum.Monitor === 1_500_000, accum)
  const reg = one(`SELECT SUM(amount) s FROM depreciation_entries WHERE asset_id IN (SELECT id FROM fixed_assets WHERE company_id = ?)`, C).s
  const glAcc = one(`SELECT SUM(CASE jl.type WHEN 'CREDIT' THEN jl.amount ELSE -jl.amount END) s FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.code IN ('1-2110','1-2210')`, C).s
  const glCost = one(`SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) s FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.code IN ('1-2100','1-2200')`, C).s
  check('the fixed-asset register reconciles with the ledger (cost and accumulated depreciation)', glAcc === reg && glCost === fa.reduce((s, a) => s + a.acquisition_cost, 0), { glAcc, reg, glCost })
  const dep = await call('fixed-assets:generate-depreciation', C, 11, 2026)
  check('November depreciation generates for all 4 assets (seeded history matches the generator)', dep.generated.length === 4 && dep.skipped.length === 0, dep)

  // ── budget ────────────────────────────────────────────────────────────
  const grid = await call('budgets:list-grid', C, 2026)
  check('budget grid: every revenue/expense account has all 12 months', grid.length === 16 && grid.every(r => r.months.length === 12 && r.months.some(v => v > 0)), grid.length)
  const bv = await call('budgets:variance', C, 10, 2026)
  check('budget vs actual for October has real actuals', bv.length > 0 && bv.some(r => r.actual > 0 && r.budget > 0), bv.slice(0, 2))

  // ── bank reconciliation ───────────────────────────────────────────────
  const cashAccts = await call('bank-recon:cash-accounts', C)
  const bca = cashAccts.find(a => a.name.includes('BCA'))
  const sum = await call('bank-recon:summary', C, bca.id, '2026-10-01', '2026-11-30')
  const stLines = one('SELECT COUNT(*) total, SUM(matched_line_id IS NOT NULL) matched FROM bank_statement_lines WHERE company_id = ? AND account_id = ?', C, bca.id)
  check('3 cash/bank accounts available; October statement reconciled, November fresh', cashAccts.length === 3 && stLines.total > 20 && stLines.matched > 10 && stLines.matched < stLines.total, { cashAccts: cashAccts.length, ...stLines })
  const am = await call('bank-recon:auto-match', C, bca.id)
  const after = one('SELECT COUNT(*) total, SUM(matched_line_id IS NULL) unmatched FROM bank_statement_lines WHERE company_id = ? AND account_id = ?', C, bca.id)
  check('auto-match finds the November items, and leaves genuine exceptions (unbooked fees, next-day clearing)', am.matchedCount >= 3 && after.unmatched >= 3 && after.unmatched < 15, { matched: am.matchedCount, unmatchedLeft: after.unmatched })
  void sum

  // ── periods ───────────────────────────────────────────────────────────
  const periods = await call('periods:list', C)
  check('12 periods, January–September closed', periods.length === 12 && periods.filter(p => p.is_closed).length === 9)
  check('a journal dated inside a closed period is refused', /ditutup/.test(await fails(() => call('journal:upsert', { id: 'x', company_id: C, period_id: null, entry_number: 'X', date: '2026-03-10', description: 'x', reference: null, posted_at: null, entry_type: 'MANUAL', is_posted: 0, created_at: '', updated_at: '' }, [{ id: 'xa', entry_id: 'x', account_id: tb[0] && one('SELECT id FROM accounts WHERE company_id = ? LIMIT 1', C).id, type: 'DEBIT', amount: 1, description: '', sort_order: 0 }, { id: 'xb', entry_id: 'x', account_id: one('SELECT id FROM accounts WHERE company_id = ? LIMIT 1 OFFSET 1', C).id, type: 'CREDIT', amount: 1, description: '', sort_order: 1 }])) ?? ''))

  // ── the app's own list handlers see everything ────────────────────────
  const listed = await call('journal:list', C)
  check('journal:list returns all entries (including the 3 generated afterwards)', listed.length === seeded.entries + 3 + 4, [listed.length, seeded.entries])
  const dash = await call('dashboard:summary', C, 'year')
  check('dashboard summary works on the demo data', dash && typeof dash === 'object')
  facts.entriesTotal = listed.length

  // ── Payroll & PPh 21 ───────────────────────────────────────────────────
  {
    const runs = await call('payroll:runs', C)
    check('payroll: eleven posted runs Jan–Nov, each tied to its journal', runs.length === 11 && runs.every(r => r.status === 'POSTED' && r.entry_number === `GAJI-${r.masa.replace('-', '')}` && r.count >= 8), runs.map(r => [r.masa, r.status, r.count]))
    const drift = all(`SELECT r.masa FROM payroll_runs r JOIN journal_entries je ON je.id = r.entry_id WHERE r.company_id = ? AND (je.is_posted != 1 OR je.date != r.pay_date OR ABS((SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) FROM journal_lines jl WHERE jl.entry_id = je.id)) > 0.005 OR ABS((SELECT SUM(jl.amount) FROM journal_lines jl WHERE jl.entry_id = je.id AND jl.type = 'DEBIT') - (SELECT SUM(gross) FROM payroll_lines WHERE run_id = r.id)) > 0.005)`, C)
    check('payroll: every journal is balanced, posted on the pay date, and its debit equals the run gross', drift.length === 0, drift)
    const sub = (code) => one(`SELECT ROUND(SUM(CASE jl.type WHEN 'CREDIT' THEN jl.amount ELSE -jl.amount END), 2) b FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.code = ?`, C, code).b
    const nov = runs.find(r => r.masa === '2026-11')
    check('payroll: the PPh 21 payable account holds exactly November\'s tax (October and earlier were deposited)', sub('2-1300') === nov.pph21, [sub('2-1300'), nov.pph21])
    const novRun = await call('payroll:run-get', nov.id)
    const novDed = novRun.lines.reduce((t, l) => t + l.employee_pension + l.zakat + l.other_deduction + l.employer_insurance, 0)
    check('payroll: the contributions account holds exactly November\'s contributions and deductions', Math.abs(sub('2-1400') - novDed) < 0.01, [sub('2-1400'), novDed])

    const names = Object.fromEntries((await call('payroll:employees', C)).map(e => [e.name, e]))
    const oct = await call('payroll:run-get', runs.find(r => r.masa === '2026-10').id)
    const joko = oct.lines.find(l => l.employee_name === 'Joko Santoso')
    check('payroll: the leaver\'s last month (October) uses the annual calculation, others still TER', joko?.method === 'LAST_MONTH' && joko.detail?.annualise === true && joko.detail?.months === 10 && oct.lines.filter(l => l.method === 'TER').length === oct.lines.length - 1, joko)
    check('payroll: the leaver is off the November run; the May hire is on the run from May only', novRun.lines.every(l => l.employee_name !== 'Joko Santoso') && novRun.lines.some(l => l.employee_name === 'Indah Lestari') && !(await call('payroll:run-get', runs.find(r => r.masa === '2026-04').id)).lines.some(l => l.employee_name === 'Indah Lestari'))
    const kat = Object.fromEntries(novRun.lines.map(l => [l.employee_name, l.category]))
    check('payroll: TER categories follow the PTKP status (A: TK/0 K/0 TK/1, B: K/1 K/2, C: K/3)', kat['Citra Maharani'] === 'A' && kat['Andini Kusumawati'] === 'B' && kat['Bagas Pratama'] === 'B' && kat['Hendra Wijaya'] === 'C' && kat['Indah Lestari'] === 'A', kat)

    // December: nobody has left, so everyone is in their last month; recompute the yearly tax independently from the ledger sums.
    const dec = await call('payroll:run-compute', C, '2026-12')
    const taxOf = (pkp) => { let t = 0, from = 0; for (const [to, r] of [[60e6, .05], [250e6, .15], [500e6, .25], [5e9, .30], [Infinity, .35]]) { if (pkp <= from) break; t += (Math.min(pkp, to) - from) * r; from = to } return Math.round(t) }
    const ptkp = { 'TK/0': 54e6, 'TK/1': 58.5e6, 'TK/2': 63e6, 'TK/3': 67.5e6, 'K/0': 58.5e6, 'K/1': 63e6, 'K/2': 67.5e6, 'K/3': 72e6 }
    let off = []
    for (const l of dec.lines) {
      const ytd = one(`SELECT SUM(pl.gross) g, SUM(pl.employee_pension) p, SUM(pl.zakat) z, SUM(pl.pph21) t, COUNT(*) n FROM payroll_lines pl JOIN payroll_runs r ON r.id = pl.run_id WHERE pl.employee_id = ?`, l.employee_id)
      const e = Object.values(names).find(x => x.id === l.employee_id)
      const months = 12 - (e.start_date.startsWith('2026') ? Number(e.start_date.slice(5, 7)) - 1 : 0)
      const gross = ytd.g + l.gross, bj = Math.min(gross * .05, 500000 * months)
      const neto = gross - bj - ytd.p - l.employee_pension - ytd.z - l.zakat
      const pkp = Math.max(0, Math.floor((neto - ptkp[e.ptkp_status]) / 1000) * 1000)
      const expected = taxOf(pkp) - ytd.t
      if (l.method !== 'LAST_MONTH' || l.pph21 !== expected || l.warnings.some(w => !/kelebihan potong/.test(w))) off.push([l.employee_name, l.pph21, expected, l.warnings])
    }
    check('payroll: December (last month) equals the yearly tax recomputed from the ledger sums, for everyone, with no data gaps', dec.lines.length === 9 && off.length === 0, off)

    // Guards.
    check('payroll: a posted run can be neither re-saved, re-posted, nor deleted', /diposting/.test(await fails(() => call('payroll:run-save', C, '2026-11', null, [])) ?? '') && /sudah diposting/.test(await fails(() => call('payroll:run-post', nov.id)) ?? '') && /tidak bisa dihapus/.test(await fails(() => call('payroll:run-delete', nov.id)) ?? ''))
    const draft = await call('payroll:run-save', C, '2026-12', '2026-03-15', [])
    check('payroll: posting into a closed period is refused, and the draft stays a draft', /ditutup/.test(await fails(() => call('payroll:run-post', draft.id)) ?? '') && (await call('payroll:run-get', draft.id)).status === 'DRAFT')
    await call('payroll:run-delete', draft.id)
    const set = await call('payroll:settings-get', C)
    const accs = await call('accounts:list', C)
    const codeId = (code) => accs.find(a => a.code === code).id
    const bad = async (patch) => fails(() => call('payroll:settings-set', C, { ...set, ...patch }))
    check('payroll: settings refuse the PPh 23 account for PPh 21, and an asset as the expense account', /PPh 23/.test(await bad({ pph21_account_id: codeId('2-1310') }) ?? '') && /beban/.test(await bad({ expense_account_id: codeId('1-1210') }) ?? ''))
    check('payroll: an employee that is on a run cannot be deleted', /tidak bisa dihapus/.test(await fails(() => call('payroll:employee-delete', joko.employee_id)) ?? ''))

    // Opening balance: someone who was on payroll elsewhere/earlier in the year and first appears here in November.
    const newbie = await call('payroll:employee-upsert', { company_id: C, name: 'Uji Saldo Awal', tin: '3174000000000099', ptkp_status: 'TK/0', start_date: '2026-03-01', base_salary: 9_000_000, fixed_allowance: 0, employer_insurance: 0, employee_pension: 0, zakat: 0, other_deduction: 0,
      opening: { year: 2026, through_month: 10, gross: 90_000_000, pension: 0, zakat: 0, tax: 1_000_000 } })
    const decN = (await call('payroll:run-compute', C, '2026-12')).lines.find(l => l.employee_id === newbie.id)
    const novN = (await call('payroll:run-compute', C, '2026-11')).lines.find(l => l.employee_id === newbie.id)
    check('payroll: an opening balance covers its months (no gap warning through October), and November without data is flagged for December', novN?.method === 'TER' && decN?.method === 'LAST_MONTH' && decN.warnings.some(w => /bulan 11 /.test(w)) && !decN.warnings.some(w => /bulan 3|bulan 10/.test(w.replace('bulan 11', ''))), decN?.warnings)
    check('payroll: an employee that has no payroll lines can be deleted', (await fails(() => call('payroll:employee-delete', newbie.id))) === null)
  }

  // ── Coretax PPh 21: BPMP (monthly) and BPA1 (last month) workbooks, when DJP's templates are supplied ──
  //   BPMP_TEMPLATE="/path/BPMP Excel to XML v.3.xlsx" BPA1_TEMPLATE="/path/BPA1 Excel to XML.xlsx" yarn verify:demo
  if (process.env.BPMP_TEMPLATE && process.env.BPA1_TEMPLATE) {
    const ExcelJS = createRequire(MAINJS)('exceljs')
    const pick = (open, save) => { electron.dialog.showOpenDialog = async () => ({ canceled: !open, filePaths: open ? [open] : [] }); electron.dialog.showSaveDialog = async () => ({ canceled: !save, filePath: save }) }
    const cellVal = (ws, a) => { const v = ws.getCell(a).value; return v && typeof v === 'object' && 'result' in v ? v.result : v }
    const isDate = d => d instanceof Date && !Number.isNaN(d.getTime())
    const runs = await call('payroll:runs', C)
    const run = (m) => runs.find(r => r.masa === m)
    const outB = path.join(user, 'bpmp-out.xlsx'), outA = path.join(user, 'bpa1-out.xlsx')

    // BPMP for September: all ten people are in a TER month (the leaver is paid until October).
    pick(path.resolve(process.env.BPMP_TEMPLATE), outB)
    const sep = await call('payroll:export-bpmp', C, '2026-09')
    check('bpmp: September exports all ten employees, none skipped', sep.ok && sep.exported === 10 && sep.issues.length === 0, sep)
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(outB)
    const ws = wb.getWorksheet('DATA')
    const sepRun = await call('payroll:run-get', run('2026-09').id)
    const byName = Object.fromEntries(sepRun.lines.map(l => [l.employee_name, l]))
    const rows = Array.from({ length: 10 }, (_, i) => 5 + i).map(r => ({ tin: String(cellVal(ws, 'D' + r)), opt: cellVal(ws, 'D' + r), tinCol: String(cellVal(ws, 'E' + r)), ptkp: cellVal(ws, 'G' + r), pos: cellVal(ws, 'H' + r), code: cellVal(ws, 'J' + r), gross: cellVal(ws, 'K' + r), rate: cellVal(ws, 'L' + r), tku: String(cellVal(ws, 'M' + r)), date: cellVal(ws, 'N' + r), m: cellVal(ws, 'B' + r), y: cellVal(ws, 'C' + r) }))
    const ledgerRows = sepRun.lines.map(l => `${l.tin}|${l.gross}|${l.ter_rate}`).sort()
    const fileRows = rows.map(r => `${r.tinCol}|${r.gross}|${r.rate}`).sort()
    check('bpmp: every row equals its payroll line (NIK, gross, TER rate), withholder TIN in B1, row 15 and beyond are empty', JSON.stringify(ledgerRows) === JSON.stringify(fileRows) && String(cellVal(ws, 'B1')) === '0095127743014000' && ws.getCell('B15').value === null, [ledgerRows.slice(0, 2), fileRows.slice(0, 2)])
    check('bpmp: every element satisfies the template schema (Resident, PTKP list, object code, gross > 0, rate >= 0, TKU 22 digits, dates)', rows.every(r => r.opt === 'Resident' && /^\d{15,16}$/.test(r.tinCol) && ['TK/0', 'TK/1', 'K/0', 'K/1', 'K/2', 'K/3'].includes(r.ptkp) && String(r.pos).length > 0 && r.code === '21-100-01' && r.gross > 0 && r.rate >= 0 && r.tku.length === 22 && isDate(r.date) && r.m === 9 && r.y === 2026), rows[0])
    check('bpmp: the TER categories follow the status (K/1 on category B, K/3 on category C)', rows.some(r => r.ptkp === 'K/3') && Object.values(byName).filter(l => l.ptkp_status === 'K/3').every(l => l.category === 'C'))
    check('bpmp: REF and BPMP sheets survive', !!wb.getWorksheet('REF') && !!wb.getWorksheet('BPMP'))

    // October: the leaver is in his last month -> A1, not BPMP.
    const oct = await call('payroll:export-bpmp', C, '2026-10')
    check('bpmp: in October the leaver is left out (A1 instead) and the rest are exported', oct.ok && oct.exported === 9 && oct.notes.some(n => /bulan terakhir/.test(n)), oct)
    // A proof number keeps a line out of the next export.
    const aline = byName['Andini Kusumawati']
    await call('payroll:set-proof', aline.id, 'BPMP-0001', '2026-10-05')
    const again = await call('payroll:export-bpmp', C, '2026-09')
    check('bpmp: a line that already has a proof number is not exported again', again.ok && again.exported === 9 && again.notes.some(n => /sudah punya nomor/.test(n)), again)
    await call('payroll:set-proof', aline.id, null, null)
    check('bpmp: an unposted month is refused; cancelling the picker is a no-op', /belum diposting/.test(await fails(() => call('payroll:export-bpmp', C, '2026-12')) ?? '') && (pick(null, null), (await call('payroll:export-bpmp', C, '2026-09')).ok === false))

    // BPA1 for 2026: only the leaver has a last month; the nine others have no December payroll yet.
    pick(path.resolve(process.env.BPA1_TEMPLATE), outA)
    const a1 = await call('payroll:export-a1', C, 2026)
    check('bpa1: the leaver is exported; the nine others are listed as waiting for the December payroll', a1.ok && a1.exported === 1 && a1.issues.length === 9 && a1.issues.every(i => /2026-12 belum diposting/.test(i.problem)), a1.issues?.slice(0, 2))
    const wa = new ExcelJS.Workbook(); await wa.xlsx.readFile(outA)
    const sa = wa.getWorksheet('DATA')
    const jokoRows = one(`SELECT SUM(l.base_salary) sal, SUM(l.allowance + l.overtime) oth, SUM(l.employer_insurance) ins, SUM(l.bonus) bon, SUM(l.employee_pension) pen, SUM(l.zakat) zak FROM payroll_lines l JOIN payroll_runs r ON r.id = l.run_id JOIN employees e ON e.id = l.employee_id WHERE e.name = 'Joko Santoso' AND r.status = 'POSTED'`)
    const got = { opt: cellVal(sa, 'F4'), tin: String(cellVal(sa, 'H4')), ptkp: cellVal(sa, 'I4'), pos: cellVal(sa, 'J4'), code: cellVal(sa, 'K4'), status: cellVal(sa, 'L4'), months: cellVal(sa, 'M4'), start: cellVal(sa, 'C4'), end: cellVal(sa, 'D4'), year: cellVal(sa, 'E4'), sal: cellVal(sa, 'N4'), oth: cellVal(sa, 'Q4'), ins: cellVal(sa, 'S4'), bon: cellVal(sa, 'U4'), pen: cellVal(sa, 'V4'), zak: cellVal(sa, 'W4'), pph: cellVal(sa, 'Z4'), tku: String(cellVal(sa, 'AA4')), date: cellVal(sa, 'AB4') }
    check('bpa1: the leaver\'s row is Annualized over ten months with the year\'s components summed from the ledger, tax withheld field 0', got.status === 'Annualized' && got.months === 10 && got.start === 1 && got.end === 10 && got.year === 2026 && got.sal === jokoRows.sal && got.oth === jokoRows.oth && got.ins === jokoRows.ins && got.bon === jokoRows.bon && got.pen === jokoRows.pen && got.zak === 0 && got.pph === 0 && got.tin === '3172110707890010' && got.ptkp === 'K/0' && got.pos === 'Office Support' && got.code === '21-100-01' && got.tku.length === 22 && isDate(got.date), got)
    check('bpa1: the comparison lists Ledgr\'s yearly PPh 21 for the exported employee', a1.comparison.length === 1 && a1.comparison[0].name === 'Joko Santoso' && a1.comparison[0].taxDue > 0, a1.comparison)
    const jokoLine = (await call('payroll:run-get', run('2026-10').id)).lines.find(l => l.employee_name === 'Joko Santoso')
    await call('payroll:set-proof', jokoLine.id, 'A1-0001', '2026-11-05')
    const issued = await call('payroll:export-a1', C, 2026)
    check('bpa1: with its proof number entered, the slip is not exported again', issued.ok === false && issued.notes.some(n => /sudah punya nomor bukti potong A1/.test(n)), issued)
    await call('payroll:set-proof', jokoLine.id, null, null)
    check('bpa1: a year without payroll exports nothing', (await call('payroll:export-a1', C, 2025)).ok === false)
  } else {
    facts.coretaxPph21 = 'skipped — set BPMP_TEMPLATE and BPA1_TEMPLATE to DJP\'s "BPMP Excel to XML" and "BPA1 Excel to XML" files'
  }

  // ── Monthly PPh 21 return (SPT Masa) workpaper ────────────────────────────
  {
    const TODAY = '2026-11-30'
    const rep = (m) => call('payroll:spt-masa', C, m, TODAY)
    const months = Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
    const all11 = []; for (const m of months) all11.push(await rep(m))
    check('spt masa: January–October are paid in full and on time, each against its own due date (the 15th of the next month, PMK 81/2024)', all11.slice(0, 10).every((r, i) => r.payment.status === 'PAID_ON_TIME' && r.payment.outstanding === 0 && r.dueDeposit === `2026-${String(i + 2).padStart(2, '0')}-15` && r.dueReport.endsWith('-20')), all11.slice(0, 10).map(r => [r.masa, r.payment.status]))
    const nov = all11[10]
    check('spt masa: November is open (due 2026-12-15), not yet late, and equals the payroll tax', nov.payment.status === 'OPEN' && nov.payment.outstanding === nov.tax && nov.tax > 0 && nov.dueDeposit === '2026-12-15', [nov.payment, nov.tax])
    check('spt masa: the PPh 21 ledger tie-out is exact every month, and no stray credits sit on the account', all11.every(r => r.ledger.configured && r.ledger.difference === 0 && r.ledger.otherCredits === 0), all11.map(r => r.ledger.difference))
    const paidTotal = all11.reduce((t, r) => t + r.payment.paid, 0), depositTotal = one(`SELECT SUM(jl.amount) t FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.code = '2-1300' AND jl.type = 'DEBIT'`, C).t
    check('spt masa: the deposits allocated to the months add up to every deposit made on the account', Math.abs(paidTotal - depositTotal) < 0.01 && all11.every(r => r.payment.unallocatedCredit === 0), [paidTotal, depositTotal])
    const sep = all11[8]
    check('spt masa: the slip counts match the run and the missing proof numbers are called out', sep.slips.bpmp.count === 10 && sep.slips.a1.count === 0 && sep.slips.bpmp.issued === 0 && sep.notes.some(n => /bukti potong belum bernomor/.test(n)), sep.slips)
    check('spt masa: October counts the leaver as an A1 slip', all11[9].slips.a1.count === 1 && all11[9].slips.bpmp.count === 9)
    check('spt masa: a month without a payroll says so, and a bad masa is refused', (await rep('2026-12')).runStatus === null && /Belum ada penggajian/.test((await rep('2026-12')).notes.join(' ')) && /tidak valid/.test(await fails(() => rep('2026-13')) ?? ''))

    // Deposits: record part of November, refuse an excess, then finish it late.
    const part = await call('payroll:record-deposit', C, '2026-11', '2026-12-01', 1_000_000, null, 'NTPN-TEST-1', TODAY)
    const r1 = await rep('2026-11')
    check('spt masa: a recorded deposit reduces the balance, posts a journal and counts toward the month', part.ok && /^SETOR21-202611-01$/.test(part.entryNumber) && r1.payment.paid === 1_000_000 && r1.payment.outstanding === nov.tax - 1_000_000 && r1.ledger.otherCredits === 0, [part, r1.payment])
    check('spt masa: depositing more than is owed is refused', /melebihi sisa/.test(await fails(() => call('payroll:record-deposit', C, '2026-11', '2026-12-02', nov.tax, null, null, TODAY)) ?? ''))
    check('spt masa: a deposit into a closed period is refused', /ditutup/.test(await fails(() => call('payroll:record-deposit', C, '2026-11', '2026-03-05', 1000, null, null, TODAY)) ?? ''))
    await call('payroll:record-deposit', C, '2026-11', '2026-12-16', nov.tax - 1_000_000, null, null, TODAY)
    const r2 = await rep('2026-11')
    check('spt masa: finishing after the 15th is flagged as late', r2.payment.status === 'PAID_LATE' && r2.payment.outstanding === 0 && r2.payment.lastPaymentDate === '2026-12-16' && r2.notes.some(n => /Disetor setelah 2026-12-15/.test(n)), r2.payment)
    // The deposit journals are posted, balanced and in the audit trail.
    const dj = all(`SELECT je.entry_number, je.is_posted, (SELECT COUNT(*) FROM audit_log al WHERE al.entity_id = je.id) a, (SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) FROM journal_lines jl WHERE jl.entry_id = je.id) bal FROM journal_entries je WHERE je.company_id = ? AND je.entry_number LIKE 'SETOR21-%'`, C)
    check('spt masa: the deposit journals are posted, balanced and audited', dj.length === 2 && dj.every(j => j.is_posted === 1 && Math.abs(j.bal) < 0.005 && j.a === 2), dj)

    // Tie-out: tamper with the November payroll journal through a second connection and see it flagged, then restore.
    const wdb = new Database(path.join(user, 'data', 'ledgr.db'))
    const line = wdb.prepare(`SELECT jl.id, jl.amount FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND je.entry_number = 'GAJI-202611' AND a.code = '2-1300'`).get(C)
    try {
      wdb.prepare('UPDATE journal_lines SET amount = amount + 5000 WHERE id = ?').run(line.id)
      const bad = await rep('2026-11')
      check('spt masa: a payroll journal edited after posting is flagged as a ledger difference', bad.ledger.difference === 5000 && bad.notes.some(n => /berubah setelah diposting/.test(n)), bad.ledger)
    } finally { wdb.prepare('UPDATE journal_lines SET amount = ? WHERE id = ?').run(line.amount, line.id); wdb.close() }
    check('spt masa: restored, the tie-out is exact again', (await rep('2026-11')).ledger.difference === 0)

    // Workpaper file.
    const outS = path.join(user, 'spt-out.xlsx')
    electron.dialog.showSaveDialog = async () => ({ canceled: false, filePath: outS })
    const exp = await call('payroll:export-spt', C, '2026-09', TODAY)
    const ExcelJSs = createRequire(MAINJS)('exceljs'); const wbs = new ExcelJSs.Workbook(); await wbs.xlsx.readFile(outS)
    const text = []; wbs.worksheets[0].eachRow(row => text.push(row.values.slice(1).map(v => (v && typeof v === 'object' && 'result' in v ? v.result : v)).join('|')))
    check('spt masa: the workpaper file has the key figures and every employee line', exp.ok && text.some(l => l.startsWith('Jatuh tempo setor|2026-10-15')) && text.filter(l => l.includes('|BPMP (TER)|')).length === 10 && text.some(l => l.startsWith('Status setoran|Lunas, tepat waktu')), text.slice(0, 12))
  }

  // ── Monthly PPh Unifikasi return (PPh 23 / 4(2) withheld) workpaper ───────
  {
    const TODAY = '2026-11-30'
    const rep = (m) => call('unifikasi:spt-masa', C, m, TODAY)
    const months = Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
    const all11 = []; for (const m of months) all11.push(await rep(m))
    const withTax = all11.filter(r => r.tax > 0)
    check('unifikasi: the months with withholding are March, June and September, and each was deposited in full on time (15th of the next month, PMK 81/2024)', JSON.stringify(withTax.map(r => r.masa)) === JSON.stringify(['2026-03', '2026-06', '2026-09']) && withTax.every(r => r.payment.status === 'PAID_ON_TIME' && r.payment.outstanding === 0 && r.payment.paid === r.tax), withTax.map(r => [r.masa, r.tax, r.payment]))
    check('unifikasi: months without withholding have nothing to deposit', all11.filter(r => r.tax === 0).every(r => r.payment.status === 'NOTHING_DUE' && r.count === 0))
    check('unifikasi: the ledger tie-out is exact every month', all11.every(r => r.ledger.accountsTagged === 1 && r.ledger.difference === 0), all11.map(r => r.ledger))
    const depositTotal = one(`SELECT SUM(jl.amount) t FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id WHERE je.company_id = ? AND a.sub_type = 'PPH_PAYABLE' AND jl.type = 'DEBIT'`, C).t
    check('unifikasi: the deposits allocated to the months add up to every deposit made', Math.abs(all11.reduce((t, r) => t + r.payment.paid, 0) - depositTotal) < 0.01 && all11.every(r => r.payment.unallocatedCredit === 0), depositTotal)
    const mar = all11[2]
    check('unifikasi: March groups by type with the DJP code, and counts + issued slips add up', mar.count === 2 && mar.groups.length === 2 && mar.groups.every(g => /^24-104-\d\d$/.test(g.code)) && mar.issued <= mar.count && mar.base === 46_000_000 && mar.tax === 920_000, mar.groups)
    check('unifikasi: unissued slips are called out and a vendor without NPWP is flagged in June', (all11[5].notes.some(n => /NPWP\/NIK valid/.test(n))) && (mar.issued === mar.count || mar.notes.some(n => /bukti potong belum bernomor/.test(n))), all11[5].notes)
    check('unifikasi: a bad masa is refused', /tidak valid/.test(await fails(() => rep('2026-13')) ?? ''))

    // A new November withholding (posted journal with its withholding detail), then deposits against it.
    const accs = await call('accounts:list', C), parties = await call('parties:list', C), types = await call('withholding:types', C)
    const acc = (code) => accs.find(a => a.code === code)
    const vendor = parties.find(p => p.name.includes('Rekan Wijaya') || p.type === 'VENDOR' && p.npwp) ?? parties.find(p => p.type === 'VENDOR')
    const konsultan = types.find(t => t.name.includes('Jasa konsultan'))
    const jid = 'uni-test-entry', now = new Date().toISOString()
    const line = (i, accountCode, type, amount, extra = {}) => ({ id: `${jid}-l${i}`, entry_id: jid, account_id: acc(accountCode).id, type, amount, description: null, sort_order: i, party_id: null, due_date: null, ...extra })
    await call('journal:upsert', { id: jid, company_id: C, period_id: null, entry_number: 'UJI-UNI-001', date: '2026-11-20', description: 'Uji PPh Unifikasi November', reference: 'INV-UJI', posted_at: null, entry_type: 'MANUAL', is_posted: 1, created_by: null, created_at: now, updated_at: now }, [
      line(0, '5-2400', 'DEBIT', 10_000_000), line(1, '1-1210', 'CREDIT', 9_800_000), line(2, '2-1310', 'CREDIT', 200_000, { wh: { type_id: konsultan.id, base: 10_000_000, party_id: vendor.id } }),
    ])
    const n1 = await rep('2026-11')
    check('unifikasi: a new November withholding shows as open (due 2026-12-15), with exact tie-out', n1.count === 1 && n1.tax === 200_000 && n1.payment.status === 'OPEN' && n1.payment.outstanding === 200_000 && n1.dueDeposit === '2026-12-15' && n1.ledger.difference === 0 && n1.groups[0].code === '24-104-03', [n1.payment, n1.ledger, n1.groups])
    const bankId = acc('1-1210').id
    const p1 = await call('unifikasi:record-deposit', C, '2026-11', '2026-12-01', 50_000, bankId, 'NTPN-U-1', TODAY)
    const n2 = await rep('2026-11')
    const debitOn2310 = one(`SELECT SUM(jl.amount) t FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE je.entry_number = ? AND jl.account_id = ? AND jl.type = 'DEBIT'`, p1.entryNumber, acc('2-1310').id).t
    check('unifikasi: a partial deposit debits the payable account, reduces the balance and is numbered', /^SETOR-UNI-202611-01$/.test(p1.entryNumber) && debitOn2310 === 50_000 && n2.payment.paid === 50_000 && n2.payment.outstanding === 150_000, [p1, n2.payment])
    check('unifikasi: more than is owed, a closed period, and a month with nothing due are refused', /melebihi sisa/.test(await fails(() => call('unifikasi:record-deposit', C, '2026-11', '2026-12-02', 200_000, bankId, null, TODAY)) ?? '') && /ditutup/.test(await fails(() => call('unifikasi:record-deposit', C, '2026-11', '2026-03-05', 1000, bankId, null, TODAY)) ?? '') && /perlu disetor/.test(await fails(() => call('unifikasi:record-deposit', C, '2026-10', '2026-12-02', 1000, bankId, null, TODAY)) ?? ''))
    await call('unifikasi:record-deposit', C, '2026-11', '2026-12-16', 150_000, bankId, null, TODAY)
    const n3 = await rep('2026-11')
    check('unifikasi: finished after the 15th, the month is flagged late; the deposits are posted, balanced and audited', n3.payment.status === 'PAID_LATE' && n3.payment.outstanding === 0 && n3.notes.some(n => /Disetor setelah 2026-12-15/.test(n)) && all(`SELECT je.is_posted, (SELECT COUNT(*) FROM audit_log al WHERE al.entity_id = je.id) a, (SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) FROM journal_lines jl WHERE jl.entry_id = je.id) bal FROM journal_entries je WHERE je.company_id = ? AND je.entry_number LIKE 'SETOR-UNI-%'`, C).every(j => j.is_posted === 1 && j.a === 2 && Math.abs(j.bal) < 0.005), n3.payment)
    const outU = path.join(user, 'unifikasi-out.xlsx')
    electron.dialog.showSaveDialog = async () => ({ canceled: false, filePath: outU })
    const exp = await call('unifikasi:export-spt', C, '2026-03', TODAY)
    const ExcelJSu = createRequire(MAINJS)('exceljs'); const wbu = new ExcelJSu.Workbook(); await wbu.xlsx.readFile(outU)
    const text = []; wbu.worksheets[0].eachRow(row => text.push(row.values.slice(1).map(v => (v && typeof v === 'object' && 'result' in v ? v.result : v)).join('|')))
    check('unifikasi: the workpaper file has the key figures and every withholding', exp.ok && text.some(l => l.startsWith('Jatuh tempo setor|2026-04-15')) && text.some(l => l.startsWith('Status setoran|Lunas, tepat waktu')) && text.some(l => l.includes('Jasa akuntansi')), text.slice(4, 12))
  }

  // ── PDF export of the reports (printed by Chromium, read back with pdfjs) ───
  {
    const pdfjs = createRequire(MAINJS)('pdfjs-dist/legacy/build/pdf.js')
    const idr = (n) => { const r = Math.round(n); if (r === 0) return '-'; const b = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return r < 0 ? `(${b})` : b }
    const exportPdf = async (type, name) => {
      const out = path.join(user, `${name}.pdf`)
      electron.dialog.showSaveDialog = async () => ({ canceled: false, filePath: out })
      const res = await call('reports:export', C, type, 'November 2026', 11, 2026, 'pdf')
      if (!res.ok) return { res }
      const buf = fs.readFileSync(out)
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise
      let text = ''; const sizes = []
      for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i); const vp = pg.getViewport({ scale: 1 }); sizes.push([Math.round(vp.width), Math.round(vp.height)]); text += (await pg.getTextContent()).items.map(it => it.str).join(' ') + '\n' }
      return { res, head: buf.subarray(0, 5).toString(), pages: doc.numPages, sizes, text: text.replace(/\s+/g, ' ') }
    }
    const bs = await call('reports:balance-sheet', C, 11, 2026)
    const pBs = await exportPdf('BALANCE_SHEET', 'neraca')
    check('pdf: the balance sheet is a real PDF (A4 portrait, 2 pages: statement + changes in equity) and shows the totals and the contra asset in brackets', pBs.head === '%PDF-' && pBs.pages === 2 && pBs.sizes[0][0] < pBs.sizes[0][1] && Math.abs(pBs.sizes[0][0] - 595) <= 2 && pBs.text.includes(idr(bs.totalAssets)) && pBs.text.includes(idr(bs.totalLiabilitiesEquity)) && /\(\d[\d.]*\)/.test(pBs.text) && pBs.text.includes('Akumulasi'), { head: pBs.head, pages: pBs.pages, sizes: pBs.sizes, hasAssets: pBs.text?.includes(idr(bs.totalAssets)) })
    check('pdf: the balance sheet carries the PPh netting note', bs.pph.creditsApplied > 0 && pBs.text.includes(idr(bs.pph.creditsApplied)) && /kredit pajak/.test(pBs.text), bs.pph)
    const pl = await call('reports:profit-loss', C, 11, 2026)
    const pPl = await exportPdf('PROFIT_LOSS', 'labarugi')
    check('pdf: the profit & loss shows revenue, expenses, estimated tax and net income', pPl.pages >= 1 && pPl.text.includes('LAPORAN LABA RUGI') && pPl.text.includes(idr(pl.totalIncome)) && pPl.text.includes(idr(pl.totalExpenses)) && pPl.text.includes(idr(pl.netIncome - pl.pph.amount)) && pPl.text.includes(idr(pl.pph.amount)), { inc: idr(pl.totalIncome) })
    const tb = await call('reports:trial-balance-summary', C, 11, 2026)
    const pTb = await exportPdf('TRIAL_BALANCE', 'saldo')
    const sumD = tb.reduce((t, r) => t + r.debit, 0)
    check('pdf: the trial balance lists accounts by type and its total equals the sum of the debits', pTb.text.includes('NERACA SALDO') && pTb.text.includes(idr(sumD)) && pTb.text.includes('PENDAPATAN') && tb.slice(0, 3).every(r => pTb.text.includes(r.name)), { sumD })
    const ar = await call('subledger:aging', C, 'AR', '2026-11-30')
    const pAr = await exportPdf('AGING', 'aging')
    check('pdf: the receivable aging is landscape, lists the customers and the total, and states the tie-out', pAr.sizes[0][0] > pAr.sizes[0][1] && pAr.text.includes('LAPORAN AGING PIUTANG USAHA') && pAr.text.includes(idr(ar.totals.total)) && pAr.text.includes('Saldo akun kontrol') && ar.rows.slice(0, 3).every(r => pAr.text.includes((r.party ?? '(Tanpa pihak)').slice(0, 12))), { sizes: pAr.sizes })
    const pCf = await exportPdf('CASH_FLOW', 'aruskas'), pPpn = await exportPdf('PPN', 'ppn'), pAp = await exportPdf('AGING_AP', 'agingap')
    check('pdf: cash flow, PPN and payable aging produce their reports too', pCf.text.includes('SALDO KAS AKHIR') && pPpn.text.includes('LAPORAN PPN') && pAp.text.includes('AGING HUTANG USAHA'))
    const hist = all(`SELECT file_name, report_type FROM report_history WHERE company_id = ? AND file_name LIKE '%.pdf'`, C)
    check('pdf: every export is recorded in the report history under its .pdf name', hist.length === 7 && hist.some(h => h.report_type === 'BALANCE_SHEET'), hist)
    // The default (no format) is still Excel.
    const xl = path.join(user, 'neraca.xlsx'); electron.dialog.showSaveDialog = async () => ({ canceled: false, filePath: xl })
    await call('reports:export', C, 'BALANCE_SHEET', 'November 2026', 11, 2026)
    check('pdf: without a format the export is still an Excel file', fs.readFileSync(xl).subarray(0, 2).toString() === 'PK')
    electron.dialog.showSaveDialog = async () => ({ canceled: true })
    check('pdf: cancelling the save dialog is a clean no-op', (await call('reports:export', C, 'PPN', 'November 2026', 11, 2026, 'pdf')).ok === false)
  }

  // ── Excel import: the bulk insert behind it (journal:bulk-insert) ───────────
  {
    const accs = await call('accounts:list', C)
    const id = (code) => accs.find(a => a.code === code).id
    const now = new Date().toISOString()
    const entry = (n, date) => ({ id: `imp-${n}`, company_id: C, period_id: null, entry_number: `IMP-UJI-${n}`, date, description: `Impor uji ${n}`, reference: undefined, entry_type: 'IMPORT', is_posted: 1, created_at: now, updated_at: now })
    const line = (e, i, accountId, type, amount) => ({ id: `${e}-l${i}`, entry_id: e, account_id: accountId, type, amount, sort_order: i, party_id: null, due_date: null })
    const count = (sql, ...p) => one(sql, ...p).c
    const entriesNow = () => count(`SELECT COUNT(*) c FROM journal_entries WHERE company_id = ? AND entry_number LIKE 'IMP-UJI-%'`, C)
    const good = [entry(1, '2026-11-12'), entry(2, '2026-11-13')]
    const goodLines = [line('imp-1', 0, id('5-2400'), 'DEBIT', 1_500_000), line('imp-1', 1, id('1-1210'), 'CREDIT', 1_500_000), line('imp-2', 0, id('5-2400'), 'DEBIT', 250_000.5), line('imp-2', 1, id('1-1210'), 'CREDIT', 250_000.5)]

    check('import: a batch that points at an account that does not exist is refused whole, and nothing is saved', /tidak ada di perusahaan ini/.test(await fails(() => call('journal:bulk-insert', [...good, entry(9, '2026-11-14')], [...goodLines, line('imp-9', 0, 'bukan-akun-nyata', 'DEBIT', 5), line('imp-9', 1, id('1-1210'), 'CREDIT', 5)])) ?? '') && await entriesNow() === 0)
    check('import: an unbalanced entry cancels the whole batch, valid entries included', /tidak seimbang/.test(await fails(() => call('journal:bulk-insert', good, [...goodLines.slice(0, 3)])) ?? '') && await entriesNow() === 0)
    check('import: an entry dated in a closed period cancels the whole batch', /periode yang sudah ditutup/.test(await fails(() => call('journal:bulk-insert', [...good, entry(3, '2026-03-05')], [...goodLines, line('imp-3', 0, id('5-2400'), 'DEBIT', 5), line('imp-3', 1, id('1-1210'), 'CREDIT', 5)])) ?? '') && await entriesNow() === 0)

    // A header or inactive account is refused too (flag one temporarily through a second connection).
    const wdb = new Database(path.join(user, 'data', 'ledgr.db'))
    try {
      wdb.prepare('UPDATE accounts SET is_active = 0 WHERE id = ?').run(id('5-2400'))
      check('import: an inactive account is refused', /non-aktif/.test(await fails(() => call('journal:bulk-insert', good, goodLines)) ?? '') && await entriesNow() === 0)
    } finally { wdb.prepare('UPDATE accounts SET is_active = 1 WHERE id = ?').run(id('5-2400')); wdb.close() }

    const res = await call('journal:bulk-insert', good, goodLines)
    check('import: a valid batch is saved, posted, balanced, with exact decimals and one audit entry each', res.ok && await entriesNow() === 2 && all(`SELECT je.is_posted, je.entry_type, (SELECT COUNT(*) FROM audit_log al WHERE al.entity_id = je.id AND al.action = 'CREATE') a, (SELECT SUM(CASE jl.type WHEN 'DEBIT' THEN jl.amount ELSE -jl.amount END) FROM journal_lines jl WHERE jl.entry_id = je.id) bal FROM journal_entries je WHERE je.company_id = ? AND je.entry_number LIKE 'IMP-UJI-%'`, C).every(r => r.is_posted === 1 && r.entry_type === 'IMPORT' && r.a === 1 && r.bal === 0) && count(`SELECT COUNT(*) c FROM journal_lines WHERE id = 'imp-2-l0' AND amount = 250000.5`) === 1)
    await call('journal:bulk-insert', good, goodLines)
    check('import: importing the same batch again adds no duplicate entries, lines or audit rows', await entriesNow() === 2 && count(`SELECT COUNT(*) c FROM journal_lines WHERE entry_id IN ('imp-1','imp-2')`) === 4 && count(`SELECT COUNT(*) c FROM audit_log WHERE entity_id IN ('imp-1','imp-2') AND action = 'CREATE'`) === 2)
    check('import: no orphan lines and foreign keys intact afterwards', count(`SELECT COUNT(*) c FROM journal_lines jl WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = jl.account_id) OR NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.id = jl.entry_id)`) === 0 && db.pragma('foreign_key_check').length === 0)
  }
  db.close()

  // ── deleting the demo company removes it all and nothing else ─────────
  check('deleting the demo company succeeds', (await fails(() => call('companies:delete', C))) === null)
  const db2 = new Database(path.join(user, 'data', 'ledgr.db'), { readonly: true })
  const tables = ['accounts', 'parties', 'journal_entries', 'periods', 'fixed_assets', 'budget_lines', 'bank_statement_lines', 'recurring_templates', 'withholding_types', 'withholdings', 'settlements', 'employees', 'payroll_runs', 'payroll_settings']
  const left = tables.map(t => [t, db2.prepare(`SELECT COUNT(*) c FROM ${t} WHERE company_id = ?`).get(C).c]).filter(([, n]) => n > 0)
  check('nothing of the demo company is left in any table', left.length === 0, left)
  check('no orphan rows anywhere (lines, settlements, depreciation, runs)', db2.prepare('SELECT (SELECT COUNT(*) FROM journal_lines jl WHERE NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.id = jl.entry_id)) + (SELECT COUNT(*) FROM payroll_lines l WHERE NOT EXISTS (SELECT 1 FROM payroll_runs r WHERE r.id = l.run_id)) + (SELECT COUNT(*) FROM employee_opening o WHERE NOT EXISTS (SELECT 1 FROM employees e WHERE e.id = o.employee_id)) + (SELECT COUNT(*) FROM settlements s WHERE NOT EXISTS (SELECT 1 FROM journal_lines l WHERE l.id = s.origin_line_id)) + (SELECT COUNT(*) FROM depreciation_entries d WHERE NOT EXISTS (SELECT 1 FROM fixed_assets f WHERE f.id = d.asset_id)) + (SELECT COUNT(*) FROM recurring_runs r WHERE NOT EXISTS (SELECT 1 FROM recurring_templates t WHERE t.id = r.template_id)) AS n').get().n === 0)
  check('FK integrity clean', db2.pragma('foreign_key_check').length === 0, db2.pragma('foreign_key_check').slice(0, 3))
  const finalList = (await call('companies:list')).map(c => JSON.stringify(c))
  check('after deleting, the company list is exactly what it was before seeding', finalList.length === before.length && before.every(b => finalList.includes(b)), [before.length, finalList.length])
  db2.close()

  const failed = results.filter(r => !r.ok)
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '\n      ' + JSON.stringify(r.detail)}`)
  console.log(`\n${results.length} checks, ${failed.length} failed`)
  console.log('Figures (YTD):', JSON.stringify(facts.ytd), '| cash', JSON.stringify(facts.cashBalances))
  app.exit(failed.length ? 1 : 0)
}).catch(e => { console.error(e.stack); app.exit(2) })
