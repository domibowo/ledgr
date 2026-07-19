import { useEffect, useState } from 'react'
import { ReportShell, sectionHeaderStyle, lineStyle, subtotalStyle, grandTotalStyle } from './ReportShell'
import { MOCK_CASH_FLOW } from './data/mockReportData'
import { formatIDR } from '../../utils/currency'
import { reportDb, type CashFlowData } from '../../lib/db'
import { isElectron } from '../../lib/useDb'

type Props = { period: string; month: number; year: number; companyId?: string | null }

function amt(n: number) {
  return n < 0 ? `(${formatIDR(Math.abs(n))})` : formatIDR(n)
}

function amtColor(n: number) {
  return n < 0 ? 'var(--expense)' : n > 0 ? 'var(--income)' : 'var(--text-hint)'
}

export function CashFlow({ period, month, year, companyId }: Props) {
  const [d, setD] = useState<CashFlowData>(MOCK_CASH_FLOW)

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getCashFlow(companyId, month, year).then(setD)
    } else {
      setD(MOCK_CASH_FLOW)
    }
  }, [companyId, month, year])

  return (
    <ReportShell
      title="Laporan Arus Kas"
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'CASH_FLOW', period, month, year) : undefined}
    >
      {!d.hasCashAccounts ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'var(--pending-bg)', borderBottom: '1px solid var(--border)', fontSize: 11.5, color: 'var(--pending)', fontWeight: 600 }}>
          Belum ada akun yang ditandai Kas &amp; Bank — atur di Daftar Akun (Buku Besar → Daftar Akun → Edit Akun → Klasifikasi Khusus) agar saldo kas di bawah terhitung.
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', fontSize: 11, color: 'var(--text-hint)' }}>
          Metode tidak langsung disederhanakan: aktivitas investasi &amp; pendanaan digabung menjadi satu baris karena akun belum diklasifikasi sedetail itu. Saldo kas awal/akhir dihitung dari akun Kas &amp; Bank sungguhan.
        </div>
      )}

      <div style={sectionHeaderStyle}>Arus Kas dari Aktivitas Operasional</div>
      <div style={lineStyle}>
        <span>Laba Bersih Periode Berjalan</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.netIncome) }}>{amt(d.netIncome)}</span>
      </div>
      <div style={subtotalStyle}>
        <span>Net Arus Kas Operasional</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.netIncome) }}>{amt(d.netIncome)}</span>
      </div>

      <div style={sectionHeaderStyle}>Aktivitas Non-Operasional (Investasi &amp; Pendanaan)</div>
      <div style={lineStyle}>
        <span>Aktivitas non-operasional lainnya</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.otherActivities) }}>{amt(d.otherActivities)}</span>
      </div>
      <div style={subtotalStyle}>
        <span>Net Arus Kas Non-Operasional</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.otherActivities) }}>{amt(d.otherActivities)}</span>
      </div>

      <div style={{ borderTop: '1px solid var(--border)' }}>
        <div style={{ ...lineStyle, fontWeight: 600 }}>
          <span>Kenaikan (Penurunan) Kas Bersih</span>
          <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.netChange) }}>{amt(d.netChange)}</span>
        </div>
        <div style={{ ...lineStyle }}>
          <span>Saldo Kas Awal Periode</span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.openingBalance)}</span>
        </div>
      </div>
      <div style={grandTotalStyle}>
        <span>Saldo Kas Akhir Periode</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.closingBalance)}</span>
      </div>
    </ReportShell>
  )
}
