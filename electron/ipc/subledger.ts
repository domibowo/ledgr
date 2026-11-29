import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import { snapshotEntry, logAudit } from './journal'
import {
  autoAllocate, buildAgingReport, checkAllocation, computeOpenItems, controlKindOf, diffDays,
  isIsoDate, originSide, remainingOf, round2, AP_CONTROL, AR_CONTROL,
  type AllocLine, type Allocation, type AllocationProblem, type ControlKind, type SubLine,
} from '../subledger'

type Db = ReturnType<typeof getDb>

const subTypeOf = (kind: ControlKind) => (kind === 'AR' ? AR_CONTROL : AP_CONTROL)

const assertKind = (kind: unknown): ControlKind => {
  if (kind !== 'AR' && kind !== 'AP') throw new Error('Jenis laporan tidak valid.')
  return kind
}

// Every line posted to a receivable/payable control account, with what the sub-ledger needs.
const LINE_SQL = `
  SELECT jl.id, jl.entry_id AS entryId, je.entry_number AS entryNumber, je.date, je.reference,
         je.description, je.is_posted AS isPosted, jl.type, jl.amount, jl.due_date AS dueDate,
         jl.party_id AS partyId, p.name AS partyName, je.company_id AS companyId, a.sub_type AS subType
  FROM journal_lines jl
  JOIN journal_entries je ON je.id = jl.entry_id
  JOIN accounts a ON a.id = jl.account_id
  LEFT JOIN parties p ON p.id = jl.party_id
`

type RawLine = Omit<SubLine, 'isPosted'> & { isPosted: number; companyId: string; subType: string | null }

const toAllocLine = (r: RawLine): AllocLine => {
  const { subType, ...rest } = r
  return { ...rest, isPosted: !!r.isPosted, kind: controlKindOf(subType) }
}

function loadLines(db: Db, companyId: string, kind: ControlKind, partyId?: string): SubLine[] {
  const rows = db.prepare(`
    ${LINE_SQL}
    WHERE je.company_id = ? AND a.sub_type = ? ${partyId ? 'AND jl.party_id = ?' : ''}
    ORDER BY je.date, je.entry_number, jl.sort_order
  `).all(companyId, subTypeOf(kind), ...(partyId ? [partyId] : [])) as RawLine[]
  return rows.map(toAllocLine)
}

const ALLOC_SQL = 'SELECT id, origin_line_id AS originLineId, settling_line_id AS settlingLineId, amount FROM settlements'

function loadAllocations(db: Db, companyId: string, partyId?: string): Allocation[] {
  return db.prepare(`${ALLOC_SQL} WHERE company_id = ? ${partyId ? 'AND party_id = ?' : ''}`)
    .all(companyId, ...(partyId ? [partyId] : [])) as Allocation[]
}

// ── Aging report (shared with the Excel export in reports.ts) ────────────────────────

export function agingFor(db: Db, companyId: string, kind: ControlKind, asOf: string) {
  const lines = loadLines(db, companyId, kind)
  const report = buildAgingReport(computeOpenItems(lines, loadAllocations(db, companyId), kind, asOf), kind, asOf)

  // Independent of the allocation maths above: the control account's balance straight from
  // the journal, on the same date. If the two ever disagree something is wrong, and the
  // report says so instead of hiding it.
  const { v } = db.prepare(`
    SELECT COALESCE(SUM(CASE jl.type WHEN ? THEN jl.amount ELSE -jl.amount END), 0) AS v
    FROM journal_lines jl
    JOIN journal_entries je ON je.id = jl.entry_id
    JOIN accounts a ON a.id = jl.account_id
    WHERE je.company_id = ? AND a.sub_type = ? AND je.date <= ?
  `).get(originSide(kind), companyId, subTypeOf(kind), asOf) as { v: number }
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM accounts WHERE company_id = ? AND sub_type = ?')
    .get(companyId, subTypeOf(kind)) as { c: number }

  const ledgerBalance = round2(v)
  return { ...report, ledgerBalance, difference: round2(report.totals.total - ledgerBalance), controlAccounts: c }
}

// ── Allocation helpers ───────────────────────────────────────────────────────────

const PROBLEM_TEXT: Record<AllocationProblem, string> = {
  amount: 'Jumlah alokasi harus lebih dari nol.',
  self: 'Sebuah baris tidak bisa dialokasikan ke dirinya sendiri.',
  company: 'Kedua baris berasal dari perusahaan yang berbeda.',
  kind: 'Tagihan dan pembayaran harus berada pada jenis akun yang sama (piutang dengan piutang, atau hutang dengan hutang).',
  side: 'Tagihan harus berada di sisi saldo normal akun, dan pembayaran di sisi sebaliknya.',
  party_missing: 'Kedua baris harus sudah memiliki pelanggan/pemasok.',
  party_mismatch: 'Tagihan dan pembayaran milik pihak yang berbeda.',
  not_posted: 'Kedua entri harus sudah diposting sebelum bisa dialokasikan.',
  exceeds_origin: 'Alokasi melebihi sisa tagihan.',
  exceeds_credit: 'Alokasi melebihi sisa pembayaran.',
}

// An entry's snapshot for the audit log, extended with the allocations touching its lines.
function snapshotWithAllocations(db: Db, entryId: string) {
  const base = snapshotEntry(db, entryId)
  if (!base) return null
  const settlements = db.prepare(`
    SELECT DISTINCT s.id, s.party_id, s.origin_line_id, s.settling_line_id, s.amount
    FROM settlements s
    JOIN journal_lines jl ON jl.id IN (s.origin_line_id, s.settling_line_id)
    WHERE jl.entry_id = ?
    ORDER BY s.created_at, s.id
  `).all(entryId)
  return { ...base, settlements }
}

function auditEntries(db: Db, before: Map<string, { companyId: string; entryNumber: string; snap: unknown }>) {
  for (const [entryId, b] of before) {
    logAudit(db, {
      companyId: b.companyId, entityId: entryId, entryNumber: b.entryNumber,
      action: 'UPDATE', before: b.snap, after: snapshotWithAllocations(db, entryId),
    })
  }
}

// ── IPC ────────────────────────────────────────────────────────────────────────────

export function registerSubledgerHandlers() {
  const db = () => getDb()

  ipcMain.handle('subledger:aging', (_e, companyId: string, kind: string, asOf: string) => {
    if (!isIsoDate(asOf)) throw new Error('Tanggal laporan tidak valid.')
    return agingFor(db(), companyId, assertKind(kind), asOf)
  })

  // Everything about one party: what it still owes (or is owed), unapplied credits, and the
  // allocation history. `today` only drives "days overdue"; open items include every line
  // regardless of date so a future-dated invoice can still be settled.
  ipcMain.handle('subledger:party-card', (_e, companyId: string, partyId: string, today: string) => {
    if (!isIsoDate(today)) throw new Error('Tanggal tidak valid.')
    const party = db().prepare('SELECT * FROM parties WHERE id = ? AND company_id = ?').get(partyId, companyId)
    if (!party) throw new Error('Pihak tidak ditemukan.')

    const allocations = loadAllocations(db(), companyId, partyId)
    const sections = (['AR', 'AP'] as ControlKind[]).flatMap(kind => {
      const lines = loadLines(db(), companyId, kind, partyId)
      if (lines.length === 0) return []
      const ids = new Set(lines.map(l => l.id))
      const mine = allocations.filter(a => ids.has(a.originLineId) && ids.has(a.settlingLineId))
      const open = computeOpenItems(lines, mine, kind, '9999-12-31')
      const origins = open.origins.map(o => {
        const daysPastDue = diffDays(today, o.dueDate ?? o.date)
        return { ...o, daysPastDue, overdue: daysPastDue > 0 }
      })
      const byId = new Map(lines.map(l => [l.id, l]))
      return [{
        kind,
        origins,
        credits: open.credits,
        totals: {
          open: round2(origins.reduce((s, o) => s + o.open, 0)),
          overdue: round2(origins.filter(o => o.overdue).reduce((s, o) => s + o.open, 0)),
          unapplied: round2(open.credits.reduce((s, c) => s + c.open, 0)),
        },
        allocations: mine.map(a => {
          const o = byId.get(a.originLineId)!, c = byId.get(a.settlingLineId)!
          return {
            id: a.id, amount: a.amount,
            originEntryNumber: o.entryNumber, originReference: o.reference, originDate: o.date,
            settlingEntryNumber: c.entryNumber, settlingReference: c.reference, settlingDate: c.date,
          }
        }),
      }]
    })
    return { party, sections }
  })

  // Suggested allocation of one credit (receipt/payment) across the party's open invoices.
  ipcMain.handle('subledger:suggest', (_e, creditLineId: string) => {
    const raw = db().prepare(`${LINE_SQL} WHERE jl.id = ?`).get(creditLineId) as RawLine | undefined
    if (!raw) throw new Error('Baris jurnal tidak ditemukan.')
    const credit = toAllocLine(raw)
    if (!credit.kind || !credit.partyId) return []

    const lines = loadLines(db(), credit.companyId, credit.kind, credit.partyId)
    const ids = new Set(lines.map(l => l.id))
    const allocs = loadAllocations(db(), credit.companyId, credit.partyId).filter(a => ids.has(a.originLineId) && ids.has(a.settlingLineId))
    const { origins } = computeOpenItems(lines, allocs, credit.kind, '9999-12-31')
    const creditOpen = remainingOf(credit, allocs)
    return autoAllocate(creditOpen, origins.filter(o => o.isPosted))
  })

  ipcMain.handle('subledger:allocate', (_e, items: { originLineId: string; settlingLineId: string; amount: number }[]) => {
    if (!Array.isArray(items) || items.length === 0) throw new Error('Tidak ada alokasi yang dikirim.')
    if (items.length > 500) throw new Error('Terlalu banyak alokasi sekaligus.')

    const getRaw = db().prepare(`${LINE_SQL} WHERE jl.id = ?`)
    const getAllocs = db().prepare(`${ALLOC_SQL} WHERE origin_line_id = ? OR settling_line_id = ?`)
    const insert = db().prepare(`
      INSERT INTO settlements (id, company_id, party_id, origin_line_id, settling_line_id, amount)
      VALUES (?, ?, ?, ?, ?, ?)
    `)

    const run = db().transaction(() => {
      const lineCache = new Map<string, AllocLine>()
      const remaining = new Map<string, number>()
      const load = (id: string) => {
        let l = lineCache.get(id)
        if (!l) {
          const raw = getRaw.get(id) as RawLine | undefined
          if (!raw) throw new Error('Salah satu baris jurnal tidak ditemukan.')
          l = toAllocLine(raw)
          lineCache.set(id, l)
          remaining.set(id, remainingOf(l, getAllocs.all(id, id) as Allocation[]))
        }
        return l
      }

      const before = new Map<string, { companyId: string; entryNumber: string; snap: unknown }>()
      const remember = (l: AllocLine) => {
        if (!before.has(l.entryId)) before.set(l.entryId, { companyId: l.companyId, entryNumber: l.entryNumber, snap: snapshotWithAllocations(db(), l.entryId) })
      }

      for (const it of items) {
        const origin = load(String(it.originLineId)), credit = load(String(it.settlingLineId))
        const amount = round2(Number(it.amount))
        const problem = checkAllocation(origin, credit, amount, remaining.get(origin.id)!, remaining.get(credit.id)!)
        if (problem) throw new Error(`${PROBLEM_TEXT[problem]} (${origin.entryNumber} ↔ ${credit.entryNumber})`)

        remember(origin); remember(credit)
        insert.run(randomUUID(), origin.companyId, origin.partyId, origin.id, credit.id, amount)
        remaining.set(origin.id, round2(remaining.get(origin.id)! - amount))
        remaining.set(credit.id, round2(remaining.get(credit.id)! - amount))
      }
      auditEntries(db(), before)
    })
    run()
    return { ok: true, count: items.length }
  })

  ipcMain.handle('subledger:unallocate', (_e, id: string) => {
    const s = db().prepare(`${ALLOC_SQL} WHERE id = ?`).get(id) as Allocation | undefined
    if (!s) return { ok: true }
    const run = db().transaction(() => {
      const before = new Map<string, { companyId: string; entryNumber: string; snap: unknown }>()
      for (const lineId of [s.originLineId, s.settlingLineId]) {
        const raw = db().prepare(`${LINE_SQL} WHERE jl.id = ?`).get(lineId) as RawLine | undefined
        if (raw && !before.has(raw.entryId)) {
          before.set(raw.entryId, { companyId: raw.companyId, entryNumber: raw.entryNumber, snap: snapshotWithAllocations(db(), raw.entryId) })
        }
      }
      db().prepare('DELETE FROM settlements WHERE id = ?').run(id)
      auditEntries(db(), before)
    })
    run()
    return { ok: true }
  })
}
