import { useEffect, useState } from 'react'
import { Send, Paperclip, CheckCircle2, AlertCircle, X, Plus } from 'lucide-react'
import { useEmailStore } from './emailStore'
import { reportDb, emailDb, type ReportHistoryRow } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'

const REPORT_TYPE_LABEL: Record<string, { id: string; en: string }> = {
  PROFIT_LOSS:   { id: 'Laba Rugi',       en: 'Profit & Loss' },
  BALANCE_SHEET: { id: 'Neraca',          en: 'Balance Sheet' },
  CASH_FLOW:     { id: 'Arus Kas',        en: 'Cash Flow' },
  TRIAL_BALANCE: { id: 'Trial Balance',   en: 'Trial Balance' },
  AGING:         { id: 'Aging Piutang',   en: 'Receivables Aging' },
  AGING_AP:      { id: 'Aging Hutang',    en: 'Payables Aging' },
  LEDGER:        { id: 'Buku Besar',      en: 'General Ledger' },
}

type SendStatus = 'idle' | 'sending' | 'sent' | 'error'

export function SendReport() {
  const { t } = useTranslation()
  const { configured, refresh } = useEmailStore()
  const { activeCompanyId } = useCompanyStore()

  const [to,          setTo]          = useState('')
  const [toList,      setToList]      = useState<string[]>([])
  const [cc,          setCc]          = useState('')
  const [subject,     setSubject]     = useState('Laporan Keuangan')
  const [body,        setBody]        = useState('Terlampir laporan keuangan periode terbaru.\n\nSalam,')
  const [history,     setHistory]     = useState<ReportHistoryRow[]>([])
  const [attachments, setAttachments] = useState<string[]>([]) // report_history ids
  const [status,      setStatus]      = useState<SendStatus>('idle')
  const [errors,      setErrors]      = useState<string[]>([])

  useEffect(() => {
    refresh()
    if (isElectron && activeCompanyId) {
      reportDb.listHistory(activeCompanyId).then(rows => setHistory(rows.filter(r => r.file_path)))
    }
  }, [activeCompanyId, refresh])

  const availableReports = history

  function addRecipient() {
    const email = to.trim()
    if (!email || toList.includes(email)) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setErrors([t('Format email tidak valid: ' + email, 'Invalid email format: ' + email)])
      return
    }
    setToList(prev => [...prev, email])
    setTo('')
    setErrors([])
  }

  function removeRecipient(email: string) {
    setToList(prev => prev.filter(e => e !== email))
  }

  function toggleAttachment(id: string) {
    setAttachments(prev =>
      prev.includes(id) ? prev.filter(f => f !== id) : [...prev, id]
    )
  }

  function validate(list: string[]): string[] {
    const errs: string[] = []
    if (!configured) errs.push(t('Konfigurasi SMTP belum diatur', 'SMTP is not configured yet'))
    if (list.length === 0) errs.push(t('Minimal satu penerima wajib diisi', 'At least one recipient is required'))
    if (!subject.trim()) errs.push(t('Subjek email wajib diisi', 'Email subject is required'))
    return errs
  }

  async function send() {
    let list = toList
    if (to.trim()) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) {
        setErrors([t('Format email tidak valid: ' + to.trim(), 'Invalid email format: ' + to.trim())])
        return
      }
      list = [...toList, to.trim()]
    }
    const errs = validate(list)
    if (errs.length > 0) { setErrors(errs); return }
    setErrors([])
    setStatus('sending')

    const selectedReports = history.filter(r => attachments.includes(r.id))
    const ccList = cc.trim() ? cc.split(',').map(s => s.trim()).filter(Boolean) : []

    try {
      const result = await emailDb.send({
        to: list,
        cc: ccList,
        subject: subject.trim(),
        body,
        attachmentPaths: selectedReports.map(r => r.file_path!),
        reportHistoryIds: selectedReports.map(r => r.id),
      })
      if (result.ok) {
        setStatus('sent')
        if (activeCompanyId) reportDb.listHistory(activeCompanyId).then(rows => setHistory(rows.filter(r => r.file_path)))
      } else {
        setStatus('error')
        setErrors([result.error ?? t('Gagal mengirim email', 'Failed to send email')])
      }
    } catch (err) {
      setStatus('error')
      setErrors([err instanceof Error ? err.message : String(err)])
    }
  }

  function reset() {
    setTo('')
    setToList([])
    setCc('')
    setSubject('Laporan Keuangan')
    setBody('Terlampir laporan keuangan periode terbaru.\n\nSalam,')
    setAttachments([])
    setStatus('idle')
    setErrors([])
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
    textTransform: 'uppercase', letterSpacing: '0.05em',
    display: 'block', marginBottom: 5,
  }

  if (status === 'sent') {
    return (
      <div style={{ padding: 48, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <CheckCircle2 size={56} color="var(--income)" />
        <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Email Terkirim!', 'Email Sent!')}</p>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center' }}>
          {t(`Laporan berhasil dikirim ke ${toList.join(', ') || to}.`, `Report successfully sent to ${toList.join(', ') || to}.`)}
          {attachments.length > 0 && ` ${t(`(${attachments.length} lampiran)`, `(${attachments.length} attachment(s))`)}`}
        </p>
        <button
          type="button"
          onClick={reset}
          style={{ padding: '8px 22px', borderRadius: 8, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', marginTop: 8 }}
        >
          {t('Kirim Email Lain', 'Send Another Email')}
        </button>
      </div>
    )
  }

  return (
    <div style={{ padding: 24, maxWidth: 680 }}>
      {!configured && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: 'var(--pending-bg)', border: '1px solid var(--pending)', borderRadius: 8, marginBottom: 20 }}>
          <AlertCircle size={14} color="var(--pending)" />
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--pending)' }}>
            {t('SMTP belum dikonfigurasi. Atur di tab Konfigurasi terlebih dahulu.', 'SMTP is not configured yet. Set it up in the Configuration tab first.')}
          </span>
        </div>
      )}

      {/* Recipients */}
      <div style={{ marginBottom: 16 }}>
        <label style={labelStyle}>{t('Kepada', 'To')} <span style={{ color: 'var(--expense)' }}>*</span></label>
        <div style={{ display: 'flex', gap: 6, marginBottom: toList.length > 0 ? 8 : 0 }}>
          <input
            style={{ ...inputStyle }}
            type="email"
            value={to}
            onChange={e => setTo(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addRecipient())}
            placeholder={t('email@contoh.com — Enter untuk tambah', 'email@example.com — press Enter to add')}
          />
          <button
            type="button"
            onClick={addRecipient}
            style={{ padding: '7px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          >
            <Plus size={14} />
          </button>
        </div>
        {toList.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {toList.map(email => (
              <span
                key={email}
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 14, background: 'var(--brand-light)', border: '1px solid var(--brand)', fontSize: 12, fontWeight: 600, color: 'var(--brand)' }}
              >
                {email}
                <X size={11} style={{ cursor: 'pointer' }} onClick={() => removeRecipient(email)} />
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ marginBottom: 16 }}>
        <label style={labelStyle}>CC</label>
        <input style={inputStyle} type="text" value={cc} onChange={e => setCc(e.target.value)} placeholder={t('cc1@contoh.com, cc2@contoh.com (opsional)', 'cc1@example.com, cc2@example.com (optional)')} />
      </div>

      <div style={{ marginBottom: 16 }}>
        <label style={labelStyle}>{t('Subjek', 'Subject')} <span style={{ color: 'var(--expense)' }}>*</span></label>
        <input style={inputStyle} value={subject} onChange={e => setSubject(e.target.value)} />
      </div>

      <div style={{ marginBottom: 20 }}>
        <label style={labelStyle}>{t('Pesan', 'Message')}</label>
        <textarea
          style={{ ...inputStyle, resize: 'vertical', minHeight: 110, fontFamily: 'inherit', lineHeight: 1.6 }}
          value={body}
          onChange={e => setBody(e.target.value)}
        />
      </div>

      {/* Attachments */}
      <div style={{ marginBottom: 20 }}>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Paperclip size={11} /> {t('Lampiran Laporan', 'Report Attachments')}
        </label>
        {availableReports.length === 0 ? (
          <p style={{ fontSize: 12, color: 'var(--text-hint)', margin: 0 }}>
            {t('Belum ada laporan yang pernah diekspor. Ekspor laporan terlebih dahulu dari tab Laporan atau Riwayat Laporan.', 'No reports have been exported yet. Export a report first from the Reports or Report History tab.')}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {availableReports.map(r => {
              const checked = attachments.includes(r.id)
              return (
                <label
                  key={r.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, border: `1px solid ${checked ? 'var(--brand)' : 'var(--border)'}`, background: checked ? 'var(--brand-light)' : 'var(--card-bg)', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAttachment(r.id)}
                    style={{ width: 14, height: 14, cursor: 'pointer', accentColor: 'var(--brand)' }}
                  />
                  <span style={{ flex: 1, fontSize: 12, fontFamily: 'monospace', color: checked ? 'var(--brand)' : 'var(--text-secondary)' }}>{r.file_name}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-hint)' }}>
                    {REPORT_TYPE_LABEL[r.report_type] ? t(REPORT_TYPE_LABEL[r.report_type].id, REPORT_TYPE_LABEL[r.report_type].en) : r.report_type} · {r.period_label}
                  </span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {errors.length > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--expense-bg)', border: '1px solid var(--expense)', borderRadius: 8, marginBottom: 16 }}>
          {errors.map((e, i) => <p key={i} style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--expense)' }}>{e}</p>)}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={send}
          disabled={status === 'sending'}
          style={{
            display: 'flex', alignItems: 'center', gap: 7,
            padding: '9px 24px', borderRadius: 8, border: 'none',
            background: 'var(--brand)', color: '#fff',
            fontSize: 13, fontWeight: 700,
            cursor: status === 'sending' ? 'not-allowed' : 'pointer',
            opacity: status === 'sending' ? 0.7 : 1,
          }}
        >
          <Send size={14} />
          {status === 'sending' ? t('Mengirim…', 'Sending…') : t('Kirim Email', 'Send Email')}
        </button>
      </div>
    </div>
  )
}
