import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { salesDb, type SalesInvoiceDetail } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import type { Account } from '../../types/account.types'
import { dialogStyle, errorBox, ghostBtn, overlayStyle, primaryBtn, smallBtn, tdStyle, thStyle } from '../Inventory/styles'
import { PaymentModal } from './PaymentModal'
import { statusColors, statusLabel } from './statusLabels'

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(n)

export function InvoiceDetailModal({ invoiceId, accounts, onEdit, onClose, onChanged }: {
  invoiceId: string; accounts: Account[]; onEdit: (inv: SalesInvoiceDetail) => void; onClose: () => void; onChanged: () => void
}) {
  const { t } = useTranslation()
  const [inv, setInv] = useState<SalesInvoiceDetail | null>(null)
  const [paying, setPaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(() => salesDb.get(invoiceId).then(setInv), [invoiceId])
  useEffect(() => { load() }, [load])

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true); setError(null); setNotice(null)
    try {
      await action()
      if (done) setNotice(done)
      await load()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (!inv) return null
  const accountName = (id: string | null) => { const a = accounts.find(x => x.id === id); return a ? `${a.code} ${a.name}` : '' }
  const colors = statusColors[inv.displayStatus]
  const draft = inv.status === 'DRAFT'

  const handleIssue = () => {
    const hasItems = inv.lines.some(l => l.item_id)
    const msg = t(`Terbitkan faktur ini? Ledgr akan memberinya nomor dan memposting jurnalnya${hasItems ? ', juga mengurangi stok dan mencatat HPP' : ''}.`,
      `Issue this invoice? Ledgr will number it and post its journal${hasItems ? ', and also reduce stock and book cost of goods sold' : ''}.`)
    if (confirm(msg)) run(() => salesDb.issue(inv.id))
  }
  const handleCancelIssue = () => {
    if (confirm(t('Batalkan penerbitan? Jurnal faktur (dan mutasi stoknya) dihapus, faktur kembali menjadi draf dengan nomor yang sama.', 'Cancel the issue? The invoice journal (and its stock movements) are removed and the invoice goes back to a draft with the same number.'))) run(() => salesDb.cancelIssue(inv.id))
  }
  const handleDelete = async () => {
    if (!confirm(t('Hapus draf faktur ini?', 'Delete this draft invoice?'))) return
    setBusy(true); setError(null)
    try { await salesDb.remove(inv.id); onChanged(); onClose() } catch (err) { setError(err instanceof Error ? err.message : String(err)); setBusy(false) }
  }
  const handleCancelPayment = (id: string) => {
    if (confirm(t('Batalkan pembayaran ini? Jurnalnya dihapus dan faktur kembali berhutang.', 'Cancel this payment? Its journal is removed and the invoice becomes outstanding again.'))) run(() => salesDb.cancelPayment(id))
  }
  const handlePrint = () => run(async () => {
    const r = await salesDb.print(inv.id)
    if (r.ok && r.path) setNotice(t(`Tersimpan di ${r.path}`, `Saved to ${r.path}`))
  })

  return (
    <div style={overlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={t('Rincian Faktur', 'Invoice Details')} style={dialogStyle(780)}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
              {inv.number ?? t('Faktur (draf)', 'Invoice (draft)')}{' '}
              <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: colors.bg, color: colors.fg, verticalAlign: 'middle' }}>{statusLabel(inv.displayStatus, t)}</span>
              {inv.overdue && <span style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--expense-bg)', color: 'var(--expense)', verticalAlign: 'middle' }}>{t('Jatuh tempo', 'Overdue')}</span>}
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-hint)', marginTop: 4 }}>
              {inv.customer_name} · {formatDate(inv.date)} · {t('jatuh tempo', 'due')} {formatDate(inv.due_date)}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thStyle}>{t('Uraian', 'Description')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Jumlah', 'Qty')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Harga', 'Price')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map(l => (
              <tr key={l.id} style={{ borderBottom: '1px solid var(--border)' }}>
                <td style={tdStyle}>{l.description}{l.item_code && <span style={{ color: 'var(--text-hint)' }}> · {l.item_code}</span>}{!l.taxable && <span style={{ color: 'var(--text-hint)' }}> ({t('tanpa PPN', 'no VAT')})</span>}</td>
                <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtQty(l.quantity)}</td>
                <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(l.unit_price)}</td>
                <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(l.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={{ marginLeft: 'auto', minWidth: 280, fontSize: 13, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span>{formatIDR(inv.subtotal)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('PPN', 'VAT')} {Math.round(inv.tax_rate * 10000) / 100}%</span><span>{formatIDR(inv.tax_amount)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'var(--text-primary)', borderTop: '1px solid var(--border)', paddingTop: 4 }}><span>Total</span><span>{formatIDR(inv.total)}</span></div>
          {!draft && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('Sudah dibayar', 'Paid')}</span><span>{formatIDR(inv.settled)}</span></div>}
          {!draft && <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: inv.outstanding > 0 ? 'var(--expense)' : 'var(--income)' }}><span>{t('Sisa tagihan', 'Outstanding')}</span><span>{formatIDR(inv.outstanding)}</span></div>}
        </div>
        {inv.notes && <div style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}><strong>{t('Catatan', 'Notes')}:</strong> {inv.notes}</div>}

        {inv.payments.length > 0 && (
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>{t('Pembayaran', 'Payments')}</div>
            {inv.payments.map(p => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, padding: '6px 0', borderBottom: '1px solid var(--border)', color: 'var(--text-primary)' }}>
                <span style={{ width: 90 }}>{formatDate(p.date)}</span>
                <span style={{ flex: 1 }}>
                  {formatIDR(p.amount)} → {accountName(p.account_id)}
                  {p.deduction_amount > 0 && <span style={{ color: 'var(--text-hint)' }}> + {t('potongan', 'deduction')} {formatIDR(p.deduction_amount)} → {accountName(p.deduction_account_id)}</span>}
                  {p.reference && <span style={{ color: 'var(--text-hint)' }}> · {p.reference}</span>}
                </span>
                <button type="button" onClick={() => handleCancelPayment(p.id)} disabled={busy} style={smallBtn}>{t('Batalkan', 'Cancel')}</button>
              </div>
            ))}
          </div>
        )}

        {error && <div style={errorBox}>{error}</div>}
        {notice && <div style={{ fontSize: 12, color: 'var(--income)' }}>{notice}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          {draft ? (
            <>
              <button type="button" onClick={handleDelete} disabled={busy} style={{ ...ghostBtn, color: 'var(--expense)' }}>{t('Hapus', 'Delete')}</button>
              <button type="button" onClick={() => onEdit(inv)} disabled={busy} style={ghostBtn}>{t('Ubah', 'Edit')}</button>
              <button type="button" onClick={handleIssue} disabled={busy} style={primaryBtn}>{t('Terbitkan', 'Issue')}</button>
            </>
          ) : (
            <>
              <button type="button" onClick={handleCancelIssue} disabled={busy} style={ghostBtn}>{t('Batalkan Penerbitan', 'Cancel Issue')}</button>
              <button type="button" onClick={handlePrint} disabled={busy} style={ghostBtn}>{t('Cetak / PDF', 'Print / PDF')}</button>
              {inv.outstanding > 0.005 && <button type="button" onClick={() => setPaying(true)} disabled={busy} style={primaryBtn}>{t('Terima Pembayaran', 'Receive Payment')}</button>}
            </>
          )}
        </div>
      </div>
      {paying && <PaymentModal invoice={inv} accounts={accounts} onClose={() => setPaying(false)} onDone={() => { setPaying(false); load(); onChanged() }} />}
    </div>
  )
}
