import { Link } from 'react-router-dom'
import { formatIDR } from '../../../utils/currency'
import { formatDate } from '../../../utils/date'
import { useTranslation } from '../../../lib/i18n'
import type { DashboardRecentEntry } from '../../../lib/db'

function StatusBadge({ isPosted }: { isPosted: number }) {
  const { t } = useTranslation()
  return (
    <span style={{
      padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700,
      background: isPosted ? 'var(--income-bg)' : 'var(--border)',
      color: isPosted ? 'var(--income)' : 'var(--text-secondary)',
    }}>
      {isPosted ? t('Diposting', 'Posted') : t('Draft', 'Draft')}
    </span>
  )
}

export function RecentTransactions({ entries }: { entries: DashboardRecentEntry[] }) {
  const { t } = useTranslation()
  const headers: [string, string][] = [
    ['Tanggal', 'Date'], ['Keterangan', 'Description'], ['Status', 'Status'], ['Jumlah', 'Amount'],
  ]
  return (
    <div style={{
      background: 'var(--card-bg)', border: '1px solid var(--border)',
      borderRadius: 12, padding: '20px 24px',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Transaksi Terbaru', 'Recent Transactions')}</h2>
        <Link to="/journal" style={{ fontSize: 13, color: 'var(--brand-mid)', textDecoration: 'none', fontWeight: 500 }}>
          {t('Lihat semua', 'View all')} →
        </Link>
      </div>

      {entries.length === 0 ? (
        <div style={{ padding: '24px 0', textAlign: 'center', fontSize: 13, color: 'var(--text-hint)' }}>
          {t('Belum ada transaksi tercatat.', 'No transactions recorded yet.')}
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              {headers.map(([id, en]) => (
                <th key={id} style={{
                  textAlign: id === 'Jumlah' ? 'right' : 'left',
                  padding: '0 0 10px 0', fontWeight: 600,
                  color: 'var(--text-hint)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.5px',
                  borderBottom: '1px solid var(--border)',
                }}>{t(id, en)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((tx, i) => (
              <tr key={tx.id} style={{ borderBottom: i < entries.length - 1 ? '1px solid var(--border)' : 'none' }}>
                <td style={{ padding: '11px 0', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  {formatDate(tx.date)}
                </td>
                <td style={{ padding: '11px 8px', color: 'var(--text-primary)', fontWeight: 500 }}>
                  {tx.description}
                </td>
                <td style={{ padding: '11px 8px' }}>
                  <StatusBadge isPosted={tx.is_posted} />
                </td>
                <td style={{ padding: '11px 0', textAlign: 'right', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {formatIDR(tx.amount ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
