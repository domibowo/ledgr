import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Download, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react'
import { updateDb, type UpdateStatus } from '../../lib/db'
import { isElectron, isWebEdition } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

export function UpdateChecker() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [appVersion, setAppVersion] = useState<string>('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isElectron) return
    updateDb.getAppVersion().then(setAppVersion).catch(() => {})
    const unsub = updateDb.onStatus(setStatus)
    return unsub
  }, [])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  if (!isElectron || isWebEdition) return null

  const checking = status?.state === 'checking'
  const hasBadge = status?.state === 'available' || status?.state === 'downloaded'

  function handleCheck() {
    updateDb.check()
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title={t('Cek pembaruan', 'Check for update')}
        style={{ ...btnStyle, position: 'relative' }}
      >
        <RefreshCw size={16} style={checking ? { animation: 'spin 1s linear infinite' } : undefined} />
        {hasBadge && (
          <span style={{
            position: 'absolute', top: 3, right: 3, width: 7, height: 7,
            borderRadius: '50%', background: 'var(--success, #2E8B57)',
            border: '1.5px solid var(--card-bg)',
          }} />
        )}
      </button>

      {open && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 6px)',
          right: 0,
          minWidth: 260,
          background: 'var(--card-bg)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
          zIndex: 50,
          padding: 14,
        }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
            {t('Pembaruan Aplikasi', 'App Update')}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-hint)', marginBottom: 10 }}>
            {t('Versi saat ini', 'Current version')}: v{appVersion || '...'}
          </div>

          {renderBody(status, t, handleCheck)}
        </div>
      )}

      <style>{'@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }'}</style>
    </div>
  )
}

function renderBody(status: UpdateStatus | null, t: (id: string, en: string) => string, onCheck: () => void) {
  if (!status) {
    return <ActionRow text={t('Belum pernah dicek.', 'Not checked yet.')} buttonLabel={t('Cek Sekarang', 'Check Now')} onClick={onCheck} />
  }

  switch (status.state) {
    case 'checking':
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
          <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} />
          {t('Memeriksa pembaruan...', 'Checking for updates...')}
        </div>
      )
    case 'not-available':
      return (
        <ActionRow
          icon={<CheckCircle2 size={14} color="var(--success, #2E8B57)" />}
          text={t('Sudah versi terbaru.', 'You are up to date.')}
          buttonLabel={t('Cek Lagi', 'Check Again')}
          onClick={onCheck}
        />
      )
    case 'available':
      return (
        <div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
            {t(`Versi ${status.version} tersedia. Unduh & install manual dari GitHub.`, `Version ${status.version} is available. Download & install manually from GitHub.`)}
          </div>
          <button type="button" onClick={() => updateDb.openReleasePage(status.releaseUrl)} style={primaryBtnStyle}>
            <ExternalLink size={13} />
            {t('Buka Halaman Unduhan', 'Open Download Page')}
          </button>
        </div>
      )
    case 'downloading':
      return (
        <div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
            {t('Mengunduh pembaruan...', 'Downloading update...')} {status.percent}%
          </div>
          <div style={{ height: 6, borderRadius: 3, background: 'var(--page-bg)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${status.percent}%`, background: 'var(--brand)', transition: 'width 0.2s' }} />
          </div>
        </div>
      )
    case 'downloaded':
      return (
        <div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
            {t(`Update v${status.version} siap dipasang. Restart aplikasi untuk melanjutkan.`, `Update v${status.version} is ready. Restart the app to continue.`)}
          </div>
          <button type="button" onClick={() => updateDb.install()} style={primaryBtnStyle}>
            <Download size={13} />
            {t('Restart & Pasang', 'Restart & Install')}
          </button>
        </div>
      )
    case 'error':
      return (
        <div>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 11.5, color: 'var(--danger, #C0392B)', marginBottom: 8 }}>
            <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{status.message}</span>
          </div>
          <button type="button" onClick={onCheck} style={secondaryBtnStyle}>
            {t('Coba Lagi', 'Try Again')}
          </button>
        </div>
      )
  }
}

function ActionRow({ icon, text, buttonLabel, onClick }: { icon?: React.ReactNode; text: string; buttonLabel: string; onClick: () => void }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
        {icon}
        <span>{text}</span>
      </div>
      <button type="button" onClick={onClick} style={secondaryBtnStyle}>{buttonLabel}</button>
    </div>
  )
}

const btnStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: 7,
  padding: '5px 10px',
  cursor: 'pointer',
  color: 'var(--text-secondary)',
  fontSize: 13,
}

const primaryBtnStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  width: '100%',
  justifyContent: 'center',
  background: 'var(--brand)',
  color: '#fff',
  border: 'none',
  borderRadius: 7,
  padding: '7px 10px',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 600,
}

const secondaryBtnStyle: React.CSSProperties = {
  width: '100%',
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: 7,
  padding: '6px 10px',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--text-secondary)',
}
