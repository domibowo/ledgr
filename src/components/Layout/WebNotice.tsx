import { useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { InfoTip } from '../InfoTip'
import { isWebEdition } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'
import { useCompanyStore } from '../../store/company.store'

const KEY = 'ledgr-web-notice-dismissed'

/** A slim, dismissible reminder that the web edition keeps its data in this browser only. */
export function WebNotice() {
  const { t } = useTranslation()
  const hasCompany = useCompanyStore((s) => s.companies.length > 0)
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem(KEY) === '1' } catch { return false } })
  if (!isWebEdition || hidden) return null
  return (
    <div role="note" style={{
      display: 'flex', alignItems: 'center', gap: 8, padding: '7px 20px', fontSize: 12.5, flexShrink: 0,
      background: 'var(--pending-bg)', color: 'var(--text-primary)', borderBottom: '1px solid var(--pending)',
    }}>
      <strong style={{ color: 'var(--pending)' }}>{t('Edisi web (uji coba)', 'Web edition (trial)')}</strong>
      <span style={{ flex: 1 }}>
        {t('Data tersimpan hanya di browser ini. Buat backup berkala di ', 'Data is stored only in this browser. Back up regularly in ')}
        <Link to="/settings" style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('Pengaturan', 'Settings')}</Link>.
        {!hasCompany && (
          <>
            {' '}
            {t('Ingin langsung mencoba? Buka ', 'Want to try it right away? Open ')}
            <Link to="/settings" style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('Pengaturan → Data Contoh', 'Settings → Sample Data')}</Link>
            {t(' untuk mengisi semua layar dengan data realistis.', ' to fill every screen with realistic data.')}
          </>
        )}
        <InfoTip id="web.edition" size={14} />
      </span>
      <button type="button" aria-label={t('Tutup', 'Close')} onClick={() => { try { sessionStorage.setItem(KEY, '1') } catch { /* private mode */ } setHidden(true) }}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2 }}>
        <X size={14} />
      </button>
    </div>
  )
}
