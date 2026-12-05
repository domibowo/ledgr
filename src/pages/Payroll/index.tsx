import { useState } from 'react'
import { useCompanyStore } from '../../store/company.store'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'
import { RunsTab } from './RunsTab'
import { EmployeesTab } from './EmployeesTab'
import { SptTab } from './SptTab'
import { BetaNotice } from '../../components/BetaNotice'
import { InfoTip } from '../../components/InfoTip'

type Tab = 'runs' | 'employees' | 'spt'

const TAB_TIP = { runs: 'payroll.runs', employees: 'payroll.employees', spt: 'payroll.spt' } as const

export function Payroll() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [tab, setTab] = useState<Tab>('runs')
  const tabs: { key: Tab; id: string; en: string }[] = [
    { key: 'runs', id: 'Penggajian', en: 'Payroll runs' },
    { key: 'employees', id: 'Karyawan', en: 'Employees' },
    { key: 'spt', id: 'SPT Masa', en: 'Monthly return' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{t('Penggajian & PPh 21', 'Payroll & PPh 21')}<InfoTip id="page.payroll" /></h1>
        <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)', maxWidth: 820 }}>
          {t(
            'Hitung gaji dan PPh 21 pegawai tetap: tarif efektif bulanan (TER) pada Januari–November, dan perhitungan setahun pada bulan terakhir. Posting membuat jurnalnya.',
            'Calculate salaries and PPh 21 for permanent employees: monthly effective rates (TER) for January–November and the annual calculation in the last month. Posting creates the journal.',
          )}
        </p>
      </div>

      {!isElectron ? (
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Fitur ini hanya tersedia di aplikasi desktop.', 'This feature is only available in the desktop app.')}</p>
      ) : !activeCompanyId ? (
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Pilih perusahaan terlebih dahulu.', 'Select a company first.')}</p>
      ) : (
        <>
          <BetaNotice scope="payroll" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <div data-guide="payroll-tabs" style={{ display: 'inline-flex', gap: 4, alignSelf: 'flex-start', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
            {tabs.map(x => (
              <button key={x.key} type="button" onClick={() => setTab(x.key)} style={{ padding: '6px 16px', borderRadius: 6, border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: tab === x.key ? 'var(--brand)' : 'transparent', color: tab === x.key ? '#fff' : 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                {t(x.id, x.en)}
              </button>
            ))}
          </div>
          <InfoTip id={TAB_TIP[tab]} />
          </div>
          {tab === 'employees' ? <EmployeesTab companyId={activeCompanyId} /> : tab === 'spt' ? <SptTab companyId={activeCompanyId} /> : <RunsTab companyId={activeCompanyId} />}
        </>
      )}
    </div>
  )
}
