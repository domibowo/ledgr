import { useState } from 'react'
import { AlertTriangle, FileText, Info } from 'lucide-react'
import type { Company } from '../../types/company.types'
import type { JournalEntry } from '../../types/transaction.types'
import type { DocumentKind, DocumentReadResult, DocumentWarning } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import {
  buildPrefill, counterpartyFor, detectDirection,
  type Direction, type JournalPrefill, type ReviewValues,
} from './documentDraft'

type ReadDoc = Extract<DocumentReadResult, { ok: true }>

type Props = {
  doc: ReadDoc
  company: Company | null
  entries: JournalEntry[]
  onCancel: () => void
  onContinue: (prefill: JournalPrefill) => void
}

const KIND_LABEL: Record<DocumentKind, { id: string; en: string }> = {
  faktur_pajak: { id: 'Faktur Pajak', en: 'Tax Invoice (Faktur Pajak)' },
  invoice: { id: 'Invoice / Tagihan', en: 'Invoice' },
  receipt: { id: 'Struk / Nota', en: 'Receipt' },
  unknown: { id: 'Jenis dokumen tidak dikenali', en: 'Unrecognised document type' },
}

const WARNING_TEXT: Record<DocumentWarning, { id: string; en: string }> = {
  date_not_found: { id: 'Tanggal tidak ditemukan — isi manual.', en: 'Date not found — please enter it manually.' },
  total_not_found: { id: 'Total tidak ditemukan — isi manual.', en: 'Total not found — please enter it manually.' },
  total_computed: {
    id: 'Total tidak tertulis di dokumen; dihitung dari subtotal + PPN.',
    en: 'No total printed on the document; it was calculated as subtotal + VAT.',
  },
  amounts_mismatch: {
    id: 'Subtotal + PPN tidak sama dengan Total (mungkin ada diskon, ongkos kirim, atau pembulatan). Periksa kembali.',
    en: 'Subtotal + VAT does not equal Total (a discount, shipping, or rounding may be involved). Please double-check.',
  },
}

const amountStr = (n: number | null) => (n === null ? '' : String(n))
const num = (s: string) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : 0)

export function DocumentReview({ doc, company, entries, onCancel, onContinue }: Props) {
  const { t } = useTranslation()
  const { parsed } = doc

  // Remembered separately so the hint can say whether the side was detected or guessed.
  const [detected] = useState<Direction | null>(() => detectDirection(parsed, company))
  const [values, setValues] = useState<ReviewValues>(() => {
    const direction = detected ?? 'purchase'
    return {
      date: parsed.date ?? '',
      number: parsed.number ?? '',
      counterparty: counterpartyFor(parsed, direction),
      direction,
      subtotal: amountStr(parsed.subtotal),
      ppn: amountStr(parsed.ppn),
      total: amountStr(parsed.total),
    }
  })
  const [showText, setShowText] = useState(false)

  const set = (patch: Partial<ReviewValues>) => setValues(v => ({ ...v, ...patch }))
  const setDirection = (direction: Direction) =>
    set({ direction, counterparty: counterpartyFor(parsed, direction) })

  const total = num(values.total)
  const mismatch =
    values.subtotal.trim() !== '' && total > 0 && Math.abs(num(values.subtotal) + num(values.ppn) - total) > 1
  const duplicate = values.number.trim()
    ? entries.find(e => e.reference && e.reference.trim() === values.number.trim())
    : undefined
  const canContinue = values.date !== '' && total > 0

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
    color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box',
  }
  const labelStyle: React.CSSProperties = {
    fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block',
  }
  const noteStyle = (color: string, bg: string): React.CSSProperties => ({
    display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 14px', borderRadius: 8,
    fontSize: 12.5, color, background: bg, border: `1px solid ${color}`,
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
          {t('Hasil Pembacaan Dokumen', 'Document Reading Result')}
        </h2>
        <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <FileText size={14} />
          {doc.fileName} · {t(KIND_LABEL[parsed.kind].id, KIND_LABEL[parsed.kind].en)} · {doc.pageCount} {t('halaman', 'page(s)')}
        </p>
      </div>

      <div style={noteStyle('var(--brand)', 'var(--brand-light)')}>
        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          {t(
            'Dibaca langsung di komputer ini — dokumen tidak diunggah ke mana pun. Hasil bacaan bisa keliru, jadi periksa dan koreksi sebelum lanjut.',
            'Read directly on this computer — the document is not uploaded anywhere. Reading can be wrong, so please check and correct the values before continuing.',
          )}
        </span>
      </div>

      {parsed.warnings.map(w => (
        <div key={w} style={noteStyle('var(--pending)', 'var(--pending-bg)')}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t(WARNING_TEXT[w].id, WARNING_TEXT[w].en)}</span>
        </div>
      ))}
      {mismatch && !parsed.warnings.includes('amounts_mismatch') && (
        <div style={noteStyle('var(--pending)', 'var(--pending-bg)')}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t(WARNING_TEXT.amounts_mismatch.id, WARNING_TEXT.amounts_mismatch.en)}</span>
        </div>
      )}
      {duplicate && (
        <div style={noteStyle('var(--expense)', 'var(--expense-bg)')}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            {t(
              `Sudah ada jurnal dengan referensi yang sama (${duplicate.entry_number}). Pastikan dokumen ini belum dicatat.`,
              `A journal entry with the same reference already exists (${duplicate.entry_number}). Make sure this document has not been recorded yet.`,
            )}
          </span>
        </div>
      )}

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <label style={labelStyle}>{t('Jenis transaksi', 'Transaction type')}</label>
          <div style={{ display: 'inline-flex', gap: 4, background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
            {([['purchase', 'Pembelian', 'Purchase'], ['sale', 'Penjualan', 'Sale']] as [Direction, string, string][]).map(([dir, id, en]) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirection(dir)}
                style={{
                  padding: '6px 18px', borderRadius: 6, border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  background: values.direction === dir ? 'var(--brand)' : 'transparent',
                  color: values.direction === dir ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {t(id, en)}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: detected ? 'var(--text-hint)' : 'var(--pending)', marginTop: 6 }}>
            {detected
              ? t('Terdeteksi otomatis dari data perusahaan aktif.', 'Detected automatically from the active company details.')
              : t(
                  'Tidak bisa dipastikan dari dokumen — pilih sesuai posisi perusahaan Anda (membeli atau menjual).',
                  'Could not be determined from the document — choose according to whether your company is buying or selling.',
                )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 16 }}>
          <div>
            <label style={labelStyle}>{t('Tanggal *', 'Date *')}</label>
            <input type="date" value={values.date} onChange={e => set({ date: e.target.value })} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('No. Dokumen', 'Document No.')}</label>
            <input type="text" value={values.number} onChange={e => set({ number: e.target.value })} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>
              {values.direction === 'purchase' ? t('Pemasok / Penjual', 'Supplier / Seller') : t('Pelanggan / Pembeli', 'Customer / Buyer')}
            </label>
            <input type="text" value={values.counterparty} onChange={e => set({ counterparty: e.target.value })} style={inputStyle} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, alignItems: 'end' }}>
          {([
            ['subtotal', 'Subtotal / DPP', 'Subtotal / tax base'],
            ['ppn', 'PPN', 'VAT (PPN)'],
            ['total', 'Total *', 'Total *'],
          ] as [keyof ReviewValues, string, string][]).map(([key, id, en]) => (
            <div key={key}>
              <label style={labelStyle}>{t(id, en)}</label>
              <input
                type="number"
                value={values[key]}
                onChange={e => set({ [key]: e.target.value } as Partial<ReviewValues>)}
                style={{ ...inputStyle, textAlign: 'right' }}
              />
              <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 4, textAlign: 'right' }}>
                {values[key] !== '' ? formatIDR(num(values[key])) : '—'}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10 }}>
        <button
          type="button"
          onClick={() => setShowText(s => !s)}
          style={{ width: '100%', textAlign: 'left', padding: '12px 20px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}
        >
          {showText ? '▾' : '▸'} {t('Teks yang terbaca dari dokumen', 'Text read from the document')}
        </button>
        {showText && (
          <pre style={{ margin: 0, padding: '0 20px 16px', fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', maxHeight: 280, overflow: 'auto' }}>
            {doc.lines.join('\n')}
          </pre>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button
          type="button"
          onClick={onCancel}
          style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
        >
          {t('Batal', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={!canContinue}
          onClick={() => onContinue(buildPrefill(values, { token: doc.token, fileName: doc.fileName }, t))}
          style={{
            padding: '8px 20px', border: 'none', borderRadius: 7, fontSize: 13, fontWeight: 600,
            background: canContinue ? 'var(--brand)' : 'var(--border)',
            color: canContinue ? '#fff' : 'var(--text-hint)',
            cursor: canContinue ? 'pointer' : 'not-allowed',
          }}
        >
          {t('Lanjut ke Jurnal', 'Continue to Journal')}
        </button>
      </div>
    </div>
  )
}
