import { Link } from 'react-router-dom'
import { Building2 } from 'lucide-react'
import { useTranslation } from '../lib/i18n'

/** Shown on a page that needs an active company, in place of an empty list that would otherwise suggest the page is ready to use. */
export function NoCompanyNotice() {
  const { t } = useTranslation()
  return (
    <div role="status" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)' }}>
      <Building2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>
        <strong>{t('Belum ada perusahaan aktif.', 'No active company yet.')}</strong>{' '}
        {t('Buat perusahaan di menu ', 'Create a company under ')}
        <Link to="/companies" style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('Perusahaan', 'Companies')}</Link>
        {t(', atau coba dulu dengan data contoh di ', ', or try it with sample data under ')}
        <Link to="/settings" style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('Pengaturan', 'Settings')}</Link>
        {t('. Tombol di halaman ini aktif setelah itu.', '. The buttons on this page work after that.')}
      </span>
    </div>
  )
}
