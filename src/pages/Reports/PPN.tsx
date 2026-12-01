import { useEffect, useState } from 'react'
import { ReportShell, sectionHeaderStyle, lineStyle, subtotalStyle, grandTotalStyle } from './ReportShell'
import { formatIDR } from '../../utils/currency'
import { reportDb, type PpnData } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null }

const MOCK_PPN: PpnData = {
  keluaran: [{ code: '2-2101', name: 'PPN Keluaran', amount: 4400000 }],
  totalKeluaran: 4400000,
  masukan: [{ code: '1-1301', name: 'PPN Masukan', amount: 1650000 }],
  totalMasukan: 1650000,
  kurangLebih: 2750000,
  hasAccountsTagged: true,
}

export function PPN({ period, month, year, companyId }: Props) {
  const [d, setD] = useState<PpnData>(MOCK_PPN)
  const { t } = useTranslation()

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getPpn(companyId, month, year).then(setD)
    } else {
      setD(MOCK_PPN)
    }
  }, [companyId, month, year])

  return (
    <ReportShell
      title={t('Laporan PPN', 'VAT Report')}
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'PPN', period, month, year) : undefined}
      onExportPdf={isElectron && companyId ? () => reportDb.exportReport(companyId, 'PPN', period, month, year, 'pdf') : undefined}
    >
      {!d.hasAccountsTagged && (
        <div style={{ ...lineStyle, color: 'var(--pending)', borderBottom: '1px solid var(--border)' }}>
          <span style={{ fontSize: 11.5 }}>{t('⚠ Belum ada akun yang ditandai PPN Keluaran/Masukan — atur di Daftar Akun (Buku Besar → Daftar Akun → Edit Akun → Klasifikasi PPN)', '⚠ No accounts tagged as Output/Input VAT yet — set this up in Chart of Accounts (Ledger → Chart of Accounts → Edit Account → VAT Classification)')}</span>
        </div>
      )}

      <div style={sectionHeaderStyle}>{t('PPN Keluaran', 'Output VAT')}</div>
      {d.keluaran.map(item => (
        <div key={item.code} style={lineStyle}>
          <span style={{ display: 'flex', gap: 12 }}>
            <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', fontSize: 12 }}>{item.code}</span>
            {item.name}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(item.amount)}</span>
        </div>
      ))}
      <div style={subtotalStyle}>
        <span>{t('Total PPN Keluaran', 'Total Output VAT')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalKeluaran)}</span>
      </div>

      <div style={sectionHeaderStyle}>{t('PPN Masukan', 'Input VAT')}</div>
      {d.masukan.map(item => (
        <div key={item.code} style={lineStyle}>
          <span style={{ display: 'flex', gap: 12 }}>
            <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', fontSize: 12 }}>{item.code}</span>
            {item.name}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(item.amount)}</span>
        </div>
      ))}
      <div style={subtotalStyle}>
        <span>{t('Total PPN Masukan', 'Total Input VAT')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalMasukan)}</span>
      </div>

      <div style={grandTotalStyle}>
        <span>{d.kurangLebih >= 0 ? t('PPN Kurang Bayar', 'VAT Payable') : t('PPN Lebih Bayar', 'VAT Overpaid')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(Math.abs(d.kurangLebih))}</span>
      </div>
    </ReportShell>
  )
}
