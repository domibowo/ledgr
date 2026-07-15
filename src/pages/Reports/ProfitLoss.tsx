import { useEffect, useState } from 'react'
import { ReportShell, sectionHeaderStyle, lineStyle, subtotalStyle, grandTotalStyle } from './ReportShell'
import { MOCK_PROFIT_LOSS } from './data/mockReportData'
import { formatIDR } from '../../utils/currency'
import { reportDb, type ProfitLossData } from '../../lib/db'
import { isElectron } from '../../lib/useDb'

type Props = { period: string; month: number; year: number; companyId?: string | null }

export function ProfitLoss({ period, month, year, companyId }: Props) {
  const [d, setD] = useState<ProfitLossData>(MOCK_PROFIT_LOSS)

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getProfitLoss(companyId, month, year).then(setD)
    } else {
      setD(MOCK_PROFIT_LOSS)
    }
  }, [companyId, month, year])

  return (
    <ReportShell
      title="Laporan Laba Rugi"
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'PROFIT_LOSS', period, month, year) : undefined}
    >
      <div style={sectionHeaderStyle}>Pendapatan</div>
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
        <span>Total Pendapatan</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--income)' }}>{formatIDR(d.totalIncome)}</span>
      </div>

      <div style={sectionHeaderStyle}>Beban Usaha</div>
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
        <span>Total Beban</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--expense)' }}>{formatIDR(d.totalExpenses)}</span>
      </div>

      <div style={subtotalStyle}>
        <span>Laba (Rugi) Sebelum Pajak</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          {d.netIncome < 0 ? `(${formatIDR(Math.abs(d.netIncome))})` : formatIDR(d.netIncome)}
        </span>
      </div>

      {d.pph.label ? (
        <div style={lineStyle}>
          <span style={{ fontSize: 12 }}>Estimasi PPh Badan — {d.pph.label}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--expense)' }}>{formatIDR(d.pph.amount)}</span>
        </div>
      ) : (
        <div style={{ ...lineStyle, color: 'var(--pending)' }}>
          <span style={{ fontSize: 11.5 }}>⚠ Skema PPh Badan belum diatur — atur di menu Perusahaan agar estimasi pajak tampil</span>
        </div>
      )}

      <div style={grandTotalStyle}>
        <span>Laba (Rugi) Bersih</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: (d.netIncome - d.pph.amount) >= 0 ? 'var(--income)' : 'var(--expense)' }}>
          {(d.netIncome - d.pph.amount) < 0 ? `(${formatIDR(Math.abs(d.netIncome - d.pph.amount))})` : formatIDR(d.netIncome - d.pph.amount)}
        </span>
      </div>
    </ReportShell>
  )
}
