import { useEffect, useState } from 'react'
import { Settings, Send } from 'lucide-react'
import { SmtpConfigPanel } from './SmtpConfig'
import { SendReport } from './SendReport'
import { useEmailStore } from './emailStore'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'
import { isWebEdition } from '../../lib/useDb'

type Tab = 'config' | 'send'

const TABS: { key: Tab; id: string; en: string; icon: React.ReactNode }[] = [
  { key: 'config', id: 'Konfigurasi SMTP', en: 'SMTP Configuration', icon: <Settings size={13} /> },
  { key: 'send',   id: 'Kirim Laporan',    en: 'Send Report',        icon: <Send size={13} /> },
]

export function Email() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('config')
  const { configured, refresh } = useEmailStore()

  useEffect(() => { if (!isWebEdition) refresh() }, [refresh])

  if (isWebEdition) {
    return (
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Email<InfoTip id="page.email" /></h1>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '8px 0 0' }}>
          {t('Pengiriman email lewat SMTP hanya tersedia di aplikasi desktop. Di edisi web, ekspor laporan lalu lampirkan sendiri ke email Anda.', 'Sending email through SMTP is only available in the desktop app. In the web edition, export the report and attach it to your own email.')}
        </p>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Email<InfoTip id="page.email" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        {t('Kirim laporan keuangan via Gmail, Outlook, atau SMTP kustom', 'Send financial reports via Gmail, Outlook, or custom SMTP')}
      </p>

      {/* Tab bar with config status dot */}
      <div style={{ display: 'flex', gap: 4, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4, alignSelf: 'flex-start', marginBottom: 4 }}>
        {TABS.map(tb => (
          <button
            key={tb.key}
            type="button"
            onClick={() => setTab(tb.key)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 16px', borderRadius: 6, border: 'none',
              fontSize: 13, fontWeight: 600, cursor: 'pointer',
              background: tab === tb.key ? 'var(--brand)' : 'transparent',
              color: tab === tb.key ? '#fff' : 'var(--text-secondary)',
              transition: 'all 0.15s', position: 'relative',
            }}
          >
            {tb.icon}
            {t(tb.id, tb.en)}
            {tb.key === 'config' && configured && (
              <span style={{
                width: 7, height: 7, borderRadius: '50%',
                background: 'var(--income)',
                border: `1.5px solid ${tab === 'config' ? 'var(--brand)' : 'var(--card-bg)'}`,
                position: 'absolute', top: 5, right: 5,
              }} />
            )}
          </button>
        ))}
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        {tab === 'config' && <SmtpConfigPanel />}
        {tab === 'send'   && <SendReport />}
      </div>
    </div>
  )
}
