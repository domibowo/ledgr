import { useEffect, useState } from 'react'
import { ReportShell } from './ReportShell'
import { sectionHeaderStyle, lineStyle, subtotalStyle, grandTotalStyle } from './reportStyles'
import { EMPTY_CASH_FLOW } from './data/emptyReportData'
import { formatIDR } from '../../utils/currency'
import { reportDb, type CashFlowData } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null }

function amt(n: number) {
  return n < 0 ? `(${formatIDR(Math.abs(n))})` : formatIDR(n)
}

function amtColor(n: number) {
  return n < 0 ? 'var(--expense)' : n > 0 ? 'var(--income)' : 'var(--text-hint)'
}

export function CashFlow({ period, month, year, companyId }: Props) {
  const [d, setD] = useState<CashFlowData>(EMPTY_CASH_FLOW)
  const { t } = useTranslation()

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getCashFlow(companyId, month, year).then(setD)
    } else {
      setD(EMPTY_CASH_FLOW)
    }
  }, [companyId, month, year])

  return (
    <ReportShell
      title={t('Laporan Arus Kas', 'Cash Flow Statement')}
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'CASH_FLOW', period, month, year) : undefined}
      onExportPdf={isElectron && companyId ? () => reportDb.exportReport(companyId, 'CASH_FLOW', period, month, year, 'pdf') : undefined}
    >
      {!d.hasCashAccounts ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'var(--pending-bg)', borderBottom: '1px solid var(--border)', fontSize: 11.5, color: 'var(--pending)', fontWeight: 600 }}>
          {t('Belum ada akun yang ditandai Kas & Bank — atur di Daftar Akun (Buku Besar → Daftar Akun → Edit Akun → Klasifikasi Khusus) agar saldo kas di bawah terhitung.', 'No accounts tagged as Cash & Bank yet — set this up in Chart of Accounts (Ledger → Chart of Accounts → Edit Account → Special Classification) so the cash balance below can be calculated.')}
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', fontSize: 11, color: 'var(--text-hint)' }}>
          {t('Metode tidak langsung disederhanakan: aktivitas investasi & pendanaan digabung menjadi satu baris karena akun belum diklasifikasi sedetail itu. Saldo kas awal/akhir dihitung dari akun Kas & Bank sungguhan.', 'Simplified indirect method: investing & financing activities are combined into a single line because accounts are not yet classified in that much detail. Opening/closing cash balances are calculated from actual Cash & Bank accounts.')}
        </div>
      )}

      <div style={sectionHeaderStyle}>{t('Arus Kas dari Aktivitas Operasional', 'Cash Flow from Operating Activities')}</div>
      <div style={lineStyle}>
        <span>{t('Laba Bersih Periode Berjalan', 'Net Income for the Period')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.netIncome) }}>{amt(d.netIncome)}</span>
      </div>
      <div style={subtotalStyle}>
        <span>{t('Net Arus Kas Operasional', 'Net Operating Cash Flow')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.netIncome) }}>{amt(d.netIncome)}</span>
      </div>

      <div style={sectionHeaderStyle}>{t('Aktivitas Non-Operasional (Investasi & Pendanaan)', 'Non-Operating Activities (Investing & Financing)')}</div>
      <div style={lineStyle}>
        <span>{t('Aktivitas non-operasional lainnya', 'Other non-operating activities')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.otherActivities) }}>{amt(d.otherActivities)}</span>
      </div>
      <div style={subtotalStyle}>
        <span>{t('Net Arus Kas Non-Operasional', 'Net Non-Operating Cash Flow')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.otherActivities) }}>{amt(d.otherActivities)}</span>
      </div>

      <div style={{ borderTop: '1px solid var(--border)' }}>
        <div style={{ ...lineStyle, fontWeight: 600 }}>
          <span>{t('Kenaikan (Penurunan) Kas Bersih', 'Net Increase (Decrease) in Cash')}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums', color: amtColor(d.netChange) }}>{amt(d.netChange)}</span>
        </div>
        <div style={{ ...lineStyle }}>
          <span>{t('Saldo Kas Awal Periode', 'Opening Cash Balance')}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.openingBalance)}</span>
        </div>
      </div>
      <div style={grandTotalStyle}>
        <span>{t('Saldo Kas Akhir Periode', 'Closing Cash Balance')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.closingBalance)}</span>
      </div>
    </ReportShell>
  )
}
