import { Outlet } from 'react-router-dom'
import { useEffect } from 'react'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { TourOffer } from './TourOffer'
import { WebNotice } from './WebNotice'
import { useUIStore } from '../../store/ui.store'
import { useCompanyStore } from '../../store/company.store'
import { companyDb } from '../../lib/db'
import { isElectron } from '../../lib/useDb'

export function AppLayout() {
  const theme = useUIStore((s) => s.theme)
  const { activeCompanyId, setCompanies, setActive } = useCompanyStore()

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : '')
  }, [theme])

  useEffect(() => {
    if (!isElectron) return
    companyDb.list().then(rows => {
      // SQLite is authoritative — sync to store. A fresh install has no companies and stays blank
      // until the user adds one (no demo data is ever seeded).
      setCompanies(rows)
      if (rows.length > 0 && (!activeCompanyId || !rows.find(r => r.id === activeCompanyId))) {
        setActive(rows[0].id)
      } else if (rows.length === 0 && activeCompanyId) {
        setActive(null)
      }
    })
    // Runs once on mount: it syncs the store from SQLite. Re-running when the active company changes would only refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div style={{ display: 'flex', height: '100vh', background: 'var(--page-bg)', overflow: 'hidden' }}>
      <Sidebar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Topbar />
        <WebNotice />
        <main style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
          <Outlet />
        </main>
      </div>
      <TourOffer />
    </div>
  )
}
