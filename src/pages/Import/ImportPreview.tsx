import { useState, useEffect, useRef } from 'react'
import { CheckCircle2, AlertTriangle, Copy, PlusCircle, SkipForward, ScanSearch, Pencil, RotateCcw } from 'lucide-react'
import type { ImportMode, MappedRow } from './index'
import { formatIDR } from '../../utils/currency'
import { accountDb, journalDb, partyDb } from '../../lib/db'
import type { Account } from '../../types/account.types'
import { controlKindOf } from '../../types/party.types'
import { exactKey } from '../../lib/partyMatch'
import { addDays } from '../../utils/date'
import { resolveAccount } from './accountResolve'
import { isIsoDate } from './importDate'
import { isTemplateExample } from './importTemplates'
import { applyGroupRules, SIBLING_ISSUE, UNBALANCED_ISSUE } from './groupRules'
import { isElectron } from '../../lib/useDb'
import { useCompanyStore } from '../../store/company.store'
import type { JournalEntry } from '../../types/transaction.types'
import { applyCorrections, saveCorrection, deleteCorrection } from './correctionMemory'
import type { StringField } from './correctionMemory'
import { useTranslation } from '../../lib/i18n'

type Props = {
  mode:       ImportMode
  mappedRows: MappedRow[]
  onBack:     () => void
  onSuccess:  () => void
}

type DiffState = 'new' | 'duplicate' | 'near' | 'warn'

type RowResult = {
  row:       MappedRow
  original:  MappedRow                                // raw values before correction
  autoFixed: Partial<Record<StringField, string>>     // field → original raw (auto-corrected)
  state:     DiffState
  issues:    string[]
}

type FilterTab = 'all' | 'new' | 'duplicate' | 'near' | 'warn'

function entryKey(date: string, entryNumber: string, description: string): string {
  return `${date}||${entryNumber.trim().toLowerCase()}||${description.trim().toLowerCase()}`
}

function existingEntryKey(e: JournalEntry): string {
  return entryKey(e.date, e.entry_number ?? '', e.description ?? '')
}

function lineKey(date: string, accountId: string, type: string, amount: number): string {
  return `${date}|${accountId.trim().toLowerCase()}|${type}|${amount.toFixed(2)}`
}

const TEMPLATE_EXAMPLE_ISSUE = 'Baris contoh dari template — hapus dari file, atau ubah keterangannya'

// `accounts` is null outside the desktop app (no chart of accounts to check against).
function validateRow(row: MappedRow, accounts: Account[] | null): string[] {
  const issues: string[] = []
  if (isTemplateExample(row.description)) issues.push(TEMPLATE_EXAMPLE_ISSUE)
  if (!row.date)         issues.push('Tanggal kosong')
  else if (!isIsoDate(row.date)) issues.push('Format tanggal tidak dikenali')
  if (!row.account_name) issues.push('Nama akun kosong')
  if (row.debit === 0 && row.credit === 0) issues.push('Debit & kredit keduanya 0')
  if (row.debit > 0 && row.credit > 0)     issues.push('Debit & kredit keduanya > 0')
  if (accounts && row.account_name && !resolveAccount(accounts, row.account_code, row.account_name)) {
    issues.push('Akun tidak ditemukan di Bagan Akun')
  }
  return issues
}

// validateRow (and the 'near'-state duplicate message below) run outside any
// component, so they always produce the Indonesian string as a stable id.
// This map supplies the English translation for display via t(id, ...).
const ISSUE_TRANSLATIONS: Record<string, string> = {
  'Tanggal kosong': 'Date is empty',
  [TEMPLATE_EXAMPLE_ISSUE]: 'Example row from the template — remove it from the file, or change its description',
  [SIBLING_ISSUE]: 'Another row of this entry has a problem — the whole entry is skipped',
  [UNBALANCED_ISSUE]: 'Entry is not balanced (debit ≠ credit) — skipped',
  'Format tanggal tidak dikenali': 'Date format not recognised (use dd/mm/yyyy or yyyy-mm-dd)',
  'Nama akun kosong': 'Account name is empty',
  'Akun tidak ditemukan di Bagan Akun': 'Account not found in the chart of accounts',
  'Debit & kredit keduanya 0': 'Debit & credit are both 0',
  'Debit & kredit keduanya > 0': 'Debit & credit are both > 0',
  'Baris serupa sudah ada di jurnal': 'A similar row already exists in the journal',
}

const DIFF_META: Record<DiffState, { id: string; en: string; color: string; bg: string; border: string; icon: React.ReactNode }> = {
  new:       { id: 'Baru',                 en: 'New',                 color: 'var(--income)',    bg: 'rgba(0,200,100,0.04)', border: 'var(--income)',   icon: <PlusCircle    size={12} /> },
  duplicate: { id: 'Duplikat',             en: 'Duplicate',           color: 'var(--text-hint)', bg: 'var(--page-bg)',       border: 'var(--border)',   icon: <Copy          size={12} /> },
  near:      { id: 'Kemungkinan Duplikat', en: 'Possible Duplicate',  color: 'var(--pending)',   bg: 'var(--pending-bg)',    border: 'var(--pending)', icon: <ScanSearch    size={12} /> },
  warn:      { id: 'Peringatan',           en: 'Warning',             color: 'var(--expense)',   bg: 'var(--expense-bg)',    border: 'var(--expense)', icon: <AlertTriangle size={12} /> },
}


export function ImportPreview({ mappedRows, onBack, onSuccess }: Props) {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [results, setResults]     = useState<RowResult[]>([])
  const [loading, setLoading]     = useState(true)
  const [filter, setFilter]       = useState<FilterTab>('all')
  const [importing, setImporting] = useState(false)
  const [done, setDone]           = useState(false)
  const [importedCount, setImportedCount] = useState(0)
  const [asDraft, setAsDraft] = useState(false)
  const [importedAsDraft, setImportedAsDraft] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  // Inline edit state: { rowIdx, field }
  const [editing, setEditing]     = useState<{ rowIdx: number; field: StringField } | null>(null)
  const [editVal, setEditVal]     = useState('')
  const editRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    async function run() {
      setLoading(true)
      let existingEntryKeys = new Set<string>()
      let existingLineKeys  = new Set<string>()
      let chart: Account[] | null = null

      if (isElectron && activeCompanyId) {
        try {
          chart = await accountDb.list(activeCompanyId)
          setAccounts(chart)
        } catch { /* non-fatal: rows are then not checked against the chart */ }
        try {
          const [entries, fingerprints] = await Promise.all([
            journalDb.list(activeCompanyId),
            journalDb.dedupFingerprints(activeCompanyId),
          ])
          existingEntryKeys = new Set(entries.map(existingEntryKey))
          existingLineKeys  = new Set(
            fingerprints.map(f => lineKey(f.date, f.account_id, f.type, f.amount))
          )
        } catch { /* non-fatal */ }
      }

      // Pass 1: per-row validation + stored-correction auto-fix (independent of grouping).
      const prepared = mappedRows.map(original => {
        const { corrected, changed } = applyCorrections(original)
        return { original, corrected, changed, issues: validateRow(corrected, chart) }
      })
      type Prepared = (typeof prepared)[number]

      // Pass 2: group rows into journal entries the same way doImport() will —
      // by entry_number, or date+description — so multi-line entries aren't
      // mistaken for duplicates of their own lines. An entry repeated across
      // several uploaded files (overlapping exports) is still caught, because
      // seenEntryKeys accumulates once per group, not once per row.
      const seenEntryKeys = new Set(existingEntryKeys)
      const groupOrder: string[] = []
      const groups = new Map<string, Prepared[]>()
      for (const p of prepared) {
        if (p.issues.length > 0) continue // rows with issues aren't grouped/imported
        // Scope grouping to the source file: two different files reusing the same
        // entry_number must never be merged into one multi-line entry — that's
        // either a genuine duplicate (caught below via eKey) or a coincidental
        // collision, neither of which should combine into a single fabricated entry.
        const key = `${p.corrected.sourceFile ?? ''}||${p.corrected.entry_number || `${p.corrected.date}__${p.corrected.description}`}`
        if (!groups.has(key)) { groups.set(key, []); groupOrder.push(key) }
        groups.get(key)!.push(p)
      }

      const resultFor = new Map<Prepared, RowResult>()
      for (const key of groupOrder) {
        const groupRows = groups.get(key)!
        const eKey = entryKey(groupRows[0].corrected.date, groupRows[0].corrected.entry_number, groupRows[0].corrected.description)
        const isDup = seenEntryKeys.has(eKey)
        if (!isDup) seenEntryKeys.add(eKey)

        for (const p of groupRows) {
          if (isDup) {
            resultFor.set(p, { row: p.corrected, original: p.original, autoFixed: p.changed, state: 'duplicate', issues: [] })
            continue
          }
          const lineType  = p.corrected.debit > 0 ? 'DEBIT' : 'CREDIT'
          const lineAmt   = p.corrected.debit > 0 ? p.corrected.debit : p.corrected.credit
          // Existing fingerprints hold real account ids, so compare on the resolved id.
          const accountId = (chart && resolveAccount(chart, p.corrected.account_code, p.corrected.account_name)?.id)
            || p.corrected.account_code || p.corrected.account_name
          const lKey = lineKey(p.corrected.date, accountId, lineType, lineAmt)
          resultFor.set(p, existingLineKeys.has(lKey)
            ? { row: p.corrected, original: p.original, autoFixed: p.changed, state: 'near', issues: ['Baris serupa sudah ada di jurnal'] }
            : { row: p.corrected, original: p.original, autoFixed: p.changed, state: 'new', issues: [] })
        }
      }

      const built: RowResult[] = prepared.map(p =>
        p.issues.length > 0
          ? { row: p.corrected, original: p.original, autoFixed: p.changed, state: 'warn', issues: p.issues }
          : resultFor.get(p)!
      )

      setResults(applyGroupRules(built))
      setLoading(false)
    }
    run()
  }, [mappedRows, activeCompanyId])

  // Focus input when entering edit mode
  useEffect(() => {
    if (editing) editRef.current?.focus()
  }, [editing])

  function startEdit(rowIdx: number, field: StringField, currentVal: string) {
    setEditing({ rowIdx, field })
    setEditVal(currentVal)
  }

  function commitEdit() {
    if (!editing) return
    const { rowIdx, field } = editing
    const result = results[rowIdx]
    const rawOriginal = result.original[field] as string

    saveCorrection(field, rawOriginal, editVal)

    // Update the row in-place and re-validate
    setResults(prev => {
      const next = [...prev]
      const updated: MappedRow = { ...next[rowIdx].row, [field]: editVal }
      const issues = validateRow(updated, accounts)
      next[rowIdx] = {
        ...next[rowIdx],
        row: updated,
        autoFixed: {
          ...next[rowIdx].autoFixed,
          ...(editVal.trim().toLowerCase() !== rawOriginal.trim().toLowerCase()
            ? { [field]: rawOriginal }
            : (() => { const a = { ...next[rowIdx].autoFixed }; delete a[field]; return a })()),
        },
        state:  issues.length > 0 ? 'warn' : next[rowIdx].state === 'warn' ? 'new' : next[rowIdx].state,
        issues,
      }
      return applyGroupRules(next)
    })
    setEditing(null)
  }

  function revertField(rowIdx: number, field: StringField) {
    const result = results[rowIdx]
    const rawOriginal = result.original[field] as string
    deleteCorrection(field, rawOriginal)

    setResults(prev => {
      const next = [...prev]
      const updated: MappedRow = { ...next[rowIdx].row, [field]: rawOriginal }
      const autoFixed = { ...next[rowIdx].autoFixed }
      delete autoFixed[field]
      const issues = validateRow(updated, accounts)
      next[rowIdx] = {
        ...next[rowIdx],
        row: updated,
        autoFixed,
        state:  issues.length > 0 ? 'warn' : next[rowIdx].state,
        issues,
      }
      return applyGroupRules(next)
    })
  }

  const newRows  = results.filter(r => r.state === 'new')
  const dupRows  = results.filter(r => r.state === 'duplicate')
  const nearRows = results.filter(r => r.state === 'near')
  const warnRows = results.filter(r => r.state === 'warn')

  const showSourceFile = new Set(mappedRows.map(r => r.sourceFile).filter(Boolean)).size > 1

  const totalDebit  = newRows.reduce((s, r) => s + r.row.debit,  0)
  const totalCredit = newRows.reduce((s, r) => s + r.row.credit, 0)
  const balanced    = Math.abs(totalDebit - totalCredit) < 0.01

  const visibleResults = filter === 'all'       ? results
                       : filter === 'new'       ? newRows
                       : filter === 'duplicate' ? dupRows
                       : filter === 'near'      ? nearRows
                                                : warnRows

  const autoFixedCount = results.filter(r => Object.keys(r.autoFixed).length > 0).length

  async function doImport() {
    if (newRows.length === 0) return
    setImporting(true)
    setImportError(null)
    try {
      if (isElectron && activeCompanyId) {
        const groups = new Map<string, MappedRow[]>()
        for (const { row } of newRows) {
          // Same file-scoped key as the dedup pass above — keeps entries from
          // different files with a coincidentally-matching number from being
          // merged into one fabricated multi-line entry.
          const key = `${row.sourceFile ?? ''}||${row.entry_number || `${row.date}__${row.description}`}`
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key)!.push(row)
        }

        const chart = accounts ?? await accountDb.list(activeCompanyId)

        // Customers/vendors named in the file: reuse a saved party with the same name,
        // otherwise create one — but only for lines that land on a receivable/payable account.
        const known = new Map((await partyDb.list(activeCompanyId)).map(p => [exactKey(p.name), p]))
        const partyFor = async (name: string, kind: 'AR' | 'AP') => {
          const key = exactKey(name)
          let p = known.get(key)
          if (!p) {
            const res = await partyDb.upsert({
              id: crypto.randomUUID(), company_id: activeCompanyId, type: kind === 'AR' ? 'CUSTOMER' : 'VENDOR',
              name: name.trim(), npwp: null, address: null, email: null, phone: null, payment_terms_days: 30, is_active: 1,
            })
            p = { ...res.party, usage_count: 0, ar_balance: 0, ap_balance: 0 }
            known.set(key, p)
          }
          return p
        }

        const entries: Parameters<typeof journalDb.bulk>[0] = []
        const lines:   Parameters<typeof journalDb.bulk>[1] = []
        const now = new Date().toISOString()

        for (const [, groupRows] of groups) {
          const first   = groupRows[0]
          const entryId = crypto.randomUUID()
          entries.push({
            id:           entryId,
            company_id:   activeCompanyId,
            period_id:    null,
            entry_number: first.entry_number || `IMP-${Date.now()}`,
            date:         first.date,
            description:  first.description,
            reference:    first.reference || undefined,
            entry_type:   'IMPORT',
            is_posted:    asDraft ? 0 : 1,
            created_at:   now,
            updated_at:   now,
          })
          for (const [i, row] of groupRows.entries()) {
            // Rows without a matching account were flagged and are not in newRows.
            const account = resolveAccount(chart, row.account_code, row.account_name)
            if (!account) throw new Error(`Akun "${row.account_code || row.account_name}" tidak ditemukan.`)
            const kind = controlKindOf(account)
            let party_id: string | null = null
            let due_date: string | null = null
            if (kind && row.party.trim()) {
              const p = await partyFor(row.party, kind)
              party_id = p.id
              if (isIsoDate(row.date)) due_date = addDays(row.date, p.payment_terms_days)
            }
            const base = { entry_id: entryId, account_id: account.id, party_id, due_date }
            if (row.debit > 0)  lines.push({ id: crypto.randomUUID(), ...base, type: 'DEBIT',  amount: row.debit,  sort_order: i * 2 })
            if (row.credit > 0) lines.push({ id: crypto.randomUUID(), ...base, type: 'CREDIT', amount: row.credit, sort_order: i * 2 + 1 })
          }
        }

        await journalDb.bulk(entries, lines)
      }
      setImportedCount(newRows.length)
      setImportedAsDraft(asDraft)
      setDone(true)
    } catch (err) {
      console.error('Import failed', err)
      setImportError(err instanceof Error ? err.message : String(err))
    } finally {
      setImporting(false)
    }
  }

  if (done) {
    return (
      <div style={{ padding: 48, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <CheckCircle2 size={56} color="var(--income)" />
        <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Import Berhasil!', 'Import Successful!')}</p>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
          <StatChip label={t('Diimpor', 'Imported')}                    value={importedCount}  color="var(--income)" />
          {dupRows.length  > 0 && <StatChip label={t('Dilewati (duplikat)', 'Skipped (duplicate)')}       value={dupRows.length}  color="var(--text-hint)" />}
          {nearRows.length > 0 && <StatChip label={t('Dilewati (mungkin dup)', 'Skipped (possible dup)')}    value={nearRows.length} color="var(--pending)" />}
          {warnRows.length > 0 && <StatChip label={t('Dilewati (peringatan)', 'Skipped (warning)')}     value={warnRows.length} color="var(--expense)" />}
        </div>
        {importedAsDraft && (
          <p style={{ margin: 0, maxWidth: 460, textAlign: 'center', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {t('Entri disimpan sebagai Draf. Periksa di menu Jurnal; ubah atau hapus yang keliru, lalu Posting yang sudah benar.', 'Entries were saved as Drafts. Review them under Journal; edit or delete any that are wrong, then Post the correct ones.')}
          </p>
        )}
        <button
          type="button"
          onClick={onSuccess}
          style={{ padding: '8px 22px', borderRadius: 8, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', marginTop: 8 }}
        >
          {t('Import File Lain', 'Import Another File')}
        </button>
      </div>
    )
  }

  const thStyle: React.CSSProperties = {
    padding: '8px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700,
    color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em',
    background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap',
  }
  const tdStyle: React.CSSProperties = {
    padding: '7px 12px', fontSize: 12, color: 'var(--text-primary)',
    borderBottom: '1px solid var(--border)', verticalAlign: 'middle',
  }

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Summary cards */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <SummaryCard label={t('Total', 'Total')}    value={results.length} color="var(--brand)"    />
        <SummaryCard label={t('Baru', 'New')}     value={newRows.length}  color="var(--income)"  />
        {dupRows.length  > 0 && <SummaryCard label={t('Duplikat', 'Duplicate')}         value={dupRows.length}  color="var(--text-secondary)" />}
        {nearRows.length > 0 && <SummaryCard label={t('Mungkin Duplikat', 'Possible Duplicate')} value={nearRows.length} color="var(--pending)" />}
        {warnRows.length > 0 && <SummaryCard label={t('Peringatan', 'Warning')}       value={warnRows.length} color="var(--expense)" />}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <SummaryCard label={t('Debit', 'Debit')}  value={formatIDR(totalDebit)}  color="var(--income)"  />
          <SummaryCard label={t('Kredit', 'Credit')} value={formatIDR(totalCredit)} color="var(--expense)" />
          {balanced
            ? <Pill color="var(--income)"  bg="var(--income-bg)">✓ {t('Seimbang', 'Balanced')}</Pill>
            : <Pill color="var(--expense)" bg="var(--expense-bg)">⚠ {t('Tidak seimbang', 'Not balanced')}</Pill>
          }
        </div>
      </div>

      {/* Auto-correction notice */}
      {autoFixedCount > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: 'var(--pending-bg)', border: '1px solid var(--pending)', borderRadius: 8 }}>
          <Pencil size={13} color="var(--pending)" style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 12, color: 'var(--pending)', fontWeight: 600 }}>
            {t(`${autoFixedCount} baris dikoreksi otomatis dari memori koreksi sebelumnya.`, `${autoFixedCount} row(s) auto-corrected from previous correction memory.`)}
            <span style={{ fontWeight: 400, marginLeft: 4 }}>{t('Klik sel untuk mengedit atau batalkan koreksi.', 'Click a cell to edit or undo the correction.')}</span>
          </span>
        </div>
      )}

      {/* Filter tabs */}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {([
          { key: 'all',       label: t(`Semua (${results.length})`, `All (${results.length})`) },
          { key: 'new',       label: t(`Baru (${newRows.length})`, `New (${newRows.length})`) },
          { key: 'duplicate', label: t(`Duplikat (${dupRows.length})`, `Duplicate (${dupRows.length})`) },
          { key: 'near',      label: t(`Mungkin Duplikat (${nearRows.length})`, `Possible Duplicate (${nearRows.length})`) },
          { key: 'warn',      label: t(`Peringatan (${warnRows.length})`, `Warning (${warnRows.length})`) },
        ] as { key: FilterTab; label: string }[])
          .filter(ft => ft.key === 'all' || ft.key === 'new'
            || (ft.key === 'duplicate' && dupRows.length > 0)
            || (ft.key === 'near'      && nearRows.length > 0)
            || (ft.key === 'warn'      && warnRows.length > 0))
          .map(ft => (
            <button
              key={ft.key}
              type="button"
              onClick={() => setFilter(ft.key)}
              style={{
                padding: '5px 14px', borderRadius: 6, border: '1px solid',
                borderColor: filter === ft.key ? 'var(--brand)' : 'var(--border)',
                background:  filter === ft.key ? 'var(--brand-light)' : 'var(--card-bg)',
                color:       filter === ft.key ? 'var(--brand)' : 'var(--text-secondary)',
                fontSize: 12, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {ft.label}
            </button>
          ))}
      </div>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {(['new', 'duplicate', 'near', 'warn'] as DiffState[]).map(s => {
          const m = DIFF_META[s]
          return (
            <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: m.color }}>
              {m.icon} {t(m.id, m.en)}
              {s === 'duplicate' && <span style={{ color: 'var(--text-hint)', fontWeight: 400 }}>— {t('dilewati', 'skipped')}</span>}
              {s === 'near'      && <span style={{ color: 'var(--text-hint)', fontWeight: 400 }}>— {t('dilewati (periksa manual)', 'skipped (check manually)')}</span>}
              {s === 'warn'      && <span style={{ color: 'var(--text-hint)', fontWeight: 400 }}>— {t('perlu diperbaiki', 'needs fixing')}</span>}
            </span>
          )
        })}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--pending)' }}>
          <Pencil size={11} /> {t('Dikoreksi otomatis', 'Auto-corrected')}
        </span>
      </div>

      {/* Table */}
      <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid var(--border)' }}>
        {loading ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-hint)', fontSize: 13 }}>
            {t('Memeriksa duplikat…', 'Checking for duplicates…')}
          </div>
        ) : (
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th style={thStyle}>#</th>
                <th style={thStyle}>{t('Status', 'Status')}</th>
                <th style={thStyle}>{t('Tanggal', 'Date')}</th>
                <th style={thStyle}>{t('No. Jurnal', 'Entry No.')}</th>
                <th style={thStyle}>{t('Keterangan', 'Description')}</th>
                <th style={thStyle}>{t('Kode Akun', 'Account Code')}</th>
                <th style={thStyle}>{t('Nama Akun', 'Account Name')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Debit', 'Debit')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Kredit', 'Credit')}</th>
                <th style={thStyle}>{t('Ref', 'Ref')}</th>
                {showSourceFile && <th style={thStyle}>{t('File Sumber', 'Source File')}</th>}
              </tr>
            </thead>
            <tbody>
              {visibleResults.map((result, visIdx) => {
                const { row, state, issues, autoFixed } = result
                const rowIdx   = results.indexOf(result)
                const m        = DIFF_META[state]
                const isDup    = state === 'duplicate' || state === 'near'
                const isNew    = state === 'new' || state === 'warn'

                function EditableCell({ field, value, mono = false }: { field: StringField; value: string; mono?: boolean }) {
                  const isEditing   = editing?.rowIdx === rowIdx && editing.field === field
                  const wasFixed    = field in autoFixed
                  const canEdit     = isNew && !isDup

                  if (isEditing) {
                    return (
                      <input
                        ref={editRef}
                        value={editVal}
                        onChange={e => setEditVal(e.target.value)}
                        onBlur={commitEdit}
                        onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') setEditing(null) }}
                        style={{
                          width: '100%', minWidth: 80, fontSize: 12, fontFamily: mono ? 'monospace' : undefined,
                          background: 'var(--brand-light)', border: '1.5px solid var(--brand)',
                          borderRadius: 4, padding: '2px 6px', color: 'var(--text-primary)', outline: 'none',
                        }}
                      />
                    )
                  }

                  return (
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: canEdit ? 'text' : 'default' }}
                      onClick={() => canEdit && startEdit(rowIdx, field, value)}
                      title={wasFixed ? t(`Dikoreksi dari: "${autoFixed[field]}"`, `Corrected from: "${autoFixed[field]}"`) : canEdit ? t('Klik untuk mengedit', 'Click to edit') : undefined}
                    >
                      {wasFixed && (
                        <span style={{ color: 'var(--pending)', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                          <Pencil size={10} />
                        </span>
                      )}
                      <span style={{
                        fontFamily: mono ? 'monospace' : undefined,
                        color: wasFixed ? 'var(--pending)' : undefined,
                        fontSize: mono ? 11 : undefined,
                      }}>
                        {value || '—'}
                      </span>
                      {wasFixed && (
                        <button
                          type="button"
                          title={t(`Batalkan koreksi, kembalikan ke "${autoFixed[field]}"`, `Undo correction, revert to "${autoFixed[field]}"`)}
                          onClick={e => { e.stopPropagation(); revertField(rowIdx, field) }}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 2, flexShrink: 0 }}
                        >
                          <RotateCcw size={10} />
                        </button>
                      )}
                    </div>
                  )
                }

                return (
                  <tr
                    key={visIdx}
                    title={issues.map(iss => t(iss, ISSUE_TRANSLATIONS[iss] ?? iss)).join(', ')}
                    style={{ background: m.bg, borderLeft: `3px solid ${m.border}`, opacity: isDup ? 0.55 : 1 }}
                    onMouseEnter={e => (e.currentTarget.style.filter = 'brightness(0.97)')}
                    onMouseLeave={e => (e.currentTarget.style.filter = '')}
                  >
                    <td style={{ ...tdStyle, color: 'var(--text-hint)', width: 32, textDecoration: isDup ? 'line-through' : 'none' }}>
                      {rowIdx + 1}
                    </td>
                    <td style={tdStyle}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: m.color }}>
                        {m.icon}
                        {state === 'warn' || state === 'near'
                          ? (issues[0] ? t(issues[0], ISSUE_TRANSLATIONS[issues[0]] ?? issues[0]) : t(m.id, m.en))
                          : t(m.id, m.en)}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                      <EditableCell field="date" value={row.date} />
                    </td>
                    <td style={tdStyle}>
                      <EditableCell field="entry_number" value={row.entry_number} mono />
                    </td>
                    <td style={{ ...tdStyle, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <EditableCell field="description" value={row.description} />
                    </td>
                    <td style={tdStyle}>
                      <EditableCell field="account_code" value={row.account_code} mono />
                    </td>
                    <td style={{ ...tdStyle, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <EditableCell field="account_name" value={row.account_name} />
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: row.debit > 0 ? 'var(--income)' : 'var(--text-hint)' }}>
                      {row.debit > 0 ? formatIDR(row.debit) : '—'}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: row.credit > 0 ? 'var(--expense)' : 'var(--text-hint)' }}>
                      {row.credit > 0 ? formatIDR(row.credit) : '—'}
                    </td>
                    <td style={tdStyle}>
                      <EditableCell field="reference" value={row.reference} />
                    </td>
                    {showSourceFile && (
                      <td style={{ ...tdStyle, fontSize: 11, color: 'var(--text-hint)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.sourceFile ?? '—'}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
            {!loading && (
              <tfoot>
                <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--page-bg)' }}>
                  <td colSpan={7} style={{ padding: '8px 12px', fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {t(`TOTAL BARU (${newRows.length} baris)`, `TOTAL NEW (${newRows.length} rows)`)}
                    {dupRows.length > 0 && (
                      <span style={{ fontWeight: 400, color: 'var(--text-hint)', marginLeft: 8 }}>
                        · {t(`${dupRows.length} duplikat dilewati`, `${dupRows.length} duplicate(s) skipped`)}
                      </span>
                    )}
                    {nearRows.length > 0 && (
                      <span style={{ fontWeight: 400, color: 'var(--pending)', marginLeft: 8 }}>
                        · {t(`${nearRows.length} kemungkinan duplikat dilewati`, `${nearRows.length} possible duplicate(s) skipped`)}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--income)' }}>
                    {formatIDR(totalDebit)}
                  </td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--expense)' }}>
                    {formatIDR(totalCredit)}
                  </td>
                  <td colSpan={showSourceFile ? 2 : 1} />
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>

      {/* Import error (e.g. backend rejected unbalanced entries) */}
      {importError && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 14px', background: 'var(--expense-bg)', border: '1px solid var(--expense)', borderRadius: 8 }}>
          <AlertTriangle size={13} color="var(--expense)" style={{ marginTop: 1, flexShrink: 0 }} />
          <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--expense)' }}>{importError}</p>
        </div>
      )}

      {/* Skip info */}
      {(dupRows.length > 0 || nearRows.length > 0 || warnRows.length > 0) && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 14px', background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
          <SkipForward size={13} color="var(--text-hint)" style={{ marginTop: 1, flexShrink: 0 }} />
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            {dupRows.length  > 0 && <><strong>{t(`${dupRows.length} baris duplikat`, `${dupRows.length} duplicate row(s)`)}</strong> {t('sudah ada di jurnal dan akan dilewati.', 'already exist in the journal and will be skipped.')} </>}
            {nearRows.length > 0 && <><strong>{t(`${nearRows.length} baris`, `${nearRows.length} row(s)`)}</strong> {t('memiliki tanggal, akun, dan jumlah yang sama — kemungkinan duplikat, akan dilewati.', 'have the same date, account, and amount — possible duplicates, will be skipped.')} </>}
            {warnRows.length > 0 && <><strong>{t(`${warnRows.length} baris dengan peringatan`, `${warnRows.length} row(s) with warnings`)}</strong> {t('tidak akan diimpor — perbaiki lalu upload ulang.', 'will not be imported — fix them and re-upload.')}</>}
          </p>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          type="button"
          onClick={onBack}
          style={{ padding: '8px 18px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
        >
          {t('← Kembali', '← Back')}
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <label
          title={t('Draf bisa diperiksa, diubah, atau dihapus sebelum diposting. Entri yang sudah diposting tidak bisa dihapus begitu saja.', 'Drafts can be reviewed, edited or deleted before posting. A posted entry cannot simply be deleted.')}
          style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}
        >
          <input type="checkbox" checked={asDraft} onChange={e => setAsDraft(e.target.checked)} />
          {t('Simpan sebagai draf (belum diposting)', 'Save as drafts (not posted yet)')}
        </label>
        <button
          type="button"
          onClick={doImport}
          disabled={importing || newRows.length === 0 || loading}
          style={{
            padding: '8px 22px', borderRadius: 8, border: 'none',
            background: newRows.length === 0 ? 'var(--border)' : 'var(--brand)',
            color:      newRows.length === 0 ? 'var(--text-hint)' : '#fff',
            fontSize: 13, fontWeight: 700,
            cursor: newRows.length === 0 ? 'not-allowed' : 'pointer',
            opacity: importing ? 0.7 : 1,
          }}
        >
          {importing ? t('Mengimpor…', 'Importing…') : t(`Import ${newRows.length} Baris Baru`, `Import ${newRows.length} New Row(s)`)}
        </button>
        </div>
      </div>
    </div>
  )
}

function SummaryCard({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div style={{ padding: '7px 12px', background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
      <p style={{ margin: 0, fontSize: 10, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</p>
      <p style={{ margin: '2px 0 0', fontSize: 14, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>{value}</p>
    </div>
  )
}

function StatChip({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--page-bg)', textAlign: 'center' }}>
      <p style={{ margin: 0, fontSize: 20, fontWeight: 700, color }}>{value}</p>
      <p style={{ margin: 0, fontSize: 11, color: 'var(--text-hint)' }}>{label}</p>
    </div>
  )
}

function Pill({ children, color, bg }: { children: React.ReactNode; color: string; bg: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, border: `1px solid ${color}`, background: bg, fontSize: 12, fontWeight: 600, color }}>
      {children}
    </span>
  )
}
