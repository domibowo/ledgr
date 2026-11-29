import { useEffect, useMemo, useState } from 'react'
import { Wand2, X } from 'lucide-react'
import { subledgerDb, type OpenCredit, type OpenInvoice } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import type { ControlKind } from '../../types/party.types'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'

type Props = {
  kind: ControlKind
  /** The receipt / payment / credit being allocated. */
  credit: OpenCredit
  /** Open invoices of the same party (posted ones are selectable). */
  invoices: OpenInvoice[]
  onClose: () => void
  onDone: () => void
}

const cents = (n: number) => Math.round(n * 100)
const toNum = (s: string) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : 0)

export function AllocateDialog({ kind, credit, invoices, onClose, onDone }: Props) {
  const { t } = useTranslation()
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isAr = kind === 'AR'

  const sorted = useMemo(
    () => [...invoices].sort((a, b) => (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date) || a.date.localeCompare(b.date)),
    [invoices],
  )

  async function autoFill() {
    setError(null)
    try {
      const sug = await subledgerDb.suggest(credit.id)
      setAmounts(Object.fromEntries(sug.map(s => [s.originLineId, String(s.amount)])))
    } catch (err) {
      setError(ipcErrorMessage(err))
    }
  }
  // Start from the automatic split; the user adjusts it.
  useEffect(() => { autoFill() }, [credit.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = sorted.reduce((s, inv) => s + toNum(amounts[inv.id] ?? ''), 0)
  const leftover = credit.open - total
  const overInvoice = sorted.find(inv => cents(toNum(amounts[inv.id] ?? '')) > cents(inv.open))
  const negative = sorted.some(inv => toNum(amounts[inv.id] ?? '') < 0)
  const overCredit = cents(total) > cents(credit.open)
  const valid = cents(total) > 0 && !overInvoice && !overCredit && !negative

  async function save() {
    if (!valid) return
    setBusy(true); setError(null)
    try {
      const items = sorted
        .filter(inv => cents(toNum(amounts[inv.id] ?? '')) > 0)
        .map(inv => ({ originLineId: inv.id, settlingLineId: credit.id, amount: toNum(amounts[inv.id]) }))
      await subledgerDb.allocate(items)
      onDone()
    } catch (err) {
      setError(ipcErrorMessage(err))
      setBusy(false)
    }
  }

  const th: React.CSSProperties = { padding: '8px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)' }
  const td: React.CSSProperties = { padding: '8px 10px', fontSize: 13, borderTop: '1px solid var(--border)', verticalAlign: 'middle' }

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Alokasikan pembayaran', 'Allocate payment')}
        style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 720, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
              {isAr ? t('Alokasikan penerimaan ke tagihan', 'Allocate receipt to invoices') : t('Alokasikan pembayaran ke tagihan', 'Allocate payment to bills')}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {credit.entryNumber} · {formatDate(credit.date)}{credit.reference ? ` · ${credit.reference}` : ''} ·{' '}
              {t('sisa yang bisa dialokasikan', 'available to allocate')} <b>{formatIDR(credit.open)}</b>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        {sorted.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-hint)' }}>
            {t('Tidak ada tagihan terbuka yang sudah diposting untuk pihak ini.', 'This party has no open, posted invoices.')}
          </p>
        ) : (
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={th}>{t('Tagihan', 'Invoice')}</th>
                  <th style={th}>{t('Jatuh tempo', 'Due')}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{t('Sisa', 'Open')}</th>
                  <th style={{ ...th, textAlign: 'right', width: 170 }}>{t('Alokasi', 'Allocate')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map(inv => {
                  const v = amounts[inv.id] ?? ''
                  const bad = cents(toNum(v)) > cents(inv.open)
                  return (
                    <tr key={inv.id}>
                      <td style={td}>{inv.reference || inv.entryNumber}<div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>{inv.entryNumber} · {formatDate(inv.date)}</div></td>
                      <td style={{ ...td, whiteSpace: 'nowrap', color: inv.overdue ? 'var(--expense)' : 'var(--text-secondary)' }}>{inv.dueDate ? formatDate(inv.dueDate) : '—'}</td>
                      <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatIDR(inv.open)}</td>
                      <td style={{ ...td, textAlign: 'right' }}>
                        <input
                          type="number" min={0} step="0.01" value={v}
                          aria-label={`${t('Alokasi untuk', 'Allocation for')} ${inv.reference || inv.entryNumber}`}
                          onChange={e => setAmounts(prev => ({ ...prev, [inv.id]: e.target.value }))}
                          placeholder="0"
                          style={{ width: 130, padding: '6px 8px', textAlign: 'right', border: `1px solid ${bad ? 'var(--expense)' : 'var(--border)'}`, borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13, outline: 'none' }}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={autoFill}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
          >
            <Wand2 size={14} />
            {t('Otomatis (jatuh tempo terlama dulu)', 'Automatic (oldest due first)')}
          </button>
          <div style={{ fontSize: 12.5, display: 'flex', gap: 16 }}>
            <span>{t('Dialokasikan', 'Allocated')}: <b>{formatIDR(total)}</b></span>
            <span style={{ color: overCredit ? 'var(--expense)' : 'var(--text-secondary)' }}>
              {t('Sisa pembayaran', 'Left on payment')}: <b>{formatIDR(leftover)}</b>
            </span>
          </div>
        </div>

        {overCredit && <div role="alert" style={{ fontSize: 12.5, color: 'var(--expense)' }}>{t('Total alokasi melebihi sisa pembayaran.', 'The total exceeds what is left on the payment.')}</div>}
        {overInvoice && <div role="alert" style={{ fontSize: 12.5, color: 'var(--expense)' }}>{t(`Alokasi untuk ${overInvoice.reference || overInvoice.entryNumber} melebihi sisa tagihannya.`, `The allocation for ${overInvoice.reference || overInvoice.entryNumber} exceeds what is open on it.`)}</div>}
        {error && <div role="alert" style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            {t('Batal', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!valid || busy}
            style={{ padding: '8px 20px', border: 'none', borderRadius: 7, fontSize: 13, fontWeight: 600, background: valid && !busy ? 'var(--brand)' : 'var(--border)', color: valid && !busy ? '#fff' : 'var(--text-hint)', cursor: valid && !busy ? 'pointer' : 'not-allowed' }}
          >
            {busy ? t('Menyimpan…', 'Saving…') : t('Simpan Alokasi', 'Save Allocation')}
          </button>
        </div>
      </div>
    </div>
  )
}
