import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { inventoryDb, type InventoryReport } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { localToday } from '../../utils/date'
import { inputStyle, tdStyle, thStyle } from './styles'

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(n)

export function StockReport({ companyId, refreshKey }: { companyId: string; refreshKey: number }) {
  const { t } = useTranslation()
  const [asOf, setAsOf] = useState(localToday())
  const [report, setReport] = useState<InventoryReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return
    setError(null)
    inventoryDb.report(companyId, asOf).then(setReport).catch(e => setError(e instanceof Error ? e.message : String(e)))
  }, [companyId, asOf, refreshKey])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Posisi per tanggal', 'As of')}</label>
        <input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} style={{ ...inputStyle, width: 170 }} />
      </div>
      {error && <div style={{ color: 'var(--expense)', fontSize: 12 }}>{error}</div>}

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thStyle}>{t('Kode', 'Code')}</th>
              <th style={thStyle}>{t('Nama Barang', 'Item')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Stok', 'Stock')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Biaya Rata-rata', 'Average Cost')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Nilai', 'Value')}</th>
            </tr>
          </thead>
          <tbody>
            {!report || report.rows.length === 0 ? (
              <tr><td colSpan={5} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 30 }}>{t('Belum ada barang.', 'No items yet.')}</td></tr>
            ) : (
              <>
                {report.rows.map(r => (
                  <tr key={r.item_id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={tdStyle}>{r.code}</td>
                    <td style={{ ...tdStyle, fontWeight: 600 }}>{r.name}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtQty(r.quantity)} {r.unit}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(r.avgCost)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600 }}>{formatIDR(r.value)}</td>
                  </tr>
                ))}
                <tr style={{ background: 'var(--page-bg)' }}>
                  <td style={{ ...tdStyle, fontWeight: 700 }} colSpan={4}>{t('Total nilai persediaan', 'Total inventory value')}</td>
                  <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700 }}>{formatIDR(report.totalValue)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      {report && report.accounts.length > 0 && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Cocokkan dengan Buku Besar', 'Reconcile with the Ledger')}</div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle}>{t('Akun Persediaan', 'Inventory Account')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Nilai Barang', 'Items Value')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Saldo Buku Besar', 'Ledger Balance')}</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Selisih', 'Difference')}</th>
              </tr>
            </thead>
            <tbody>
              {report.accounts.map(a => (
                <tr key={a.account_id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={tdStyle}>{a.code} — {a.name}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(a.itemsValue)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(a.ledgerBalance)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: a.difference === 0 ? 'var(--income)' : 'var(--pending)' }}>{formatIDR(a.difference)}</td>
                </tr>
              ))}
              <tr style={{ background: 'var(--page-bg)' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>{t('Total', 'Total')}</td>
                <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700 }}>{formatIDR(report.totalValue)}</td>
                <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700 }}>{formatIDR(report.ledgerTotal)}</td>
                <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: report.difference === 0 ? 'var(--income)' : 'var(--pending)' }}>{formatIDR(report.difference)}</td>
              </tr>
            </tbody>
          </table>
          {report.difference !== 0 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 14px', fontSize: 12, color: 'var(--pending)' }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{t('Saldo di Buku Besar tidak sama dengan nilai barang. Penyebab yang biasa: ada jurnal manual (termasuk draf) di akun persediaan itu, atau saldo awal yang belum dicatat sebagai mutasi barang masuk.', 'The ledger balance differs from the value of the items. The usual cause: a manual journal (drafts included) on that inventory account, or an opening balance not yet entered as a stock-in movement.')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
