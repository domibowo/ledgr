import { useEffect, useState } from 'react'
import { PlusCircle, Lock, Unlock, Trash2, X } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { periodDb, type Period } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { formatDate } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'

function StatusBadge({ isClosed }: { isClosed: number }) {
  const { t } = useTranslation()
  return (
    <span style={{
      padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700,
      background: isClosed ? 'var(--expense-bg)' : 'var(--income-bg)',
      color: isClosed ? 'var(--expense)' : 'var(--income)',
    }}>
      {isClosed ? t('Ditutup', 'Closed') : t('Terbuka', 'Open')}
    </span>
  )
}

export function Periods() {
  const { t } = useTranslation()
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const company = activeCompany()
  const [periods, setPeriods] = useState<Period[]>([])
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  function load() {
    if (!isElectron || !activeCompanyId) { setLoading(false); return }
    setLoading(true)
    periodDb.list(activeCompanyId).then(rows => { setPeriods(rows); setLoading(false) })
  }

  useEffect(load, [activeCompanyId])

  async function handleCreate() {
    if (!activeCompanyId || !name.trim() || !startDate || !endDate) return
    setFormError(null)
    try {
      await periodDb.create({ company_id: activeCompanyId, name: name.trim(), start_date: startDate, end_date: endDate })
      setFormOpen(false)
      setName(''); setStartDate(''); setEndDate('')
      load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleClose(id: string) {
    if (!confirm(t(
      'Tutup periode ini? Semua entri jurnal bertanggal dalam rentang ini tidak bisa lagi diubah, dihapus, di-post, atau di-unpost sampai periode dibuka kembali.',
      'Close this period? All journal entries dated within this range can no longer be edited, deleted, posted, or unposted until the period is reopened.'
    ))) return
    setBusyId(id)
    try {
      await periodDb.close(id)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleReopen(id: string) {
    if (!confirm(t(
      'Buka kembali periode ini? Entri jurnal dalam rentang ini akan bisa diubah lagi.',
      'Reopen this period? Journal entries within this range will be editable again.'
    ))) return
    setBusyId(id)
    try {
      await periodDb.reopen(id)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm(t('Hapus periode ini?', 'Delete this period?'))) return
    setBusyId(id)
    try {
      await periodDb.delete(id)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6,
    background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13,
    outline: 'none', width: '100%', boxSizing: 'border-box',
  }
  const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }
  const thStyle: React.CSSProperties = {
    padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)',
  }
  const tdStyle: React.CSSProperties = { padding: '12px 14px', fontSize: 13, color: 'var(--text-primary)', verticalAlign: 'middle' }
  const iconBtnStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28,
    border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-secondary)', cursor: 'pointer',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Tutup Buku', 'Period Close')}<InfoTip id="page.periods" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        {t('Kunci periode akuntansi agar entri jurnal di dalamnya tidak bisa lagi diubah, dihapus, atau diposting ulang', 'Lock accounting periods so journal entries within them can no longer be edited, deleted, or reposted')}
        {company ? ` — ${company.name}` : ''}
        <InfoTip id="periods.close" />
      </p>

      {!activeCompanyId ? (
        <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>{t('Pilih perusahaan terlebih dahulu.', 'Please select a company first.')}</p>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <button
              type="button"
              onClick={() => { setFormOpen(true); setFormError(null) }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <PlusCircle size={15} />
              {t('Buat Periode Baru', 'New Period')}
            </button>
          </div>

          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>{t('Nama Periode', 'Period Name')}</th>
                  <th style={thStyle}>{t('Mulai', 'Start')}</th>
                  <th style={thStyle}>{t('Selesai', 'End')}</th>
                  <th style={thStyle}>{t('Status', 'Status')}</th>
                  <th style={{ ...thStyle, textAlign: 'center' }}>{t('Aksi', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Memuat…', 'Loading…')}</td></tr>
                ) : periods.length === 0 ? (
                  <tr><td colSpan={5} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Belum ada periode dibuat.', 'No periods created yet.')}</td></tr>
                ) : (
                  periods.map(p => (
                    <tr key={p.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{p.name}</td>
                      <td style={tdStyle}>{formatDate(p.start_date)}</td>
                      <td style={tdStyle}>{formatDate(p.end_date)}</td>
                      <td style={tdStyle}><StatusBadge isClosed={p.is_closed} /></td>
                      <td style={{ ...tdStyle, textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          {p.is_closed ? (
                            <button type="button" onClick={() => handleReopen(p.id)} disabled={busyId === p.id} title={t('Buka kembali', 'Reopen')} style={{ ...iconBtnStyle, color: 'var(--pending)', borderColor: 'var(--pending)' }}>
                              <Unlock size={13} />
                            </button>
                          ) : (
                            <>
                              <button type="button" onClick={() => handleClose(p.id)} disabled={busyId === p.id} title={t('Tutup periode', 'Close period')} style={{ ...iconBtnStyle, color: 'var(--expense)', borderColor: 'var(--expense)' }}>
                                <Lock size={13} />
                              </button>
                              <button type="button" onClick={() => handleDelete(p.id)} disabled={busyId === p.id} title={t('Hapus periode', 'Delete period')} style={iconBtnStyle}>
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {formOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) setFormOpen(false) }}>
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 420, padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Buat Periode Baru', 'New Period')}</h2>
              <button type="button" onClick={() => setFormOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}>
                <X size={18} />
              </button>
            </div>
            <div>
              <label style={labelStyle}>{t('Nama Periode *', 'Period Name *')}</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('Januari 2026', 'January 2026')} style={inputStyle} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={labelStyle}>{t('Tanggal Mulai *', 'Start Date *')}</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>{t('Tanggal Selesai *', 'End Date *')}</label>
                <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} style={inputStyle} />
              </div>
            </div>
            {formError && (
              <div style={{ fontSize: 12, color: 'var(--expense)', padding: '8px 10px', background: 'var(--expense-bg)', borderRadius: 6 }}>{formError}</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" onClick={() => setFormOpen(false)} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                {t('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={handleCreate}
                disabled={!name.trim() || !startDate || !endDate}
                style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                {t('Simpan', 'Save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
