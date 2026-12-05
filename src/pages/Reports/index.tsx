import { useState } from 'react'
import { ProfitLoss } from './ProfitLoss'
import { BalanceSheet } from './BalanceSheet'
import { CashFlow } from './CashFlow'
import { TrialBalance } from './TrialBalance'
import { AgingReport } from './AgingReport'
import { PPN } from './PPN'
import { useCompanyStore } from '../../store/company.store'
import { useUIStore } from '../../store/ui.store'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'

type Tab = 'pl' | 'bs' | 'cf' | 'tb' | 'aging' | 'aging_ap' | 'ppn'

const TABS: { key: Tab; id: string; en: string }[] = [
  { key: 'pl',    id: 'Laba Rugi', en: 'Profit & Loss' },
  { key: 'bs',    id: 'Neraca', en: 'Balance Sheet' },
  { key: 'cf',    id: 'Arus Kas', en: 'Cash Flow' },
  { key: 'tb',    id: 'Trial Balance', en: 'Trial Balance' },
  { key: 'aging', id: 'Aging Piutang', en: 'Receivables Aging' },
  { key: 'aging_ap', id: 'Aging Hutang', en: 'Payables Aging' },
  { key: 'ppn',   id: 'PPN', en: 'VAT' },
]

const MONTHS: [string, string][] = [
  ['Jan', 'Jan'], ['Feb', 'Feb'], ['Mar', 'Mar'], ['Apr', 'Apr'], ['Mei', 'May'], ['Jun', 'Jun'],
  ['Jul', 'Jul'], ['Agu', 'Aug'], ['Sep', 'Sep'], ['Okt', 'Oct'], ['Nov', 'Nov'], ['Des', 'Dec'],
]

function buildPeriodLabel(month: number, year: number): string {
  const language = useUIStore.getState().language
  const [id, en] = MONTHS[month - 1]
  return `${language === 'id' ? id : en} ${year}`
}

export function Reports() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [tab, setTab] = useState<Tab>('pl')
  const [month, setMonth] = useState(new Date().getMonth() + 1)
  const [year, setYear] = useState(new Date().getFullYear())

  const period = buildPeriodLabel(month, year)

  const inputStyle: React.CSSProperties = {
    padding: '6px 10px',
    border: '1px solid var(--border)',
    borderRadius: 6,
    background: 'var(--card-bg)',
    color: 'var(--text-primary)',
    fontSize: 13,
    outline: 'none',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 20px 0' }}>
        {t('Laporan Keuangan', 'Financial Reports')}
      <InfoTip id="page.reports" /></h1>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        <div data-guide="reports-tabs" style={{ display: 'flex', gap: 4, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
          {TABS.map(tabItem => (
            <button
              key={tabItem.key}
              type="button"
              onClick={() => setTab(tabItem.key)}
              style={{
                padding: '6px 16px',
                borderRadius: 6,
                border: 'none',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                background: tab === tabItem.key ? 'var(--brand)' : 'transparent',
                color: tab === tabItem.key ? '#fff' : 'var(--text-secondary)',
                transition: 'all 0.15s',
                whiteSpace: 'nowrap',
              }}
            >
              {t(tabItem.id, tabItem.en)}
            </button>
          ))}
        </div>

        <div data-guide="reports-period" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('Periode:', 'Period:')}</span>
          <select value={month} onChange={e => setMonth(parseInt(e.target.value))} style={inputStyle}>
            {MONTHS.map((m, i) => <option key={i + 1} value={i + 1}>{t(m[0], m[1])}</option>)}
          </select>
          <select value={year} onChange={e => setYear(parseInt(e.target.value))} style={inputStyle}>
            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 3 + i).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>

      {tab === 'pl'    && <ProfitLoss    period={period} month={month} year={year} companyId={activeCompanyId} />}
      {tab === 'bs'    && <BalanceSheet  period={period} month={month} year={year} companyId={activeCompanyId} />}
      {tab === 'cf'    && <CashFlow      period={period} month={month} year={year} companyId={activeCompanyId} />}
      {tab === 'tb'    && <TrialBalance  period={period} month={month} year={year} companyId={activeCompanyId} />}
      {tab === 'aging' && <AgingReport   period={period} month={month} year={year} companyId={activeCompanyId} kind="AR" />}
      {tab === 'aging_ap' && <AgingReport period={period} month={month} year={year} companyId={activeCompanyId} kind="AP" />}
      {tab === 'ppn'   && <PPN           period={period} month={month} year={year} companyId={activeCompanyId} />}
    </div>
  )
}
