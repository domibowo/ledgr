import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'
import { BookOpenText, CircleHelp, Compass, LayoutPanelTop } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from '../../lib/i18n'
import { startTour, tourForPath, markTourSeen } from '../../guide/tour'

const btn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, background: 'transparent', border: '1px solid var(--border)',
  borderRadius: 7, padding: '5px 10px', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 13,
}
const item: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', background: 'transparent',
  border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: 'var(--text-primary)',
}

/** Topbar "Panduan" button: the app tour, the tour of the page you are on, and the searchable guide. */
export function GuideMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const pageTour = tourForPath(pathname)

  // Close first so the popover is not part of what the tour dims; start on the next frame.
  const run = (fn: () => void) => { setOpen(false); markTourSeen(); requestAnimationFrame(() => requestAnimationFrame(fn)) }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" data-guide="guide" style={btn} title={t('Panduan penggunaan', 'Usage guide')}>
          <CircleHelp size={16} />
          <span style={{ fontSize: 12, fontWeight: 600 }}>{t('Panduan', 'Guide')}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} style={{
          zIndex: 1000, width: 230, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10,
          boxShadow: '0 8px 24px rgba(0,0,0,0.14)', overflow: 'hidden',
        }}>
          <button type="button" style={item} onClick={() => run(() => startTour('app', t))}>
            <Compass size={15} color="var(--brand)" /> {t('Tur aplikasi', 'App tour')}
          </button>
          {pageTour && (
            <button type="button" style={item} onClick={() => run(() => startTour(pageTour, t))}>
              <LayoutPanelTop size={15} color="var(--brand)" /> {t('Tur halaman ini', 'Tour of this page')}
            </button>
          )}
          <button type="button" style={{ ...item, borderTop: '1px solid var(--border)' }} onClick={() => { setOpen(false); navigate('/guide') }}>
            <BookOpenText size={15} color="var(--brand)" /> {t('Buka Panduan', 'Open the Guide')}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
