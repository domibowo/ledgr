import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Play } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { accountDb, partyDb, recurringDb, type RecurringGenerateResult, type RecurringTemplate } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { NoCompanyNotice } from '../../components/NoCompanyNotice'
import { ipcErrorMessage } from '../../lib/ipcError'
import type { Account } from '../../types/account.types'
import type { PartyWithBalance } from '../../types/party.types'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import { describeSchedule } from '../../../electron/recurrence'
import { RecurringForm } from './RecurringForm'
import { GenerateResult } from './GenerateResult'
import { InfoTip } from '../../components/InfoTip'

export function Recurring() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [templates, setTemplates] = useState<RecurringTemplate[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [parties, setParties] = useState<PartyWithBalance[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<RecurringTemplate | 'new' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<RecurringGenerateResult | null>(null)

  const load = useCallback(async () => {
    if (!isElectron || !activeCompanyId) { setLoading(false); return }
    try {
      const [tpl, acc, par] = await Promise.all([recurringDb.list(activeCompanyId, localToday()), accountDb.list(activeCompanyId), partyDb.list(activeCompanyId)])
      setTemplates(tpl); setAccounts(acc); setParties(par)
    } catch (err) { setError(ipcErrorMessage(err)) } finally { setLoading(false) }
  }, [activeCompanyId])
  useEffect(() => { setLoading(true); load() }, [load])

  async function generate(templateId?: string) {
    if (!activeCompanyId) return
    setBusy(templateId ?? 'all'); setError(null)
    try { setResult(await recurringDb.generate(activeCompanyId, localToday(), templateId)); await load() } catch (err) { setError(ipcErrorMessage(err)) } finally { setBusy(null) }
  }
  async function run(action: () => Promise<unknown>) {
    setError(null)
    try { await action(); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  const ready = templates.filter(t => t.is_active === 1).reduce((s, x) => s + x.pendingCount, 0)
  const blocked = templates.filter(t => t.is_active === 1).reduce((s, x) => s + x.blockedCount, 0)
  const today = localToday()

  const th: React.CSSProperties = { padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '10px 12px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  const link: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: '2px 6px' }

  if (!isElectron) {
    return <div><h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 20px' }}>{t('Jurnal Berulang', 'Recurring Journals')}</h1><p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Fitur ini hanya tersedia di aplikasi desktop.', 'This feature is only available in the desktop app.')}</p></div>
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{t('Jurnal Berulang', 'Recurring Journals')}<InfoTip id="page.recurring" /></h1>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            {t('Sewa, gaji, langganan, dan biaya rutin lainnya. Jurnal dibuat saat kamu menekan tombolnya, tidak pernah diam-diam.', 'Rent, salaries, subscriptions and other routine costs. Journals are created when you press the button, never silently.')}
          </p>
        </div>
        <button type="button" onClick={() => setEditing('new')} disabled={!activeCompanyId} title={activeCompanyId ? undefined : t('Pilih atau buat perusahaan dulu', 'Select or create a company first')} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: activeCompanyId ? 'pointer' : 'not-allowed', opacity: activeCompanyId ? 1 : 0.5, whiteSpace: 'nowrap' }}>
          <Plus size={15} /> {t('Tambah', 'Add')}
        </button>
      </div>

      {!activeCompanyId && <NoCompanyNotice />}

      {error && (
        <div role="alert" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>
          <span>{error}</span><button type="button" onClick={() => setError(null)} aria-label={t('Tutup', 'Dismiss')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}

      {(ready > 0 || blocked > 0) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', borderRadius: 8, fontSize: 13, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)' }}>
          <span style={{ flex: 1, minWidth: 220 }}>
            {ready > 0 && <b>{t(`${ready} jurnal sudah jatuh tempo dan siap dibuat.`, `${ready} journal(s) are due and ready to create.`)}</b>}
            {blocked > 0 && <span style={{ color: 'var(--pending)' }}> {t(`${blocked} lagi tertahan karena periodenya ditutup.`, `${blocked} more are held back by a closed period.`)}</span>}
          </span>
          {ready > 0 && (
            <button type="button" onClick={() => generate()} disabled={busy !== null} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 16px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: busy ? 'wait' : 'pointer' }}>
              <Play size={14} /> {busy === 'all' ? t('Membuat…', 'Creating…') : t('Buat semua sekarang', 'Create all now')}
            </button>
          )}
        </div>
      )}

      {result && <GenerateResult result={result} onDismiss={() => setResult(null)} />}

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        {loading ? (
          <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>
        ) : !activeCompanyId ? null : templates.length === 0 ? (
          <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Belum ada jurnal berulang. Klik "Tambah" untuk membuat yang pertama.', 'No recurring journals yet. Click "Add" to create the first one.')}</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{t('Nama', 'Name')}</th><th style={th}>{t('Jadwal', 'Schedule')}</th><th style={th}>{t('Berikutnya', 'Next')}</th>
                <th style={{ ...th, textAlign: 'right' }}>{t('Jumlah', 'Amount')}</th><th style={th}>{t('Posting', 'Posting')}</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {templates.map(tpl => {
                  const sched = describeSchedule({ frequency: tpl.frequency, interval: tpl.interval_n, startDate: tpl.start_date, endDate: tpl.end_date })
                  const due = tpl.nextDate !== null && tpl.nextDate <= today
                  return (
                    <tr key={tpl.id} style={{ opacity: tpl.is_active === 1 ? 1 : 0.55 }}>
                      <td style={td}>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{tpl.name}{tpl.is_active === 0 && <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--text-hint)' }}>({t('nonaktif', 'inactive')})</span>}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>
                          {tpl.lines.map(l => `${l.type === 'DEBIT' ? 'D' : 'K'} ${l.account_code}`).join(' · ')}
                          {tpl.runCount > 0 && ` · ${t(`${tpl.runCount}× dibuat`, `${tpl.runCount}× created`)}`}
                        </div>
                      </td>
                      <td style={td}>{t(sched.id, sched.en)}{tpl.end_date && <div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>{t('sampai', 'until')} {formatDate(tpl.end_date)}</div>}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>
                        {tpl.nextDate ? <span style={{ color: due ? 'var(--expense)' : 'var(--text-primary)', fontWeight: due ? 700 : 400 }}>{formatDate(tpl.nextDate)}</span> : <span style={{ color: 'var(--text-hint)' }}>{t('selesai', 'finished')}</span>}
                        {tpl.pendingCount > 1 && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--expense)' }}>+{tpl.pendingCount - 1}</span>}
                        {tpl.blockedCount > 0 && <div style={{ fontSize: 11, color: 'var(--pending)' }}>{t(`${tpl.blockedCount} tertahan (periode ditutup)`, `${tpl.blockedCount} held (closed period)`)}</div>}
                      </td>
                      <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatIDR(tpl.total)}</td>
                      <td style={td}>{tpl.auto_post === 1 ? t('Otomatis', 'Automatic') : t('Draf', 'Draft')}</td>
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {tpl.is_active === 1 && tpl.pendingCount > 0 && (
                          <button type="button" style={link} disabled={busy !== null} onClick={() => generate(tpl.id)}>{busy === tpl.id ? t('Membuat…', 'Creating…') : t('Buat sekarang', 'Create now')}</button>
                        )}
                        <button type="button" style={link} onClick={() => setEditing(tpl)}>{t('Edit', 'Edit')}</button>
                        <button type="button" style={link} onClick={() => run(() => recurringDb.setActive(tpl.id, tpl.is_active !== 1))}>{tpl.is_active === 1 ? t('Nonaktifkan', 'Deactivate') : t('Aktifkan', 'Activate')}</button>
                        <button type="button" style={{ ...link, color: 'var(--expense)' }} onClick={() => { if (confirm(t(`Hapus "${tpl.name}"? Jurnal yang sudah dibuat tetap ada.`, `Delete "${tpl.name}"? Journals already created are kept.`))) run(() => recurringDb.delete(tpl.id)) }}>{t('Hapus', 'Delete')}</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p style={{ margin: 0, fontSize: 12, color: 'var(--text-hint)' }}>
        {t('Jurnal yang dibuat muncul di ', 'Created journals appear in the ')}<Link to="/journal" style={{ color: 'var(--brand)' }}>{t('daftar Jurnal', 'Journal list')}</Link>
        {t(' bertipe "Berulang". Menghapus draf berarti melewati tanggal itu; ia tidak dibuat lagi.', ' with type "Recurring". Deleting a draft skips that date; it is not created again.')}
      </p>

      {editing && activeCompanyId && (
        <RecurringForm
          companyId={activeCompanyId}
          template={editing === 'new' ? null : editing}
          accounts={accounts}
          parties={parties}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
        />
      )}
    </div>
  )
}
