import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ReportShell } from './ReportShell'
import { MOCK_AGING } from './data/mockReportData'
import { formatIDR } from '../../utils/currency'
import { formatDate, lastDayOfMonth } from '../../utils/date'
import { reportDb, subledgerDb, type AgingBucket, type AgingResult } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { isElectron } from '../../lib/useDb'
import type { ControlKind } from '../../types/party.types'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null; kind: ControlKind }

const COLUMNS: { key: AgingBucket; id: string; en: string; color: string }[] = [
  { key: 'current', id: 'Belum Jatuh Tempo', en: 'Not Yet Due', color: 'var(--income)' },
  { key: 'd1_30',   id: '1–30 Hari',         en: '1–30 Days',   color: 'var(--pending)' },
  { key: 'd31_60',  id: '31–60 Hari',        en: '31–60 Days',  color: 'var(--pending)' },
  { key: 'd61_90',  id: '61–90 Hari',        en: '61–90 Days',  color: 'var(--expense)' },
  { key: 'd90plus', id: '> 90 Hari',         en: '> 90 Days',   color: 'var(--expense)' },
]

function ageBadge(days: number, t: (id: string, en: string) => string) {
  if (days <= 0) return { label: t('Belum jatuh tempo', 'Not yet due'), color: 'var(--income)', bg: 'var(--income-bg)' }
  const label = t(`${days} hari`, `${days} days`)
  if (days <= 60) return { label, color: 'var(--pending)', bg: 'var(--pending-bg)' }
  return { label, color: 'var(--expense)', bg: 'var(--expense-bg)' }
}

// Shown only outside the desktop app, where there is no database to read.
const MOCK_AS_RESULT: AgingResult = (() => {
  const d = MOCK_AGING
  const rows = d.receivables.map((r, i) => ({
    kind: 'invoice' as const, lineId: String(i), partyId: null, party: r.customer, entryNumber: r.invoice,
    reference: r.invoice, date: r.date, dueDate: r.due, daysPastDue: r.daysOverdue, amount: r.amount, open: r.amount,
    buckets: { current: r.current, d1_30: r.d1_30, d31_60: r.d31_60, d61_90: r.d61_90, d90plus: r.d90plus }, unapplied: 0,
  }))
  return {
    kind: 'AR', asOf: '', rows, ledgerBalance: d.grandTotal, difference: 0, controlAccounts: 1,
    totals: { current: d.totalCurrent, d1_30: d.totalD1_30, d31_60: d.totalD31_60, d61_90: d.totalD61_90, d90plus: d.totalD90Plus, unapplied: 0, total: d.grandTotal },
  }
})()

export function AgingReport({ period, month, year, companyId, kind }: Props) {
  const { t } = useTranslation()
  const live = isElectron && !!companyId
  const [data, setData] = useState<AgingResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isAr = kind === 'AR'
  const asOf = lastDayOfMonth(month, year)

  useEffect(() => {
    if (!live || !companyId) return
    let stale = false
    setData(null); setError(null)
    subledgerDb.aging(companyId, kind, asOf)
      .then(d => { if (!stale) setData(d) })
      .catch(err => { if (!stale) setError(ipcErrorMessage(err)) })
    return () => { stale = true }
  }, [live, companyId, kind, asOf])

  const d = live ? data : (isAr ? MOCK_AS_RESULT : null)
  const unassigned = d ? d.rows.filter(r => r.party === null).length : 0

  const thStyle: React.CSSProperties = {
    padding: '10px 12px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)',
    borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap',
  }
  const tdStyle: React.CSSProperties = { padding: '10px 12px', fontSize: 13, verticalAlign: 'middle', borderBottom: '1px solid var(--border)' }
  const banner = (color: string, bg: string): React.CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 16px', background: bg,
    borderBottom: '1px solid var(--border)', fontSize: 11.5, color, fontWeight: 600,
  })
  const num = (n: number, color?: string): React.CSSProperties => ({
    ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: n !== 0 ? (color ?? 'var(--text-primary)') : 'var(--text-hint)',
  })

  return (
    <ReportShell
      title={isAr ? t('Aging Piutang Usaha', 'Accounts Receivable Aging') : t('Aging Hutang Usaha', 'Accounts Payable Aging')}
      period={t(`Per ${formatDate(asOf)}`, `As of ${formatDate(asOf)}`)}
      onExport={live ? () => reportDb.exportReport(companyId!, isAr ? 'AGING' : 'AGING_AP', period, month, year) : undefined}
      onExportPdf={live ? () => reportDb.exportReport(companyId!, isAr ? 'AGING' : 'AGING_AP', period, month, year, 'pdf') : undefined}
    >
      {!live && (
        <div style={banner('var(--pending)', 'var(--pending-bg)')}>
          {t('Data contoh — buka di aplikasi desktop untuk melihat data perusahaan Anda.', 'Sample data — open the desktop app to see your company’s data.')}
        </div>
      )}
      {live && error && <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>{error}</div>}
      {live && d && d.controlAccounts === 0 && (
        <div style={banner('var(--pending)', 'var(--pending-bg)')}>
          {isAr
            ? t('Belum ada akun yang ditandai sebagai piutang usaha. ', 'No account is marked as accounts receivable yet. ')
            : t('Belum ada akun yang ditandai sebagai utang usaha. ', 'No account is marked as accounts payable yet. ')}
          <Link to="/parties" style={{ color: 'var(--brand)' }}>{t('Atur di Pelanggan & Pemasok', 'Set up in Customers & Vendors')}</Link>
        </div>
      )}
      {live && d && d.controlAccounts > 0 && unassigned > 0 && (
        <div style={banner('var(--pending)', 'var(--pending-bg)')}>
          {t(`${unassigned} baris belum memiliki ${isAr ? 'pelanggan' : 'pemasok'} dan ditampilkan sebagai "Tanpa pihak". `, `${unassigned} line(s) have no ${isAr ? 'customer' : 'vendor'} yet and are shown as "No party". `)}
          <Link to="/parties" style={{ color: 'var(--brand)' }}>{t('Tetapkan sekarang', 'Assign now')}</Link>
        </div>
      )}
      {live && d && d.controlAccounts > 0 && Math.abs(d.difference) > 0.005 && (
        <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>
          {t(
            `Total laporan (${formatIDR(d.totals.total)}) berbeda ${formatIDR(Math.abs(d.difference))} dari saldo akun di Buku Besar (${formatIDR(d.ledgerBalance)}). Periksa jurnal pada akun ini.`,
            `The report total (${formatIDR(d.totals.total)}) differs by ${formatIDR(Math.abs(d.difference))} from the ledger balance (${formatIDR(d.ledgerBalance)}). Please review the journal lines on this account.`,
          )}
        </div>
      )}

      {live && !d && !error && <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>}
      {!d && !live && <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Tersedia di aplikasi desktop.', 'Available in the desktop app.')}</p>}

      {d && d.rows.length === 0 && d.controlAccounts > 0 && (
        <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>
          {isAr ? t('Tidak ada piutang terbuka pada tanggal ini.', 'No open receivables on this date.') : t('Tidak ada hutang terbuka pada tanggal ini.', 'No open payables on this date.')}
        </p>
      )}

      {d && d.rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: 'left' }}>{isAr ? t('Pelanggan', 'Customer') : t('Pemasok', 'Vendor')}</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>{t('No. Dokumen', 'Document No.')}</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>{t('Jatuh Tempo', 'Due Date')}</th>
                <th style={thStyle}>{t('Keterlambatan', 'Overdue')}</th>
                <th style={thStyle}>{t('Sisa', 'Open')}</th>
                {COLUMNS.map(c => <th key={c.key} style={{ ...thStyle, color: c.color }}>{t(c.id, c.en)}</th>)}
                <th style={thStyle}>{t('Belum Dialokasikan', 'Unapplied')}</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map(row => {
                const badge = ageBadge(row.daysPastDue, t)
                return (
                  <tr
                    key={row.lineId}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--page-bg)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ ...tdStyle, fontWeight: 600, color: row.party ? 'var(--text-primary)' : 'var(--text-hint)' }}>
                      {row.party ?? t('Tanpa pihak', 'No party')}
                    </td>
                    <td style={{ ...tdStyle, fontFamily: 'monospace', fontSize: 12, color: 'var(--brand)' }}>
                      {row.reference || row.entryNumber}
                      {row.kind === 'credit' && <span style={{ marginLeft: 6, fontFamily: 'inherit', color: 'var(--text-hint)' }}>({isAr ? t('pembayaran', 'receipt') : t('pembayaran', 'payment')})</span>}
                    </td>
                    <td style={{ ...tdStyle, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{row.dueDate ? formatDate(row.dueDate) : '—'}</td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      {row.kind === 'invoice' ? (
                        <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 700, color: badge.color, background: badge.bg }}>{badge.label}</span>
                      ) : '—'}
                    </td>
                    <td style={{ ...num(row.open), fontWeight: 600 }}>{formatIDR(row.open)}</td>
                    {COLUMNS.map(c => (
                      <td key={c.key} style={num(row.buckets[c.key], c.color)}>{row.buckets[c.key] !== 0 ? formatIDR(row.buckets[c.key]) : '—'}</td>
                    ))}
                    <td style={num(row.unapplied, 'var(--brand)')}>{row.unapplied !== 0 ? formatIDR(row.unapplied) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--page-bg)' }}>
                <td colSpan={4} style={{ padding: '10px 12px', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{t('TOTAL', 'TOTAL')}</td>
                <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--brand)' }}>
                  {formatIDR(d.totals.total)}
                </td>
                {COLUMNS.map(c => (
                  <td key={c.key} style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: d.totals[c.key] !== 0 ? c.color : 'var(--text-hint)' }}>
                    {d.totals[c.key] !== 0 ? formatIDR(d.totals[c.key]) : '—'}
                  </td>
                ))}
                <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: d.totals.unapplied !== 0 ? 'var(--brand)' : 'var(--text-hint)' }}>
                  {d.totals.unapplied !== 0 ? formatIDR(d.totals.unapplied) : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {live && d && d.controlAccounts > 0 && Math.abs(d.difference) <= 0.005 && (
        <div style={{ padding: '8px 16px', fontSize: 11.5, color: 'var(--income)', borderTop: '1px solid var(--border)' }}>
          ✓ {t(`Sesuai dengan saldo akun di Buku Besar (${formatIDR(d.ledgerBalance)}).`, `Matches the ledger balance (${formatIDR(d.ledgerBalance)}).`)}
        </div>
      )}
    </ReportShell>
  )
}
