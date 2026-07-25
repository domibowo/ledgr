import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, Eye, EyeOff, Settings2, Wifi } from 'lucide-react'
import { useEmailStore, PROVIDER_PRESETS } from './emailStore'
import { emailDb, type EmailProvider } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'

const PROVIDERS: { key: EmailProvider; label: string; logo: string }[] = [
  { key: 'gmail',   label: 'Gmail',   logo: 'G' },
  { key: 'outlook', label: 'Outlook', logo: 'O' },
  { key: 'yahoo',   label: 'Yahoo',   logo: 'Y' },
  { key: 'custom',  label: 'Custom SMTP', logo: '⚙' },
]

export function SmtpConfigPanel() {
  const { t } = useTranslation()
  const { refresh } = useEmailStore()

  const [provider,      setProviderState] = useState<EmailProvider>('gmail')
  const [host,          setHost]          = useState(PROVIDER_PRESETS.gmail.host)
  const [port,          setPort]          = useState(PROVIDER_PRESETS.gmail.port)
  const [secure,        setSecure]        = useState<boolean>(PROVIDER_PRESETS.gmail.secure)
  const [user,          setUser]          = useState('')
  const [password,      setPassword]      = useState('')
  const [hasStoredPwd,  setHasStoredPwd]  = useState(false)
  const [fromName,      setFromName]      = useState('')
  const [fromEmail,     setFromEmail]     = useState('')
  const [showPwd,       setShowPwd]       = useState(false)
  const [testStatus,    setTestStatus]    = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle')
  const [testError,     setTestError]     = useState('')
  const [saving,        setSaving]        = useState(false)
  const [saved,         setSaved]         = useState(false)
  const [errors,        setErrors]        = useState<string[]>([])
  // Host/Port/SSL are auto-filled and read-only for known providers — most users never
  // need to see them. Only expand by default when a custom SMTP server needs them set manually.
  const [advancedOpen,  setAdvancedOpen]  = useState(false)

  useEffect(() => {
    if (!isElectron) return
    emailDb.getConfig().then(cfg => {
      if (!cfg) return
      setProviderState(cfg.provider)
      setHost(cfg.host)
      setPort(cfg.port)
      setSecure(cfg.secure)
      setUser(cfg.user)
      setFromName(cfg.from_name)
      setFromEmail(cfg.from_email)
      setHasStoredPwd(cfg.hasPassword)
      if (cfg.provider === 'custom') setAdvancedOpen(true)
    })
  }, [])

  function selectProvider(p: EmailProvider) {
    setProviderState(p)
    const preset = PROVIDER_PRESETS[p]
    setHost(preset.host)
    setPort(preset.port)
    setSecure(preset.secure)
    setTestStatus('idle')
    setSaved(false)
    if (p === 'custom') setAdvancedOpen(true)
  }

  function validate(): string[] {
    const errs: string[] = []
    if (!host)      errs.push(t('Host SMTP wajib diisi', 'SMTP Host is required'))
    if (!user)      errs.push(t('Username / email wajib diisi', 'Username / email is required'))
    if (!password && !hasStoredPwd) errs.push(t('Password / App Password wajib diisi', 'Password / App Password is required'))
    if (!fromEmail) errs.push(t('Email pengirim wajib diisi', 'Sender email is required'))
    return errs
  }

  function currentConfig() {
    return { provider, host, port, secure, user, password, from_name: fromName, from_email: fromEmail }
  }

  async function save() {
    const errs = validate()
    if (errs.length > 0) { setErrors(errs); return }
    setErrors([])
    setSaving(true)
    try {
      await emailDb.saveConfig(currentConfig())
      setHasStoredPwd(true)
      setPassword('')
      setSaved(true)
      await refresh()
      setTimeout(() => setSaved(false), 2500)
    } catch (err) {
      setErrors([err instanceof Error ? err.message : String(err)])
    } finally {
      setSaving(false)
    }
  }

  async function testConnection() {
    const errs = validate()
    if (errs.length > 0) { setErrors(errs); return }
    setErrors([])
    setTestStatus('testing')
    try {
      const result = await emailDb.testConnection(currentConfig())
      if (result.ok) {
        setTestStatus('ok')
      } else {
        setTestStatus('fail')
        setTestError(result.error ?? t('Koneksi gagal', 'Connection failed'))
      }
    } catch (err) {
      setTestStatus('fail')
      setTestError(err instanceof Error ? err.message : String(err))
    }
  }

  const inputStyle: React.CSSProperties = {
    padding: '7px 10px',
    border: '1px solid var(--border)',
    borderRadius: 6,
    background: 'var(--card-bg)',
    color: 'var(--text-primary)',
    fontSize: 13,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  }

  const labelStyle: React.CSSProperties = {
    fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5,
  }

  const fieldStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column' }

  return (
    <div style={{ padding: 24, maxWidth: 640 }}>
      {!isElectron && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: 'var(--expense-bg)', border: '1px solid var(--expense)', borderRadius: 8, marginBottom: 20 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--expense)' }}>
            {t('Konfigurasi SMTP hanya tersedia saat aplikasi berjalan di Electron.', 'SMTP configuration is only available when the app is running in Electron.')}
          </span>
        </div>
      )}

      <p style={{ margin: '0 0 20px', fontSize: 13, color: 'var(--text-secondary)' }}>
        {t('Konfigurasi SMTP untuk mengirim laporan via email. Gunakan App Password jika akun Anda mengaktifkan 2FA.', 'Configure SMTP to send reports via email. Use an App Password if your account has 2FA enabled.')}
        {' '}{t('Password disimpan terenkripsi (OS keychain) — tidak pernah dalam bentuk teks biasa.', 'The password is stored encrypted (OS keychain) — never in plain text.')}
      </p>

      {/* Provider selector */}
      <div style={{ marginBottom: 24 }}>
        <span style={labelStyle}>{t('Provider Email', 'Email Provider')}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {PROVIDERS.map(p => (
            <button
              key={p.key}
              type="button"
              onClick={() => selectProvider(p.key)}
              style={{
                flex: 1, padding: '10px 8px', borderRadius: 8, cursor: 'pointer',
                border: `2px solid ${provider === p.key ? 'var(--brand)' : 'var(--border)'}`,
                background: provider === p.key ? 'var(--brand-light)' : 'var(--card-bg)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
              }}
            >
              <span style={{ fontSize: 18, lineHeight: 1 }}>{p.logo}</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: provider === p.key ? 'var(--brand)' : 'var(--text-secondary)' }}>
                {p.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Primary fields — what most users actually need to fill in */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 20px', marginBottom: 16 }}>
        <div style={fieldStyle}>
          <label style={labelStyle}>{t('Username / Email Akun', 'Username / Account Email')} <span style={{ color: 'var(--expense)' }}>*</span></label>
          <input style={inputStyle} type="email" value={user} onChange={e => setUser(e.target.value)} placeholder="nama@gmail.com" autoComplete="off" />
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle}>{t('Password / App Password', 'Password / App Password')} {!hasStoredPwd && <span style={{ color: 'var(--expense)' }}>*</span>}</label>
          <div style={{ position: 'relative' }}>
            <input
              style={{ ...inputStyle, paddingRight: 36 }}
              type={showPwd ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder={hasStoredPwd ? t('Sudah tersimpan — kosongkan untuk tetap pakai ini', 'Already saved — leave blank to keep using this') : t('App Password 16 karakter', '16-character App Password')}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPwd(p => !p)}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex' }}
            >
              {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle}>{t('Nama Pengirim', 'Sender Name')}</label>
          <input style={inputStyle} value={fromName} onChange={e => setFromName(e.target.value)} placeholder="PT Maju Bersama" />
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle}>{t('Email Pengirim', 'Sender Email')} <span style={{ color: 'var(--expense)' }}>*</span></label>
          <input style={inputStyle} type="email" value={fromEmail} onChange={e => setFromEmail(e.target.value)} placeholder="laporan@perusahaan.com" />
        </div>
      </div>

      {/* Advanced/technical fields — auto-filled for known providers, collapsed by default */}
      <div style={{ border: '1px solid var(--border)', borderRadius: 8, marginBottom: 20, overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setAdvancedOpen(o => !o)}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 8,
            padding: '10px 14px', border: 'none', background: 'var(--page-bg)',
            cursor: 'pointer', textAlign: 'left',
          }}
        >
          {advancedOpen ? <ChevronDown size={14} color="var(--text-hint)" /> : <ChevronRight size={14} color="var(--text-hint)" />}
          <Settings2 size={13} color="var(--text-hint)" />
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>{t('Pengaturan Teknis SMTP', 'SMTP Technical Settings')}</span>
          <span style={{ fontSize: 11, color: 'var(--text-hint)' }}>
            {provider === 'custom' ? t('— wajib diisi untuk SMTP kustom', '— required for custom SMTP') : t('(host, port, SSL — otomatis dari provider)', '(host, port, SSL — automatic from provider)')}
          </span>
        </button>

        {advancedOpen && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 20px', padding: 16, borderTop: '1px solid var(--border)' }}>
            <div style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
              <label style={labelStyle}>{t('Host SMTP', 'SMTP Host')}</label>
              <input style={inputStyle} value={host} onChange={e => setHost(e.target.value)} placeholder="smtp.gmail.com" readOnly={provider !== 'custom'} />
            </div>

            <div style={fieldStyle}>
              <label style={labelStyle}>Port</label>
              <input style={inputStyle} type="number" value={port} onChange={e => setPort(parseInt(e.target.value))} readOnly={provider !== 'custom'} />
            </div>

            <div style={{ ...fieldStyle, justifyContent: 'flex-end', paddingBottom: 2 }}>
              <label style={{ ...labelStyle, marginBottom: 8 }}>SSL/TLS</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: provider === 'custom' ? 'pointer' : 'default' }}>
                <input
                  type="checkbox"
                  checked={secure}
                  onChange={e => setSecure(e.target.checked)}
                  disabled={provider !== 'custom'}
                  style={{ width: 15, height: 15, cursor: provider === 'custom' ? 'pointer' : 'default' }}
                />
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{t('Gunakan SSL/TLS (port 465)', 'Use SSL/TLS (port 465)')}</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Gmail hint */}
      {provider === 'gmail' && (
        <div style={{ padding: '10px 14px', background: 'var(--brand-light)', border: '1px solid var(--brand)', borderRadius: 8, marginBottom: 20, fontSize: 12, color: 'var(--brand)' }}>
          <strong>{t('Tips Gmail:', 'Gmail Tip:')}</strong> {t('Aktifkan 2-Step Verification, lalu buat App Password di', 'Enable 2-Step Verification, then create an App Password at')}{' '}
          <span style={{ fontFamily: 'monospace' }}>myaccount.google.com → Security → App passwords</span>.
          {' '}{t('Gunakan App Password (16 karakter) sebagai password di atas.', 'Use the App Password (16 characters) as the password above.')}
        </div>
      )}

      {errors.length > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--expense-bg)', border: '1px solid var(--expense)', borderRadius: 8, marginBottom: 16 }}>
          {errors.map((e, i) => <p key={i} style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--expense)' }}>{e}</p>)}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button
          type="button"
          onClick={testConnection}
          disabled={testStatus === 'testing' || !isElectron}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)',
            background: 'var(--card-bg)', color: 'var(--text-secondary)',
            fontSize: 13, fontWeight: 600, cursor: 'pointer', opacity: testStatus === 'testing' ? 0.7 : 1,
          }}
        >
          <Wifi size={13} />
          {testStatus === 'testing' ? t('Menguji…', 'Testing…') : t('Test Koneksi', 'Test Connection')}
        </button>

        {testStatus === 'ok' && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--income)' }}>
            <CheckCircle2 size={13} /> {t('Koneksi berhasil', 'Connection successful')}
          </span>
        )}
        {testStatus === 'fail' && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--expense)' }}>{t('Koneksi gagal', 'Connection failed')} — {testError}</span>
        )}

        <div style={{ flex: 1 }} />

        <button
          type="button"
          onClick={save}
          disabled={saving || !isElectron}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '8px 22px', borderRadius: 8, border: 'none',
            background: 'var(--brand)', color: '#fff',
            fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.7 : 1,
          }}
        >
          {saved ? <><CheckCircle2 size={13} /> {t('Tersimpan', 'Saved')}</> : saving ? t('Menyimpan…', 'Saving…') : t('Simpan Konfigurasi', 'Save Configuration')}
        </button>
      </div>
    </div>
  )
}
