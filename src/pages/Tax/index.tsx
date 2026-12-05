import { useState } from 'react'
import { useCompanyStore } from '../../store/company.store'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'
import { WithholdingTab } from './WithholdingTab'
import { CatalogTab } from './CatalogTab'
import { SptUnifikasiTab } from './SptUnifikasiTab'
import { BetaNotice } from '../../components/BetaNotice'
import { InfoTip } from '../../components/InfoTip'

type Tab = 'withheld' | 'received' | 'spt' | 'catalog'

const TAB_TIP = { withheld: 'tax.withheld', received: 'tax.received', spt: 'tax.spt', catalog: 'tax.catalog' } as const

export function Tax() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [tab, setTab] = useState<Tab>('withheld')

  const tabs: { key: Tab; id: string; en: string }[] = [
    { key: 'withheld', id: 'PPh Dipotong', en: 'Tax Withheld' },
    { key: 'received', id: 'Dipotong Pelanggan', en: 'Withheld by Customers' },
    { key: 'spt', id: 'SPT Masa Unifikasi', en: 'Monthly return' },
    { key: 'catalog', id: 'Jenis & Tarif', en: 'Types & Rates' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{t('Pajak (PPh)', 'Income Tax (PPh)')}<InfoTip id="page.tax" /></h1>
        <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
          {t('PPh 23 dan 4(2): yang kamu potong dari vendor, dan yang dipotong pelanggan dari kamu. Dicatat dari jurnal dan dicocokkan dengan akun PPh di Buku Besar.', 'PPh 23 and 4(2): what you withhold from vendors, and what customers withhold from you. Recorded from journals and reconciled with the tax accounts in the ledger.')}
        </p>
      </div>

      {!isElectron ? (
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Fitur ini hanya tersedia di aplikasi desktop.', 'This feature is only available in the desktop app.')}</p>
      ) : !activeCompanyId ? (
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Pilih perusahaan terlebih dahulu.', 'Select a company first.')}</p>
      ) : (
        <>
          <BetaNotice scope="tax" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <div data-guide="tax-tabs" style={{ display: 'inline-flex', gap: 4, alignSelf: 'flex-start', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
            {tabs.map(x => (
              <button key={x.key} type="button" onClick={() => setTab(x.key)} style={{ padding: '6px 16px', borderRadius: 6, border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: tab === x.key ? 'var(--brand)' : 'transparent', color: tab === x.key ? '#fff' : 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                {t(x.id, x.en)}
              </button>
            ))}
          </div>
          <InfoTip id={TAB_TIP[tab]} />
          </div>
          {tab === 'catalog'
            ? <CatalogTab companyId={activeCompanyId} />
            : tab === 'spt'
            ? <SptUnifikasiTab companyId={activeCompanyId} />
            : <WithholdingTab key={tab} companyId={activeCompanyId} direction={tab === 'withheld' ? 'WITHHELD' : 'RECEIVED'} />}
        </>
      )}
    </div>
  )
}
