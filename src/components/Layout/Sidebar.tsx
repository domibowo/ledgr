import { NavLink } from 'react-router-dom'
import { useUIStore } from '../../store/ui.store'
import { useTranslation } from '../../lib/i18n'
import {
  LayoutDashboard,
  BookOpen,
  FileText,
  Lock,
  BarChart2,
  History,
  Building2,
  Upload,
  Mail,
  Settings,
  ChevronLeft,
  ChevronRight,
  Landmark,
  PiggyBank,
  ArrowLeftRight,
  Users,
  Repeat,
  Percent,
  Wallet,
  Package,
  Receipt,
} from 'lucide-react'

const NAV = [
  { to: '/',               icon: LayoutDashboard, label: 'Dashboard',          labelEn: 'Dashboard' },
  { to: '/journal',        icon: BookOpen,         label: 'Jurnal',             labelEn: 'Journal' },
  { to: '/recurring',      icon: Repeat,           label: 'Jurnal Berulang',     labelEn: 'Recurring Journals' },
  { to: '/ledger',         icon: FileText,         label: 'Buku Besar',         labelEn: 'Ledger' },
  { to: '/parties',        icon: Users,            label: 'Pelanggan & Pemasok', labelEn: 'Customers & Vendors' },
  { to: '/sales',          icon: Receipt,          label: 'Penjualan',           labelEn: 'Sales' },
  { to: '/inventory',      icon: Package,          label: 'Persediaan',          labelEn: 'Inventory' },
  { to: '/tax',            icon: Percent,          label: 'Pajak (PPh)',         labelEn: 'Income Tax (PPh)', beta: true },
  { to: '/payroll',        icon: Wallet,           label: 'Penggajian (PPh 21)', labelEn: 'Payroll (PPh 21)', beta: true },
  { to: '/periods',        icon: Lock,             label: 'Tutup Buku',         labelEn: 'Period Close' },
  { to: '/fixed-assets',   icon: Landmark,         label: 'Aset Tetap',         labelEn: 'Fixed Assets' },
  { to: '/budget',         icon: PiggyBank,        label: 'Anggaran',           labelEn: 'Budget' },
  { to: '/bank-reconciliation', icon: ArrowLeftRight, label: 'Rekonsiliasi Bank', labelEn: 'Bank Reconciliation' },
  { to: '/reports',        icon: BarChart2,        label: 'Laporan',            labelEn: 'Reports' },
  { to: '/report-history', icon: History,          label: 'Riwayat Laporan',    labelEn: 'Report History' },
  { to: '/companies',      icon: Building2,        label: 'Perusahaan',         labelEn: 'Companies' },
  { to: '/import',         icon: Upload,           label: 'Import Excel',       labelEn: 'Import Excel' },
  { to: '/email',          icon: Mail,             label: 'Email',              labelEn: 'Email' },
  { to: '/settings',       icon: Settings,         label: 'Pengaturan',         labelEn: 'Settings' },
]

export function Sidebar() {
  const { sidebarCollapsed, toggleSidebar } = useUIStore()
  const { t } = useTranslation()

  return (
    <aside
      data-guide="sidebar"
      style={{
        width: sidebarCollapsed ? 64 : 220,
        background: 'var(--sidebar-bg)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        transition: 'width 0.2s ease',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      {/* Logo area */}
      <div style={{
        height: 56,
        display: 'flex',
        alignItems: 'center',
        justifyContent: sidebarCollapsed ? 'center' : 'space-between',
        padding: sidebarCollapsed ? 0 : '0 16px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
      }}>
        {!sidebarCollapsed && (
          <span style={{ fontWeight: 800, fontSize: 18, color: 'var(--brand)', letterSpacing: '-0.5px' }}>
            Ledgr
          </span>
        )}
        <button
          onClick={toggleSidebar}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--text-secondary)',
            padding: 4,
            borderRadius: 6,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {sidebarCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>

      {/* Nav items */}
      <nav style={{ flex: 1, padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {NAV.map(({ to, icon: Icon, label, labelEn, beta }) => (
          <NavLink
            key={to}
            to={to}
            data-guide={`nav-${to === '/' ? 'dashboard' : to.slice(1)}`}
            end={to === '/'}
            style={({ isActive }) => ({
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: sidebarCollapsed ? '9px 0' : '9px 12px',
              justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
              borderRadius: 7,
              textDecoration: 'none',
              fontSize: 13.5,
              fontWeight: isActive ? 600 : 400,
              background: isActive ? 'var(--brand-light)' : 'transparent',
              color: isActive ? 'var(--brand)' : 'var(--text-secondary)',
              transition: 'all 0.15s',
            })}
          >
            {({ isActive }) => (
              <>
                <Icon size={17} strokeWidth={isActive ? 2.2 : 1.8} />
                {!sidebarCollapsed && (
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>
                    {t(label, labelEn)}
                  </span>
                )}
                {!sidebarCollapsed && beta && (
                  <span title={t('Modul beta: alat bantu, periksa hasilnya sebelum melapor', 'Beta module: an aid, check the results before filing')}
                    style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', padding: '1px 5px', borderRadius: 4, background: 'var(--pending-bg)', color: 'var(--pending)', border: '1px solid var(--pending)' }}>
                    BETA
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </aside>
  )
}
