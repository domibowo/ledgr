import { useEffect, useState } from 'react'
import { useTranslation } from '../../lib/i18n'
import { markTourSeen, startTour, tourSeen } from '../../guide/tour'

/** A one-time, dismissible offer to take the app tour. Never starts on its own. */
export function TourOffer() {
  const { t } = useTranslation()
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (tourSeen()) return
    const id = setTimeout(() => setShow(true), 800)
    return () => clearTimeout(id)
  }, [])
  if (!show) return null
  const close = () => { markTourSeen(); setShow(false) }
  const b: React.CSSProperties = { padding: '6px 12px', borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }
  return (
    <div role="dialog" aria-label={t('Tur aplikasi', 'App tour')} style={{
      position: 'fixed', right: 20, bottom: 20, zIndex: 900, width: 290, padding: 14, background: 'var(--card-bg)',
      border: '1px solid var(--border)', borderRadius: 12, boxShadow: '0 10px 30px rgba(0,0,0,0.18)',
    }}>
      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>{t('Baru di Ledgr?', 'New to Ledgr?')}</div>
      <p style={{ margin: '4px 0 10px', fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        {t('Ikuti tur singkat (±1 menit) untuk mengenal letak fungsi utama. Bisa dibuka lagi kapan saja dari tombol Panduan.', 'Take a short tour (about a minute) to see where the main functions are. You can reopen it any time from the Guide button.')}
      </p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" onClick={close} style={{ ...b, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>{t('Nanti saja', 'Not now')}</button>
        <button type="button" onClick={() => { close(); requestAnimationFrame(() => startTour('app', t)) }} style={{ ...b, background: 'var(--brand)', color: '#fff', border: '1px solid var(--brand)' }}>{t('Mulai tur', 'Start tour')}</button>
      </div>
    </div>
  )
}
