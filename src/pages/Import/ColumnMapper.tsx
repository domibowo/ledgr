import { useState } from 'react'
import { X, MousePointerClick, ArrowRight } from 'lucide-react'
import type { ImportMode, RawRow, MappedRow } from './index'
import type { FieldConfidence } from './heuristics'
import { mapRawRowsToMappedRows, toStr } from './mapRows'
import { useTranslation } from '../../lib/i18n'

// 'sourceFile' is an internal bookkeeping field set during batch assembly, not
// something a user maps to a spreadsheet column.
export type JournalField = Exclude<keyof MappedRow, 'sourceFile'>

type Props = {
  mode:               ImportMode
  headers:            string[]
  rawRows:            RawRow[]
  mapping:            Record<JournalField, string>
  confidence:         Record<JournalField, FieldConfidence>
  suggestedJumlahCol?: string
  onConfirm:          (rows: MappedRow[], mapping: Record<JournalField, string>, jumlahCol: string) => void
}

type FieldDef = { key: JournalField; id: string; en: string; required: boolean; hintId: string; hintEn: string }

const JOURNAL_FIELDS: FieldDef[] = [
  { key: 'date',         id: 'Tanggal',    en: 'Date',        required: true,  hintId: 'Tanggal transaksi (dd/mm/yyyy)', hintEn: 'Transaction date (dd/mm/yyyy)' },
  { key: 'entry_number', id: 'No. Jurnal', en: 'Entry No.',   required: false, hintId: 'Nomor atau kode jurnal',         hintEn: 'Journal entry number or code' },
  { key: 'description',  id: 'Keterangan', en: 'Description', required: true,  hintId: 'Narasi / deskripsi transaksi',   hintEn: 'Transaction narrative / description' },
  { key: 'party',        id: 'Pelanggan/Pemasok', en: 'Customer/Vendor', required: false, hintId: 'Nama pihak, untuk baris piutang/utang usaha', hintEn: 'Party name, for receivable/payable lines' },
  { key: 'account_code', id: 'Kode Akun',  en: 'Account Code',required: false, hintId: 'Kode perkiraan (mis. 1-1100)',   hintEn: 'Account code (e.g. 1-1100)' },
  { key: 'account_name', id: 'Nama Akun',  en: 'Account Name',required: true,  hintId: 'Nama akun / perkiraan',          hintEn: 'Account name' },
  { key: 'debit',        id: 'Debit',      en: 'Debit',       required: true,  hintId: 'Jumlah debit (angka)',           hintEn: 'Debit amount (number)' },
  { key: 'credit',       id: 'Kredit',     en: 'Credit',      required: true,  hintId: 'Jumlah kredit (angka)',          hintEn: 'Credit amount (number)' },
  { key: 'reference',    id: 'Referensi',  en: 'Reference',   required: false, hintId: 'No. faktur / bukti / referensi', hintEn: 'Invoice / receipt / reference no.' },
]

function sampleValues(header: string, rawRows: RawRow[]): string[] {
  return rawRows
    .slice(0, 3)
    .map(r => toStr(r[header] as string | number | null))
    .filter(v => v.length > 0)
}

export function ColumnMapper({ headers, rawRows, mapping: initialMapping, confidence, suggestedJumlahCol, onConfirm }: Props) {
  const { t } = useTranslation()
  const [mapping, setMapping]       = useState<Record<JournalField, string>>(initialMapping)
  const [jumlahCol, setJumlahCol]   = useState<string>(suggestedJumlahCol ?? '')
  const [selectedCol, setSelectedCol] = useState<string | null>(null)
  // Each error carries its translated display message plus the field key it
  // applies to, so the UI can highlight the right slot without doing
  // language-dependent substring matching on the (now-translated) message.
  const [errors, setErrors]         = useState<{ key: JournalField | '_jumlah'; message: string }[]>([])

  // Which field is each header currently mapped to? (includes virtual jumlah slot)
  const headerToField = Object.fromEntries(
    (Object.entries(mapping) as [JournalField, string][])
      .filter(([, h]) => h)
      .map(([f, h]) => [h, f])
  ) as Record<string, JournalField | '_jumlah'>
  if (jumlahCol) headerToField[jumlahCol] = '_jumlah'

  function assignField(fieldKey: JournalField | '_jumlah') {
    if (!selectedCol) return
    if (fieldKey === '_jumlah') {
      // Free this col from any regular mapping, then set as jumlah
      setMapping(prev => {
        const next = { ...prev }
        for (const k of Object.keys(next) as JournalField[]) {
          if (next[k] === selectedCol) next[k] = ''
        }
        return next
      })
      setJumlahCol(selectedCol)
    } else {
      setMapping(prev => {
        const next = { ...prev }
        for (const k of Object.keys(next) as JournalField[]) {
          if (next[k] === selectedCol) next[k] = ''
        }
        next[fieldKey] = selectedCol
        return next
      })
      // If the col was the jumlah col, clear it
      if (jumlahCol === selectedCol) setJumlahCol('')
    }
    setSelectedCol(null)
    setErrors([])
  }

  function unassignField(fieldKey: JournalField | '_jumlah', e: React.MouseEvent) {
    e.stopPropagation()
    if (fieldKey === '_jumlah') setJumlahCol('')
    else setMapping(prev => ({ ...prev, [fieldKey]: '' }))
    setErrors([])
  }

  function toggleCol(header: string) {
    setSelectedCol(prev => prev === header ? null : header)
  }

  // debit+credit are satisfied if either both are mapped, or a jumlah column is set
  const amountsSatisfied = (!!mapping.debit && !!mapping.credit) || !!jumlahCol

  function validate(): { key: JournalField | '_jumlah'; message: string }[] {
    const errs: { key: JournalField | '_jumlah'; message: string }[] = []
    for (const f of JOURNAL_FIELDS) {
      if (!f.required) continue
      if (f.key === 'debit' || f.key === 'credit') continue  // handled by amountsSatisfied
      if (!mapping[f.key]) errs.push({ key: f.key, message: t(`"${f.id}" wajib dipetakan`, `"${f.en}" must be mapped`) })
    }
    if (!amountsSatisfied) errs.push({ key: '_jumlah', message: t('"Debit & Kredit" atau "Jumlah (±)" wajib dipetakan', '"Debit & Credit" or "Amount (±)" must be mapped') })
    return errs
  }

  function confirm() {
    const errs = validate()
    if (errs.length > 0) { setErrors(errs); return }

    const rows = mapRawRowsToMappedRows(rawRows, mapping, jumlahCol)
    onConfirm(rows, mapping, jumlahCol)
  }

  const mappedCount   = JOURNAL_FIELDS.filter(f => mapping[f.key]).length + (jumlahCol ? 1 : 0)
  const totalSlots    = JOURNAL_FIELDS.length + 1  // +1 for jumlah
  const allRequiredOk = JOURNAL_FIELDS
    .filter(f => f.required && f.key !== 'debit' && f.key !== 'credit')
    .every(f => mapping[f.key]) && amountsSatisfied

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Progress bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1, height: 6, background: 'var(--border)', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${(mappedCount / totalSlots) * 100}%`, background: allRequiredOk ? 'var(--income)' : 'var(--brand)', borderRadius: 99, transition: 'width 0.2s' }} />
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600, whiteSpace: 'nowrap' }}>
          {t(`${mappedCount}/${totalSlots} kolom dipetakan`, `${mappedCount}/${totalSlots} columns mapped`)}
          {allRequiredOk && <span style={{ color: 'var(--income)', marginLeft: 6 }}>✓ {t('Wajib lengkap', 'Required fields complete')}</span>}
        </span>
      </div>

      {/* Instruction hint */}
      {selectedCol ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: 'var(--brand-light)', border: '1px solid var(--brand)', borderRadius: 8 }}>
          <MousePointerClick size={14} color="var(--brand)" />
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--brand)' }}>
            {t('Kolom', 'Column')} <strong>"{selectedCol}"</strong> {t('dipilih — klik field tujuan di kanan untuk memetakan', 'selected — click the target field on the right to map it')}
          </span>
          <button type="button" onClick={() => setSelectedCol(null)} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', display: 'flex', alignItems: 'center' }}>
            <X size={14} />
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
          <MousePointerClick size={14} color="var(--text-hint)" />
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {t('Klik kolom dari file di kiri, lalu klik field tujuan di kanan untuk memetakan.', 'Click a column from the file on the left, then click the target field on the right to map it.')}
          </span>
        </div>
      )}

      {/* Two-panel layout */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 12, alignItems: 'start' }}>

        {/* LEFT — source columns */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t(`Kolom dari File (${headers.length})`, `Columns from File (${headers.length})`)}
          </p>
          {headers.map(h => {
            const isSelected  = selectedCol === h
            const mappedField = headerToField[h]
            const fieldDef    = mappedField && mappedField !== '_jumlah' ? JOURNAL_FIELDS.find(f => f.key === mappedField) : null
            const isJumlah    = mappedField === '_jumlah'
            const samples     = sampleValues(h, rawRows)

            return (
              <button
                key={h}
                type="button"
                onClick={() => toggleCol(h)}
                style={{
                  textAlign: 'left',
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: `1.5px solid ${isSelected ? 'var(--brand)' : mappedField ? 'var(--income)' : 'var(--border)'}`,
                  background: isSelected ? 'var(--brand-light)' : mappedField ? 'var(--income-bg)' : 'var(--card-bg)',
                  cursor: 'pointer',
                  transition: 'all 0.12s',
                  opacity: (mappedField && !isSelected) ? 0.75 : 1,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: samples.length ? 4 : 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: isSelected ? 'var(--brand)' : mappedField ? 'var(--income)' : 'var(--text-primary)', flex: 1 }}>
                    {h}
                  </span>
                  {mappedField && (
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 6, background: 'var(--income)', color: '#fff' }}>
                      → {isJumlah ? t('Jumlah (±)', 'Amount (±)') : (fieldDef ? t(fieldDef.id, fieldDef.en) : mappedField)}
                    </span>
                  )}
                </div>
                {samples.length > 0 && (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {samples.map((s, i) => (
                      <span key={i} style={{ fontSize: 10, color: 'var(--text-hint)', background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 4, padding: '1px 5px', fontFamily: 'monospace', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            )
          })}
        </div>

        {/* Arrow */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: 28 }}>
          <ArrowRight size={18} color="var(--text-hint)" />
        </div>

        {/* RIGHT — target fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('Field Ledgr', 'Ledgr Fields')}
          </p>
          {JOURNAL_FIELDS.map(f => {
            const mapped  = mapping[f.key]
            const conf    = confidence[f.key]
            const isEmpty = !mapped
            const isError = errors.some(e => e.key === f.key)
            const canAssign = !!selectedCol

            // Debit/credit are "satisfied" if jumlah col is set
            const satisfiedByJumlah = (f.key === 'debit' || f.key === 'credit') && !!jumlahCol

            let borderColor = 'var(--border)'
            let bg          = 'var(--card-bg)'
            if (mapped || satisfiedByJumlah)      { borderColor = 'var(--income)'; bg = 'var(--income-bg)' }
            if (isError && !satisfiedByJumlah)    { borderColor = 'var(--expense)'; bg = 'var(--expense-bg)' }
            if (canAssign && !mapped && !satisfiedByJumlah) { borderColor = 'var(--brand)'; bg = 'var(--brand-light)' }

            return (
              <div
                key={f.key}
                onClick={() => canAssign && !satisfiedByJumlah && assignField(f.key)}
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: `1.5px solid ${borderColor}`,
                  background: bg,
                  cursor: (canAssign && !satisfiedByJumlah) ? 'pointer' : 'default',
                  transition: 'all 0.12s',
                  minHeight: 52,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  opacity: satisfiedByJumlah && !mapped ? 0.65 : 1,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', flex: 1 }}>
                    {t(f.id, f.en)}
                    {f.required && !satisfiedByJumlah && <span style={{ color: 'var(--expense)', marginLeft: 2 }}>*</span>}
                  </span>
                  {/* Confidence badge only when unmapped */}
                  {isEmpty && !satisfiedByJumlah && conf !== 'none' && (
                    <span style={{
                      fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 6,
                      color: conf === 'auto' ? 'var(--income)' : 'var(--pending)',
                      background: conf === 'auto' ? 'var(--income-bg)' : 'var(--pending-bg)',
                    }}>
                      {conf === 'auto' ? t('Auto', 'Auto') : t('Parsial', 'Partial')}
                    </span>
                  )}
                </div>

                {satisfiedByJumlah && !mapped ? (
                  <span style={{ fontSize: 11, color: 'var(--income)', fontStyle: 'italic' }}>
                    {t('Dihitung dari kolom Jumlah (±)', 'Calculated from the Amount (±) column')}
                  </span>
                ) : mapped ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--income)', fontFamily: 'monospace' }}>
                      {mapped}
                    </span>
                    <button
                      type="button"
                      onClick={e => unassignField(f.key, e)}
                      title={t('Hapus pemetaan', 'Remove mapping')}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 2, borderRadius: 4 }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <span style={{ fontSize: 11, color: canAssign ? 'var(--brand)' : 'var(--text-hint)', fontStyle: canAssign ? 'normal' : 'italic' }}>
                    {canAssign ? t(`Klik untuk petakan "${selectedCol}"`, `Click to map "${selectedCol}"`) : t(f.hintId, f.hintEn)}
                  </span>
                )}
              </div>
            )
          })}

          {/* Jumlah (±) virtual slot — alternative to separate debit/credit columns */}
          {(() => {
            const jumlahLabel = t('Jumlah (±)', 'Amount (±)')
            const canAssign  = !!selectedCol
            const isError    = errors.some(e => e.key === '_jumlah')
            const hasDirect  = !!mapping.debit && !!mapping.credit
            let borderColor  = 'var(--border)'
            let bg           = 'var(--card-bg)'
            if (jumlahCol)               { borderColor = 'var(--income)'; bg = 'var(--income-bg)' }
            if (isError)                 { borderColor = 'var(--expense)'; bg = 'var(--expense-bg)' }
            if (canAssign && !jumlahCol && !hasDirect) { borderColor = 'var(--brand)'; bg = 'var(--brand-light)' }
            return (
              <div
                onClick={() => canAssign && !hasDirect && assignField('_jumlah')}
                style={{
                  padding: '8px 12px', borderRadius: 8,
                  border: `1.5px dashed ${borderColor}`,
                  background: bg,
                  cursor: (canAssign && !hasDirect) ? 'pointer' : 'default',
                  transition: 'all 0.12s',
                  minHeight: 52, display: 'flex', flexDirection: 'column', gap: 4,
                  opacity: hasDirect ? 0.45 : 1,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', flex: 1 }}>
                    {jumlahLabel}
                    {!hasDirect && <span style={{ color: 'var(--expense)', marginLeft: 2 }}>*</span>}
                  </span>
                  {suggestedJumlahCol && !jumlahCol && (
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 6, color: 'var(--pending)', background: 'var(--pending-bg)' }}>
                      {t('Saran', 'Suggested')}
                    </span>
                  )}
                </div>
                {jumlahCol ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--income)', fontFamily: 'monospace' }}>{jumlahCol}</span>
                    <button
                      type="button"
                      onClick={e => unassignField('_jumlah', e)}
                      title={t('Hapus pemetaan', 'Remove mapping')}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 2, borderRadius: 4 }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : hasDirect ? (
                  <span style={{ fontSize: 11, color: 'var(--text-hint)', fontStyle: 'italic' }}>
                    {t('Tidak diperlukan (Debit & Kredit sudah dipetakan)', 'Not needed (Debit & Credit already mapped)')}
                  </span>
                ) : (
                  <span style={{ fontSize: 11, color: canAssign ? 'var(--brand)' : 'var(--text-hint)', fontStyle: canAssign ? 'normal' : 'italic' }}>
                    {canAssign ? t(`Klik untuk petakan "${selectedCol}"`, `Click to map "${selectedCol}"`) : t('Kolom jumlah bertanda ±  (positif=debit, negatif=kredit) — alternatif kolom Debit/Kredit terpisah', 'A signed amount column ± (positive=debit, negative=credit) — an alternative to separate Debit/Credit columns')}
                  </span>
                )}
              </div>
            )
          })()}
        </div>
      </div>

      {/* Live mapped preview */}
      {mappedCount > 0 && (
        <div>
          <p style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('Preview hasil pemetaan (3 baris)', 'Mapping result preview (3 rows)')}
          </p>
          <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid var(--border)' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 11, width: '100%' }}>
              <thead>
                <tr style={{ background: 'var(--page-bg)' }}>
                  {JOURNAL_FIELDS.filter(f => mapping[f.key]).map(f => (
                    <th key={f.key} style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 700, color: 'var(--text-hint)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }}>
                      {t(f.id, f.en)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rawRows.slice(0, 3).map((row, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                    {JOURNAL_FIELDS.filter(f => mapping[f.key]).map(f => (
                      <td key={f.key} style={{ padding: '5px 10px', color: 'var(--text-secondary)', whiteSpace: 'nowrap', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {toStr(row[mapping[f.key]] as string | number | null) || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {errors.length > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--expense-bg)', border: '1px solid var(--expense)', borderRadius: 8 }}>
          {errors.map((e, i) => (
            <p key={i} style={{ margin: 0, fontSize: 12, color: 'var(--expense)', fontWeight: 600 }}>{e.message}</p>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={confirm}
          style={{
            padding: '8px 22px', borderRadius: 8, border: 'none',
            background: allRequiredOk ? 'var(--brand)' : 'var(--border)',
            color: allRequiredOk ? '#fff' : 'var(--text-hint)',
            fontSize: 13, fontWeight: 700,
            cursor: allRequiredOk ? 'pointer' : 'not-allowed',
          }}
        >
          {t('Lanjut ke Preview →', 'Continue to Preview →')}
        </button>
      </div>
    </div>
  )
}
