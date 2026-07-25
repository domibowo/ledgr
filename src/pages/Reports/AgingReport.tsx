import { ReportShell } from './ReportShell'
import { MOCK_AGING } from './data/mockReportData'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import { reportDb } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null }

const COLUMNS = [
  { key: 'current',  id: 'Belum Jatuh Tempo', en: 'Not Yet Due', color: 'var(--income)' },
  { key: 'd1_30',    id: '1–30 Hari',          en: '1–30 Days', color: 'var(--pending)' },
  { key: 'd31_60',   id: '31–60 Hari',         en: '31–60 Days', color: 'var(--pending)' },
  { key: 'd61_90',   id: '61–90 Hari',         en: '61–90 Days', color: 'var(--expense)' },
  { key: 'd90plus',  id: '> 90 Hari',          en: '> 90 Days', color: 'var(--expense)' },
] as const

function ageBadge(days: number, t: (id: string, en: string) => string) {
  if (days === 0) return { label: t('Belum jatuh tempo', 'Not yet due'), color: 'var(--income)', bg: 'var(--income-bg)' }
  if (days <= 30)  return { label: t(`${days} hari`, `${days} days`),     color: 'var(--pending)', bg: 'var(--pending-bg)' }
  if (days <= 60)  return { label: t(`${days} hari`, `${days} days`),     color: 'var(--pending)', bg: 'var(--pending-bg)' }
  if (days <= 90)  return { label: t(`${days} hari`, `${days} days`),     color: 'var(--expense)', bg: 'var(--expense-bg)' }
  return               { label: t(`${days} hari`, `${days} days`),        color: 'var(--expense)', bg: 'var(--expense-bg)' }
}

export function AgingReport({ period, month, year, companyId }: Props) {
  const { t } = useTranslation()
  const d = MOCK_AGING

  const thStyle: React.CSSProperties = {
    padding: '10px 12px',
    textAlign: 'right',
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--text-hint)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    background: 'var(--page-bg)',
    borderBottom: '1px solid var(--border)',
    whiteSpace: 'nowrap',
  }

  const tdStyle: React.CSSProperties = {
    padding: '10px 12px',
    fontSize: 13,
    verticalAlign: 'middle',
    borderBottom: '1px solid var(--border)',
  }

  return (
    <ReportShell
      title={t('Aging Piutang Usaha', 'Accounts Receivable Aging')}
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'AGING', period, month, year) : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'var(--pending-bg)', borderBottom: '1px solid var(--border)', fontSize: 11.5, color: 'var(--pending)', fontWeight: 600 }}>
        {t('Data contoh — modul invoice/piutang per pelanggan belum tersedia.', 'Sample data — the per-customer invoice/receivables module is not yet available.')}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...thStyle, textAlign: 'left' }}>{t('Pelanggan', 'Customer')}</th>
              <th style={{ ...thStyle, textAlign: 'left' }}>{t('No. Invoice', 'Invoice No.')}</th>
              <th style={{ ...thStyle, textAlign: 'left' }}>{t('Tgl Jatuh Tempo', 'Due Date')}</th>
              <th style={{ ...thStyle }}>{t('Keterlambatan', 'Overdue')}</th>
              <th style={{ ...thStyle }}>{t('Total Tagihan', 'Total Amount')}</th>
              {COLUMNS.map(c => (
                <th key={c.key} style={{ ...thStyle, color: c.color }}>{t(c.id, c.en)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.receivables.map((row, i) => {
              const badge = ageBadge(row.daysOverdue, t)
              return (
                <tr
                  key={i}
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--page-bg)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--text-primary)' }}>{row.customer}</td>
                  <td style={{ ...tdStyle, fontFamily: 'monospace', fontSize: 12, color: 'var(--brand)' }}>{row.invoice}</td>
                  <td style={{ ...tdStyle, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{formatDate(row.due)}</td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>
                    <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 700, color: badge.color, background: badge.bg }}>
                      {badge.label}
                    </span>
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                    {formatIDR(row.amount)}
                  </td>
                  {COLUMNS.map(c => (
                    <td key={c.key} style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: row[c.key] > 0 ? c.color : 'var(--text-hint)' }}>
                      {row[c.key] > 0 ? formatIDR(row[c.key]) : '—'}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--page-bg)' }}>
              <td colSpan={4} style={{ padding: '10px 12px', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{t('TOTAL', 'TOTAL')}</td>
              <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--brand)' }}>
                {formatIDR(d.grandTotal)}
              </td>
              {([d.totalCurrent, d.totalD1_30, d.totalD31_60, d.totalD61_90, d.totalD90Plus] as number[]).map((total, i) => (
                <td key={i} style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: total > 0 ? COLUMNS[i].color : 'var(--text-hint)' }}>
                  {total > 0 ? formatIDR(total) : '—'}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </ReportShell>
  )
}
