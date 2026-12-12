import { useEffect, useState } from 'react'
import { ReportShell } from './ReportShell'
import { sectionHeaderStyle, lineStyle, subtotalStyle, grandTotalStyle } from './reportStyles'
import { EMPTY_PROFIT_LOSS } from './data/emptyReportData'
import { formatIDR } from '../../utils/currency'
import { reportDb, type ProfitLossData } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null }

export function ProfitLoss({ period, month, year, companyId }: Props) {
  const [d, setD] = useState<ProfitLossData>(EMPTY_PROFIT_LOSS)
  const { t } = useTranslation()

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getProfitLoss(companyId, month, year).then(setD)
    } else {
      setD(EMPTY_PROFIT_LOSS)
    }
  }, [companyId, month, year])

  return (
    <ReportShell
      title={t('Laporan Laba Rugi', 'Profit & Loss Statement')}
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'PROFIT_LOSS', period, month, year) : undefined}
      onExportPdf={isElectron && companyId ? () => reportDb.exportReport(companyId, 'PROFIT_LOSS', period, month, year, 'pdf') : undefined}
    >
      <div style={sectionHeaderStyle}>{t('Pendapatan', 'Revenue')}</div>
      {d.income.map(item => (
        <div key={item.code} style={lineStyle}>
          <span style={{ display: 'flex', gap: 12 }}>
            <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', fontSize: 12 }}>{item.code}</span>
            {item.name}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(item.amount)}</span>
        </div>
      ))}
      <div style={subtotalStyle}>
        <span>{t('Total Pendapatan', 'Total Revenue')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--income)' }}>{formatIDR(d.totalIncome)}</span>
      </div>

      <div style={sectionHeaderStyle}>{t('Beban Usaha', 'Operating Expenses')}</div>
      {d.expenses.map(item => (
        <div key={item.code} style={lineStyle}>
          <span style={{ display: 'flex', gap: 12 }}>
            <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', fontSize: 12 }}>{item.code}</span>
            {item.name}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(item.amount)}</span>
        </div>
      ))}
      <div style={subtotalStyle}>
        <span>{t('Total Beban', 'Total Expenses')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--expense)' }}>{formatIDR(d.totalExpenses)}</span>
      </div>

      <div style={subtotalStyle}>
        <span>{t('Laba (Rugi) Sebelum Pajak', 'Income (Loss) Before Tax')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          {d.netIncome < 0 ? `(${formatIDR(Math.abs(d.netIncome))})` : formatIDR(d.netIncome)}
        </span>
      </div>

      {d.pph.label ? (
        <div style={lineStyle}>
          <span style={{ fontSize: 12 }}>{t('Estimasi PPh Badan', 'Estimated Corporate Income Tax')} — {d.pph.label}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--expense)' }}>{formatIDR(d.pph.amount)}</span>
        </div>
      ) : companyId && (
        <div style={{ ...lineStyle, color: 'var(--pending)' }}>
          <span style={{ fontSize: 11.5 }}>{t('⚠ Skema PPh Badan belum diatur — atur di menu Perusahaan agar estimasi pajak tampil', '⚠ Corporate income tax scheme not set yet — set this up in the Company menu so the tax estimate appears')}</span>
        </div>
      )}

      {d.pph.notes?.map(n => (
        <div key={n} style={{ ...lineStyle, color: 'var(--pending)', fontSize: 11.5 }}>
          <span>⚠ {n}</span>
        </div>
      ))}

      <div style={grandTotalStyle}>
        <span>{t('Laba (Rugi) Bersih', 'Net Income (Loss)')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: (d.netIncome - d.pph.amount) >= 0 ? 'var(--income)' : 'var(--expense)' }}>
          {(d.netIncome - d.pph.amount) < 0 ? `(${formatIDR(Math.abs(d.netIncome - d.pph.amount))})` : formatIDR(d.netIncome - d.pph.amount)}
        </span>
      </div>
    </ReportShell>
  )
}
