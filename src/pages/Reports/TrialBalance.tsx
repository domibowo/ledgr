import { useEffect, useState } from 'react'
import { ReportShell } from './ReportShell'
import { EMPTY_TRIAL_BALANCE } from './data/emptyReportData'
import { formatIDR } from '../../utils/currency'
import { reportDb, type TrialBalanceRow } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null }

const ACCOUNT_TYPE: Record<string, string> = {
  '1': 'ASET', '2': 'KEWAJIBAN', '3': 'EKUITAS', '4': 'PENDAPATAN', '5': 'BEBAN',
}

const ACCOUNT_TYPE_EN: Record<string, string> = {
  ASET: 'ASSETS', KEWAJIBAN: 'LIABILITIES', EKUITAS: 'EQUITY',
  PENDAPATAN: 'REVENUE', BEBAN: 'EXPENSES',
}

const TYPE_COLOR: Record<string, string> = {
  ASET: 'var(--brand)', KEWAJIBAN: 'var(--expense)', EKUITAS: 'var(--pending)',
  PENDAPATAN: 'var(--income)', BEBAN: 'var(--expense)',
}

const TYPE_BG: Record<string, string> = {
  ASET: 'var(--brand-light)', KEWAJIBAN: 'var(--expense-bg)', EKUITAS: 'var(--pending-bg)',
  PENDAPATAN: 'var(--income-bg)', BEBAN: 'var(--expense-bg)',
}

export function TrialBalance({ period, month, year, companyId }: Props) {
  const [rows, setRows] = useState<TrialBalanceRow[]>(EMPTY_TRIAL_BALANCE)
  const { t } = useTranslation()

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getTrialBalanceSummary(companyId, month, year).then(setRows)
    } else {
      setRows(EMPTY_TRIAL_BALANCE)
    }
  }, [companyId, month, year])

  const totalDebit = rows.reduce((s, r) => s + r.debit, 0)
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0)
  const balanced = totalDebit === totalCredit

  const thStyle: React.CSSProperties = {
    padding: '10px 14px',
    textAlign: 'left',
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--text-hint)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    background: 'var(--page-bg)',
    borderBottom: '1px solid var(--border)',
    whiteSpace: 'nowrap',
  }

  let lastType = ''

  return (
    <ReportShell
      title={t('Neraca Saldo (Trial Balance)', 'Trial Balance')}
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'TRIAL_BALANCE', period, month, year) : undefined}
      onExportPdf={isElectron && companyId ? () => reportDb.exportReport(companyId, 'TRIAL_BALANCE', period, month, year, 'pdf') : undefined}
    >
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thStyle}>{t('Kode', 'Code')}</th>
              <th style={thStyle}>{t('Nama Akun', 'Account Name')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Debit', 'Debit')}</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>{t('Kredit', 'Credit')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const typeKey = ACCOUNT_TYPE[row.code[0]] ?? ''
              const showHeader = typeKey !== lastType
              if (showHeader) lastType = typeKey
              return (
                <>
                  {showHeader && (
                    <tr key={`header-${typeKey}`}>
                      <td
                        colSpan={4}
                        style={{
                          padding: '7px 14px',
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          color: TYPE_COLOR[typeKey],
                          background: TYPE_BG[typeKey],
                          borderTop: '1px solid var(--border)',
                          borderBottom: '1px solid var(--border)',
                        }}
                      >
                        {t(typeKey, ACCOUNT_TYPE_EN[typeKey] ?? typeKey)}
                      </td>
                    </tr>
                  )}
                  <tr
                    key={row.code}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--page-bg)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    style={{ borderBottom: '1px solid var(--border)' }}
                  >
                    <td style={{ padding: '9px 14px', fontSize: 12, fontFamily: 'monospace', fontWeight: 600, color: 'var(--brand)', whiteSpace: 'nowrap' }}>
                      {row.code}
                    </td>
                    <td style={{ padding: '9px 14px', fontSize: 13, color: 'var(--text-primary)' }}>{row.name}</td>
                    <td style={{ padding: '9px 14px', fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: row.debit > 0 ? 'var(--income)' : 'var(--text-hint)' }}>
                      {row.debit > 0 ? formatIDR(row.debit) : '—'}
                    </td>
                    <td style={{ padding: '9px 14px', fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: row.credit > 0 ? 'var(--expense)' : 'var(--text-hint)' }}>
                      {row.credit > 0 ? formatIDR(row.credit) : '—'}
                    </td>
                  </tr>
                </>
              )
            })}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--page-bg)' }}>
              <td colSpan={2} style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                {t('TOTAL', 'TOTAL')}
                {balanced && (
                  <span style={{ marginLeft: 10, fontSize: 11, fontWeight: 700, color: 'var(--income)', background: 'var(--income-bg)', padding: '2px 8px', borderRadius: 10 }}>
                    {t('✓ Seimbang', '✓ Balanced')}
                  </span>
                )}
              </td>
              <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--income)' }}>
                {formatIDR(totalDebit)}
              </td>
              <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--expense)' }}>
                {formatIDR(totalCredit)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </ReportShell>
  )
}
