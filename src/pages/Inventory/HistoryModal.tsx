import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { inventoryDb, type InventoryItem, type InventoryKind, type InventoryMovement } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import { dialogStyle, errorBox, overlayStyle, smallBtn, tdStyle, thStyle } from './styles'

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(n)

export function HistoryModal({ item, onClose, onChanged }: { item: InventoryItem; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<InventoryMovement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const kindLabel = (k: InventoryKind) => ({
    IN: t('Masuk', 'In'), OUT: t('Keluar', 'Out'), ADJUST_IN: t('Penyesuaian +', 'Adjustment +'), ADJUST_OUT: t('Penyesuaian −', 'Adjustment −'),
  })[k]

  function load() {
    setLoading(true)
    inventoryDb.history(item.id).then(r => { setRows(r); setLoading(false) }).catch(e => { setError(e instanceof Error ? e.message : String(e)); setLoading(false) })
  }
  useEffect(load, [item.id])

  async function handleCancel(m: InventoryMovement) {
    if (!confirm(t(`Batalkan mutasi ${kindLabel(m.kind)} ${fmtQty(m.quantity)} ${item.unit} tanggal ${formatDate(m.date)}? Jurnalnya ikut dihapus.`, `Cancel the ${kindLabel(m.kind)} movement of ${fmtQty(m.quantity)} ${item.unit} on ${formatDate(m.date)}? Its journal is deleted too.`))) return
    setBusy(true); setError(null)
    try {
      await inventoryDb.cancelLast(m.id)
      load(); onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={overlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={`${t('Riwayat', 'History')} — ${item.name}`} style={dialogStyle(820)}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Riwayat', 'History')} — {item.code} · {item.name}</h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>
        {error && <div style={errorBox}>{error}</div>}
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle}>{t('Tanggal', 'Date')}</th>
                <th style={thStyle}>{t('Jenis', 'Type')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Jumlah', 'Qty')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Biaya/satuan', 'Unit cost')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Total', 'Total')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Stok', 'Stock')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Nilai', 'Value')}</th>
                <th style={thStyle}>{t('Jurnal', 'Journal')}</th>
                <th style={thStyle} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 30 }}>{t('Memuat…', 'Loading…')}</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 30 }}>{t('Belum ada mutasi.', 'No movements yet.')}</td></tr>
              ) : rows.map(m => (
                <tr key={m.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={tdStyle}>{formatDate(m.date)}</td>
                  <td style={tdStyle}>{kindLabel(m.kind)}{m.reference ? <div style={{ fontSize: 11, color: 'var(--text-hint)' }}>{m.reference}</div> : null}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtQty(m.quantity)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(m.unit_cost)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(m.total_cost)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600 }}>{fmtQty(m.qty_after)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(m.value_after)}</td>
                  <td style={{ ...tdStyle, fontSize: 11, color: 'var(--text-hint)' }}>{m.entry_number}</td>
                  <td style={tdStyle}>{m.isLatest && <button type="button" onClick={() => handleCancel(m)} disabled={busy} style={smallBtn}>{t('Batalkan', 'Cancel')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-hint)' }}>{t('Hanya mutasi terakhir yang bisa dibatalkan, supaya biaya yang sudah dijurnalkan tidak berubah.', 'Only the latest movement can be cancelled, so costs already journalled never change.')}</div>
      </div>
    </div>
  )
}
