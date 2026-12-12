import { useEffect, useState } from 'react'
import { ReportShell } from './ReportShell'
import { sectionHeaderStyle, lineStyle, subtotalStyle, grandTotalStyle } from './reportStyles'
import { EMPTY_BALANCE_SHEET } from './data/emptyReportData'
import { formatIDR } from '../../utils/currency'
import { reportDb, type BalanceSheetData } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

type Props = { period: string; month: number; year: number; companyId?: string | null }

function Line({ code, name, amount }: { code?: string; name: string; amount: number }) {
  return (
    <div style={lineStyle}>
      <span style={{ display: 'flex', gap: 12 }}>
        {code && <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', fontSize: 12 }}>{code}</span>}
        <span style={{ marginLeft: code ? 0 : 0 }}>{name}</span>
      </span>
      <span style={{ fontVariantNumeric: 'tabular-nums', color: amount < 0 ? 'var(--expense)' : 'var(--text-primary)' }}>
        {amount < 0 ? `(${formatIDR(Math.abs(amount))})` : formatIDR(amount)}
      </span>
    </div>
  )
}

export function BalanceSheet({ period, month, year, companyId }: Props) {
  const [d, setD] = useState<BalanceSheetData>(EMPTY_BALANCE_SHEET)
  const { t } = useTranslation()

  useEffect(() => {
    if (isElectron && companyId) {
      reportDb.getBalanceSheet(companyId, month, year).then(setD)
    } else {
      setD(EMPTY_BALANCE_SHEET)
    }
  }, [companyId, month, year])

  return (
    <ReportShell
      title={t('Neraca', 'Balance Sheet')}
      period={period}
      onExport={isElectron && companyId ? () => reportDb.exportReport(companyId, 'BALANCE_SHEET', period, month, year) : undefined}
      onExportPdf={isElectron && companyId ? () => reportDb.exportReport(companyId, 'BALANCE_SHEET', period, month, year, 'pdf') : undefined}
    >
      <div style={sectionHeaderStyle}>{t('ASET', 'ASSETS')}</div>

      <div style={{ padding: '6px 16px 2px', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--card-bg)', borderBottom: '1px solid var(--border)' }}>
        {t('Aset Lancar', 'Current Assets')}
      </div>
      {d.currentAssets.map(item => <Line key={item.code} {...item} />)}
      <div style={subtotalStyle}>
        <span style={{ paddingLeft: 16 }}>{t('Total Aset Lancar', 'Total Current Assets')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalCurrentAssets)}</span>
      </div>

      <div style={{ padding: '6px 16px 2px', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--card-bg)', borderBottom: '1px solid var(--border)' }}>
        {t('Aset Tidak Lancar', 'Non-Current Assets')}
      </div>
      {d.nonCurrentAssets.map(item => <Line key={item.code} {...item} />)}
      <div style={subtotalStyle}>
        <span style={{ paddingLeft: 16 }}>{t('Total Aset Tidak Lancar', 'Total Non-Current Assets')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalNonCurrentAssets)}</span>
      </div>

      <div style={{ ...subtotalStyle, background: 'var(--brand-light)', color: 'var(--brand)' }}>
        <span>{t('TOTAL ASET', 'TOTAL ASSETS')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalAssets)}</span>
      </div>

      <div style={sectionHeaderStyle}>{t('KEWAJIBAN', 'LIABILITIES')}</div>

      <div style={{ padding: '6px 16px 2px', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--card-bg)', borderBottom: '1px solid var(--border)' }}>
        {t('Kewajiban Jangka Pendek', 'Current Liabilities')}
      </div>
      {d.currentLiabilities.map(item => <Line key={item.code} {...item} />)}
      <div style={subtotalStyle}>
        <span style={{ paddingLeft: 16 }}>{t('Total Kewajiban Jangka Pendek', 'Total Current Liabilities')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalCurrentLiabilities)}</span>
      </div>

      <div style={{ padding: '6px 16px 2px', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--card-bg)', borderBottom: '1px solid var(--border)' }}>
        {t('Kewajiban Jangka Panjang', 'Non-Current Liabilities')}
      </div>
      {d.nonCurrentLiabilities.map(item => <Line key={item.code} {...item} />)}
      <div style={subtotalStyle}>
        <span style={{ paddingLeft: 16 }}>{t('Total Kewajiban Jangka Panjang', 'Total Non-Current Liabilities')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalNonCurrentLiabilities)}</span>
      </div>

      <div style={{ ...subtotalStyle, background: 'var(--expense-bg)', color: 'var(--expense)' }}>
        <span>{t('TOTAL KEWAJIBAN', 'TOTAL LIABILITIES')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalLiabilities)}</span>
      </div>

      <div style={sectionHeaderStyle}>{t('EKUITAS', 'EQUITY')}</div>
      {d.equity.map((item, i) => (
        <div key={i} style={lineStyle}>
          <span style={{ display: 'flex', gap: 12 }}>
            {'code' in item && <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', fontSize: 12 }}>{(item as { code: string }).code}</span>}
            {item.name}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums', color: item.amount < 0 ? 'var(--expense)' : 'var(--text-primary)' }}>
            {item.amount < 0 ? `(${formatIDR(Math.abs(item.amount))})` : formatIDR(item.amount)}
          </span>
        </div>
      ))}
      <div style={{ ...subtotalStyle, background: 'var(--income-bg)', color: 'var(--income)' }}>
        <span>{t('TOTAL EKUITAS', 'TOTAL EQUITY')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalEquity)}</span>
      </div>

      <div style={grandTotalStyle}>
        <span>{t('TOTAL KEWAJIBAN & EKUITAS', 'TOTAL LIABILITIES & EQUITY')}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(d.totalLiabilitiesEquity)}</span>
      </div>

      {d.pph && d.pph.creditsApplied > 0 && (
        <div style={{ padding: '8px 16px', fontSize: 11.5, color: 'var(--text-secondary)' }}>
          {t(
            `Estimasi PPh Badan ${formatIDR(d.pph.estimate)} dikurangi kredit pajak (PPh dibayar dimuka) ${formatIDR(d.pph.creditsApplied)}; yang masih harus dibayar ${formatIDR(d.pph.payable)}.`,
            `Estimated corporate income tax ${formatIDR(d.pph.estimate)} less tax credits (prepaid income tax) ${formatIDR(d.pph.creditsApplied)}; still payable ${formatIDR(d.pph.payable)}.`,
          )}
        </div>
      )}
      {d.pph?.notes.map(n => (
        <div key={n} style={{ padding: '4px 16px', fontSize: 11.5, color: 'var(--pending)' }}>⚠ {n}</div>
      ))}
    </ReportShell>
  )
}
