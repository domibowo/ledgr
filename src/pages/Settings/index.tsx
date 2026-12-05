import { useState } from 'react'
import {
  Globe, Moon, Sun,
  Building2, Trash2, RotateCcw, Info,
  ChevronRight, CheckCircle2,
  PanelLeftClose, PanelLeftOpen,
  Download, Upload, AlertTriangle, FlaskConical,
} from 'lucide-react'
import { useUIStore } from '../../store/ui.store'
import { useCompanyStore } from '../../store/company.store'
import { useNavigate } from 'react-router-dom'
import { emailDb, backupDb, companyDb, demoDb, type DemoSummary } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { isElectron, isWebEdition } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'
import type { GuideId } from '../../guide/content'

function SectionHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div style={{ marginBottom: 10, marginTop: 8 }}>
      <h2 style={{ margin: 0, fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
        {title}
      </h2>
      {description && <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-hint)' }}>{description}</p>}
    </div>
  )
}

function SettingRow({
  icon, label, description, tip, children,
}: {
  icon: React.ReactNode
  label: string
  tip?: GuideId
  description?: string
  children: React.ReactNode
}) {
  return (
    <div style={{
      background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10,
      padding: '13px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16,
    }}>
      <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
        <div style={{
          width: 32, height: 32, borderRadius: 7,
          background: 'var(--page-bg)', border: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          {icon}
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{label}{tip && <InfoTip id={tip} />}</div>
          {description && <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{description}</div>}
        </div>
      </div>
      <div style={{ flexShrink: 0 }}>{children}</div>
    </div>
  )
}

function SegmentedControl<T extends string>({
  value, options, onChange,
}: {
  value: T
  options: { key: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div style={{ display: 'flex', background: 'var(--page-bg)', borderRadius: 7, padding: 3, border: '1px solid var(--border)' }}>
      {options.map(o => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          style={{
            background: value === o.key ? 'var(--brand)' : 'transparent',
            color: value === o.key ? '#fff' : 'var(--text-secondary)',
            border: 'none', borderRadius: 5, padding: '5px 13px',
            cursor: 'pointer', fontSize: 12, fontWeight: 700,
            transition: 'all 0.15s', whiteSpace: 'nowrap',
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Settings() {
  const { t } = useTranslation()
  const { theme, toggleTheme, language, setLanguage, sidebarCollapsed, toggleSidebar } = useUIStore()
  const { companies, activeCompanyId } = useCompanyStore()
  const navigate = useNavigate()

  const [clearDone,  setClearDone]  = useState(false)
  const [resetModal, setResetModal] = useState(false)

  const [backupBusy, setBackupBusy] = useState(false)
  const [backupMessage, setBackupMessage] = useState<string | null>(null)
  const [restoreModal, setRestoreModal] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)

  const [demoBusy, setDemoBusy] = useState(false)
  const [demoResult, setDemoResult] = useState<DemoSummary | null>(null)
  const [demoError, setDemoError] = useState<string | null>(null)

  const activeCompany = companies.find(c => c.id === activeCompanyId)

  async function handleCreateDemo() {
    if (!confirm(t(
      'Buat perusahaan contoh "PT Nusantara Digital Solusi (Contoh)" dengan data lengkap Januari–November 2026? Perusahaan lain tidak diubah, dan perusahaan contoh bisa dihapus kapan saja lewat menu Perusahaan.',
      'Create the sample company "PT Nusantara Digital Solusi (Contoh)" with full January–November 2026 data? Your other companies are not changed, and the sample can be deleted at any time from the Companies page.',
    ))) return
    setDemoBusy(true); setDemoError(null); setDemoResult(null)
    try {
      const res = await demoDb.seed()
      const rows = await companyDb.list()
      useCompanyStore.getState().setCompanies(rows)
      useCompanyStore.getState().setActive(res.companyId)
      setDemoResult(res)
    } catch (err) {
      setDemoError(ipcErrorMessage(err))
    } finally {
      setDemoBusy(false)
    }
  }

  async function clearCache() {
    if (isElectron) await emailDb.clearConfig()
    setClearDone(true)
    setTimeout(() => setClearDone(false), 2500)
  }

  async function resetAll() {
    if (isElectron) await emailDb.clearConfig()
    localStorage.clear()
    window.location.reload()
  }

  async function handleBackupExport() {
    setBackupBusy(true)
    setBackupMessage(null)
    const res = await backupDb.export()
    setBackupBusy(false)
    if (res.ok && res.filePath) {
      setBackupMessage(t(`Backup tersimpan di: ${res.filePath}`, `Backup saved at: ${res.filePath}`))
      setTimeout(() => setBackupMessage(null), 5000)
    }
  }

  async function handleBackupRestore() {
    setRestoring(true)
    setRestoreError(null)
    const res = await backupDb.restore()
    // On success the app relaunches from the main process — this line is
    // only reached on cancel or validation failure.
    if (!res.ok) {
      setRestoring(false)
      if (res.error) setRestoreError(res.error)
      else setRestoreModal(false)
    }
  }

  const btnBase: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 6,
    padding: '5px 13px', borderRadius: 7, border: '1px solid var(--border)',
    background: 'var(--card-bg)', color: 'var(--text-secondary)',
    fontSize: 12, fontWeight: 600, cursor: 'pointer',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Pengaturan', 'Settings')}<InfoTip id="page.settings" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 28px 0' }}>{t('Preferensi tampilan, perusahaan, dan data', 'Display, company, and data preferences')}</p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 540 }}>

        {/* ── Tampilan ── */}
        <SectionHeader title={t('Tampilan', 'Display')} />

        <SettingRow
          icon={theme === 'light'
            ? <Sun size={15} color="var(--pending)" />
            : <Moon size={15} color="var(--brand)" />}
          label={t('Tema', 'Theme')}
          description={theme === 'light' ? t('Mode Terang aktif', 'Light Mode active') : t('Mode Gelap aktif', 'Dark Mode active')}
        >
          <SegmentedControl
            value={theme}
            options={[
              { key: 'light', label: t('☀ Terang', '☀ Light') },
              { key: 'dark',  label: t('🌙 Gelap', '🌙 Dark')  },
            ]}
            onChange={(v) => { if (v !== theme) toggleTheme() }}
          />
        </SettingRow>

        <SettingRow
          icon={<Globe size={15} color="var(--brand)" />}
          label={t('Bahasa', 'Language')}
          description={t('Bahasa antarmuka aplikasi', 'Application interface language')}
        >
          <SegmentedControl
            value={language}
            options={[
              { key: 'id', label: '🇮🇩 ID' },
              { key: 'en', label: '🇺🇸 EN' },
            ]}
            onChange={setLanguage}
          />
        </SettingRow>

        <SettingRow
          icon={sidebarCollapsed
            ? <PanelLeftOpen  size={15} color="var(--brand)" />
            : <PanelLeftClose size={15} color="var(--brand)" />}
          label={t('Sidebar', 'Sidebar')}
          description={sidebarCollapsed ? t('Sidebar sedang diciutkan', 'Sidebar is currently collapsed') : t('Sidebar sedang terbuka', 'Sidebar is currently open')}
        >
          <button type="button" onClick={toggleSidebar} style={btnBase}>
            {sidebarCollapsed
              ? <><PanelLeftOpen  size={12} /> {t('Tampilkan', 'Show')}</>
              : <><PanelLeftClose size={12} /> {t('Ciutkan', 'Collapse')}</>}
          </button>
        </SettingRow>

        {/* ── Perusahaan ── */}
        <div style={{ marginTop: 12 }}>
          <SectionHeader title={t('Perusahaan', 'Company')} description={t('Perusahaan aktif saat ini', 'Currently active company')} />
        </div>

        <SettingRow
          icon={<Building2 size={15} color="var(--brand)" />}
          label={activeCompany?.name ?? t('Belum ada perusahaan', 'No companies yet')}
          description={activeCompany
            ? t(`${activeCompany.currency ?? 'IDR'} · ${companies.length} perusahaan terdaftar`, `${activeCompany.currency ?? 'IDR'} · ${companies.length} companies registered`)
            : t('Tambah perusahaan untuk memulai', 'Add a company to get started')}
        >
          <button
            type="button"
            onClick={() => navigate('/companies')}
            style={{ ...btnBase, color: 'var(--brand)', borderColor: 'var(--brand)' }}
          >
            {t('Kelola', 'Manage')} <ChevronRight size={12} />
          </button>
        </SettingRow>

        {/* ── Data contoh ── */}
        <div style={{ marginTop: 12 }}>
          <SectionHeader title={t('Data Contoh', 'Sample Data')} description={t('Coba semua fitur dengan data yang realistis', 'Try every feature with realistic data')} />
        </div>

        <SettingRow
          icon={<FlaskConical size={15} color="var(--brand)" />}
          label={t('Buat Perusahaan Contoh', 'Create Sample Company')}
          tip="settings.demo"
          description={t(
            'PT Nusantara Digital Solusi (konsultan & software, Jan–Nov 2026): jurnal, piutang/utang, PPh 23, jurnal berulang, aset tetap, anggaran, dan rekening koran',
            'PT Nusantara Digital Solusi (IT consulting & software, Jan–Nov 2026): journals, receivables/payables, PPh 23, recurring journals, fixed assets, budget and bank statement',
          )}
        >
          <button type="button" onClick={handleCreateDemo} disabled={!isElectron || demoBusy} style={{ ...btnBase, color: 'var(--brand)', borderColor: 'var(--brand)', opacity: demoBusy ? 0.6 : 1 }}>
            <FlaskConical size={12} /> {demoBusy ? t('Membuat…', 'Creating…') : t('Buat', 'Create')}
          </button>
        </SettingRow>

        {demoError && (
          <div role="alert" style={{ fontSize: 11.5, color: 'var(--expense)', padding: '0 2px' }}>{demoError}</div>
        )}
        {demoResult && (
          <div role="status" style={{ fontSize: 11.5, color: 'var(--income)', padding: '0 2px' }}>
            ✓ {t(
              `Perusahaan contoh dibuat dan diaktifkan: ${demoResult.entries} jurnal, ${demoResult.parties} pelanggan/pemasok, ${demoResult.settlements} pelunasan, ${demoResult.recurringTemplates} jurnal berulang, ${demoResult.assets} aset tetap.`,
              `Sample company created and activated: ${demoResult.entries} journals, ${demoResult.parties} customers/vendors, ${demoResult.settlements} settlements, ${demoResult.recurringTemplates} recurring journals, ${demoResult.assets} fixed assets.`,
            )}{' '}
            <button type="button" onClick={() => navigate('/')} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', fontSize: 11.5, padding: 0 }}>
              {t('Buka Dashboard', 'Open Dashboard')}
            </button>
          </div>
        )}

        {/* ── Data ── */}
        <div style={{ marginTop: 12 }}>
          <SectionHeader title={t('Data & Cache', 'Data & Cache')} description={t('Kelola data lokal yang tersimpan di browser', 'Manage local data stored in the browser')} />
        </div>

        <SettingRow
          icon={<Trash2 size={15} color="var(--pending)" />}
          label={t('Hapus Cache Email', 'Clear Email Cache')}
          description={t('Menghapus konfigurasi SMTP yang tersimpan', 'Deletes the saved SMTP configuration')}
        >
          <button type="button" onClick={clearCache} style={btnBase}>
            {clearDone
              ? <><CheckCircle2 size={12} color="var(--income)" /> {t('Terhapus', 'Cleared')}</>
              : <><Trash2 size={12} /> {t('Hapus', 'Clear')}</>}
          </button>
        </SettingRow>

        <SettingRow
          icon={<RotateCcw size={15} color="var(--expense)" />}
          label={t('Reset Preferensi', 'Reset Preferences')}
          description={t('Hapus konfigurasi email & preferensi tampilan, muat ulang aplikasi (data perusahaan & jurnal tidak terpengaruh)', 'Clear email configuration & display preferences, reload the app (company & journal data are not affected)')}
        >
          <button
            type="button"
            onClick={() => setResetModal(true)}
            style={{ ...btnBase, color: 'var(--expense)', borderColor: 'var(--expense)' }}
          >
            <RotateCcw size={12} /> {t('Reset', 'Reset')}
          </button>
        </SettingRow>

        {/* ── Backup & Restore ── */}
        <div style={{ marginTop: 12 }}>
          <SectionHeader title={t('Backup & Restore', 'Backup & Restore')} description={t('Cadangkan atau pulihkan seluruh data perusahaan, akun, dan jurnal', 'Back up or restore all company, account, and journal data')} />
        </div>

        <SettingRow
          icon={<Download size={15} color="var(--brand)" />}
          label={t('Buat Backup', 'Create Backup')}
          tip="settings.backup"
          description={t('Simpan salinan lengkap database ke file .db', 'Save a complete copy of the database to a .db file')}
        >
          <button type="button" onClick={handleBackupExport} disabled={backupBusy} style={{ ...btnBase, opacity: backupBusy ? 0.6 : 1 }}>
            <Download size={12} /> {backupBusy ? t('Menyimpan...', 'Saving...') : t('Backup', 'Backup')}
          </button>
        </SettingRow>

        {backupMessage && (
          <div style={{ fontSize: 11.5, color: 'var(--income)', padding: '0 2px' }}>
            ✓ {backupMessage}
          </div>
        )}

        <SettingRow
          icon={<Upload size={15} color="var(--pending)" />}
          label={t('Pulihkan dari Backup', 'Restore from Backup')}
          description={t('Timpa data saat ini dengan file backup — aplikasi akan restart', 'Overwrite current data with a backup file — the app will restart')}
        >
          <button
            type="button"
            onClick={() => { setRestoreError(null); setRestoreModal(true) }}
            style={{ ...btnBase, color: 'var(--pending)', borderColor: 'var(--pending)' }}
          >
            <Upload size={12} /> {t('Pulihkan', 'Restore')}
          </button>
        </SettingRow>

        {/* ── Tentang ── */}
        <div style={{ marginTop: 12 }}>
          <SectionHeader title={t('Tentang', 'About')} />
        </div>

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          {([
            { label: t('Aplikasi', 'Application'),    value: 'Ledgr' },
            { label: t('Versi', 'Version'),       value: '0.1.0-alpha' },
            { label: t('Platform', 'Platform'),    value: isWebEdition ? 'Web (SQLite WebAssembly) + React' : 'Electron + Vite + React' },
            { label: t('Dibuat oleh', 'Made by'), value: 'Dominikus Aditya' },
          ] as const).map((row, i, arr) => (
            <div
              key={row.label}
              style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '11px 16px',
                borderBottom: i < arr.length - 1 ? '1px solid var(--border)' : 'none',
              }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{row.label}</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{row.value}</span>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 2px' }}>
          <Info size={11} color="var(--text-hint)" />
          <span style={{ fontSize: 11, color: 'var(--text-hint)' }}>
            {t('Data perusahaan & jurnal disimpan secara lokal di SQLite. Buat backup berkala agar data tidak hilang.', 'Company & journal data is stored locally in SQLite. Back up regularly so data is not lost.')}
          </span>
        </div>

      </div>

      {/* Reset confirmation modal */}
      {resetModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
          onClick={() => setResetModal(false)}
        >
          <div
            style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, padding: 28, maxWidth: 380, width: '90%' }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <RotateCcw size={20} color="var(--expense)" />
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Reset Preferensi?', 'Reset Preferences?')}</h2>
            </div>
            <p style={{ margin: '0 0 20px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {t('Konfigurasi email dan preferensi tampilan (tema, bahasa) akan', 'Email configuration and display preferences (theme, language) will be')}{' '}
              <strong style={{ color: 'var(--expense)' }}>{t('dihapus', 'deleted')}</strong> {t('dan aplikasi akan dimuat ulang.', 'and the app will reload.')}
              {' '}{t('Data perusahaan dan jurnal', 'Company and journal data')} <strong>{t('tidak', 'is not')}</strong> {t('terpengaruh.', 'affected.')}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setResetModal(false)}
                style={{ padding: '7px 18px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                {t('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={resetAll}
                style={{ padding: '7px 18px', borderRadius: 7, border: 'none', background: 'var(--expense)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                {t('Ya, Reset', 'Yes, Reset')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore confirmation modal */}
      {restoreModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
          onClick={() => { if (!restoring) setRestoreModal(false) }}
        >
          <div
            style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, padding: 28, maxWidth: 400, width: '90%' }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <AlertTriangle size={20} color="var(--pending)" />
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Pulihkan dari Backup?', 'Restore from Backup?')}</h2>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {t('Anda akan memilih file backup (.db). Seluruh data saat ini —', 'You will select a backup file (.db). All current data —')}{' '}
              <strong style={{ color: 'var(--expense)' }}>{t('perusahaan, akun, dan jurnal', 'companies, accounts, and journal')}</strong> — {t('akan', 'will be')}{' '}
              <strong style={{ color: 'var(--expense)' }}>{t('ditimpa', 'overwritten')}</strong> {t('oleh isi file backup tersebut, lalu aplikasi akan restart.', 'by the contents of that backup file, then the app will restart.')}
              {' '}{t('Data saat ini otomatis dicadangkan terlebih dahulu sebagai jaring pengaman.', 'Current data is automatically backed up first as a safety net.')}
            </p>
            {restoreError && (
              <div style={{ fontSize: 12, color: 'var(--expense)', marginBottom: 14, padding: '8px 10px', background: 'var(--expense-bg)', borderRadius: 6 }}>
                {restoreError}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setRestoreModal(false)}
                disabled={restoring}
                style={{ padding: '7px 18px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                {t('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={handleBackupRestore}
                disabled={restoring}
                style={{ padding: '7px 18px', borderRadius: 7, border: 'none', background: 'var(--pending)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: restoring ? 0.6 : 1 }}
              >
                {restoring ? t('Memulihkan...', 'Restoring...') : t('Pilih File & Pulihkan', 'Select File & Restore')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
