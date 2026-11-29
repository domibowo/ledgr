import { useMemo, useState } from 'react'
import { PlusCircle, X } from 'lucide-react'
import type { Account } from '../../types/account.types'
import { controlKindOf, type Party } from '../../types/party.types'
import { recurringDb, type RecurrenceFrequency, type RecurringTemplate } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import { JournalRow, type FormLine } from '../JournalEntry/JournalRow'
// Pure, dependency-free schedule maths shared with the main process.
import { isValidSchedule, occurrenceAt, type Schedule } from '../../../electron/recurrence'

type Props = {
  companyId: string
  template: RecurringTemplate | null
  accounts: Account[]
  parties: Party[]
  onSaved: () => void
  onClose: () => void
}

const FREQUENCIES: { value: RecurrenceFrequency; id: string; en: string; unitId: string; unitEn: string }[] = [
  { value: 'WEEKLY', id: 'Mingguan', en: 'Weekly', unitId: 'minggu', unitEn: 'week(s)' },
  { value: 'MONTHLY', id: 'Bulanan', en: 'Monthly', unitId: 'bulan', unitEn: 'month(s)' },
  { value: 'QUARTERLY', id: 'Kuartalan', en: 'Quarterly', unitId: 'kuartal', unitEn: 'quarter(s)' },
  { value: 'YEARLY', id: 'Tahunan', en: 'Yearly', unitId: 'tahun', unitEn: 'year(s)' },
]

const newId = () => crypto.randomUUID()
const emptyLine = (): FormLine => ({ id: newId(), account_id: '', type: 'DEBIT', amount: '', description: '', party_id: '', due_date: '' })

export function RecurringForm({ companyId, template, accounts, parties, onSaved, onClose }: Props) {
  const { t } = useTranslation()
  const [name, setName] = useState(template?.name ?? '')
  const [description, setDescription] = useState(template?.description ?? '')
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(template?.frequency ?? 'MONTHLY')
  const [interval, setInterval_] = useState(String(template?.interval_n ?? 1))
  const [startDate, setStartDate] = useState(template?.start_date ?? localToday())
  const [endDate, setEndDate] = useState(template?.end_date ?? '')
  const [autoPost, setAutoPost] = useState(template ? template.auto_post === 1 : false)
  const [lines, setLines] = useState<FormLine[]>(() =>
    template
      ? template.lines.map(l => ({ id: newId(), account_id: l.account_id, type: l.type, amount: String(l.amount), description: l.description ?? '', party_id: l.party_id ?? '', due_date: '' }))
      : [emptyLine(), emptyLine()],
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // After the first journal has been generated the schedule is part of its history.
  const scheduleLocked = (template?.runCount ?? 0) > 0

  const schedule: Schedule = { frequency, interval: Number(interval), startDate, endDate: endDate || null }
  const scheduleOk = isValidSchedule(schedule)
  const upcoming = useMemo(() => (scheduleOk ? [0, 1, 2].map(k => occurrenceAt(schedule, k)).filter(d => !schedule.endDate || d <= schedule.endDate) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [frequency, interval, startDate, endDate, scheduleOk])

  const totalDebit = lines.reduce((s, l) => s + (l.type === 'DEBIT' ? parseFloat(l.amount) || 0 : 0), 0)
  const totalCredit = lines.reduce((s, l) => s + (l.type === 'CREDIT' ? parseFloat(l.amount) || 0 : 0), 0)
  const balanced = Math.abs(totalDebit - totalCredit) < 0.005 && totalDebit > 0
  const canSave = name.trim() !== '' && scheduleOk && balanced && lines.length >= 2 && lines.every(l => l.account_id !== '') && !saving

  async function save() {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      await recurringDb.upsert(
        { id: template?.id, company_id: companyId, name: name.trim(), description: description.trim(), frequency, interval_n: Number(interval), start_date: startDate, end_date: endDate || null, auto_post: autoPost, is_active: template?.is_active ?? 1 },
        lines.map(l => ({ account_id: l.account_id, type: l.type, amount: parseFloat(l.amount) || 0, description: l.description, party_id: l.party_id || null })),
      )
      onSaved()
    } catch (err) {
      setError(ipcErrorMessage(err))
      setSaving(false)
    }
  }

  const input: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box' }
  const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }
  const freq = FREQUENCIES.find(f => f.value === frequency)!

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 920, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            {template ? t('Edit Jurnal Berulang', 'Edit Recurring Journal') : t('Jurnal Berulang Baru', 'New Recurring Journal')}
          </h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 3fr', gap: 14 }}>
          <div>
            <label style={label}>{t('Nama *', 'Name *')}</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('mis. Sewa kantor', 'e.g. Office rent')} style={input} autoFocus />
          </div>
          <div>
            <label style={label}>{t('Keterangan jurnal', 'Journal description')}</label>
            <input type="text" value={description} onChange={e => setDescription(e.target.value)} placeholder={t('Kosong = pakai nama', 'Empty = use the name')} style={input} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 14, alignItems: 'end' }}>
          <div>
            <label style={label}>{t('Frekuensi', 'Frequency')}</label>
            <select value={frequency} onChange={e => setFrequency(e.target.value as RecurrenceFrequency)} disabled={scheduleLocked} style={input}>
              {FREQUENCIES.map(f => <option key={f.value} value={f.value}>{t(f.id, f.en)}</option>)}
            </select>
          </div>
          <div>
            <label style={label}>{t(`Setiap (${freq.unitId})`, `Every (${freq.unitEn})`)}</label>
            <input type="number" min={1} max={60} value={interval} onChange={e => setInterval_(e.target.value)} disabled={scheduleLocked} style={{ ...input, textAlign: 'right' }} />
          </div>
          <div>
            <label style={label}>{t('Mulai *', 'Start *')}</label>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} disabled={scheduleLocked} style={input} />
          </div>
          <div>
            <label style={label}>{t('Berakhir (opsional)', 'End (optional)')}</label>
            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} style={input} />
          </div>
        </div>

        <div style={{ fontSize: 12, color: scheduleOk ? 'var(--text-hint)' : 'var(--expense)', marginTop: -6 }}>
          {scheduleLocked && <div>{t('Jadwal terkunci karena sudah ada jurnal yang dibuat dari template ini. Untuk jadwal baru, nonaktifkan template ini dan buat yang baru.', 'The schedule is locked because journals were already generated from this template. For a new schedule, deactivate it and create a new one.')}</div>}
          {scheduleOk
            ? <div>{t('Tanggal berikutnya: ', 'Upcoming dates: ')}{upcoming.map(d => formatDate(d)).join(' · ')}</div>
            : <div role="alert">{t('Jadwal belum valid: periksa interval (1–60), tanggal mulai, dan tanggal berakhir.', 'The schedule is not valid yet: check the interval (1–60), the start date and the end date.')}</div>}
        </div>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input type="checkbox" checked={autoPost} onChange={e => setAutoPost(e.target.checked)} style={{ accentColor: 'var(--brand)', marginTop: 2 }} />
          <span>
            {t('Posting otomatis saat dibuat.', 'Post automatically when created.')}{' '}
            <span style={{ color: 'var(--text-hint)' }}>{t('Bila tidak dicentang, jurnal dibuat sebagai draf supaya bisa dicek dan diubah dulu (mis. tagihan listrik yang nominalnya berubah).', 'If unchecked, journals are created as drafts so you can review and edit them first (e.g. a utility bill whose amount changes).')}</span>
          </span>
        </label>

        <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
              <colgroup><col style={{ width: '30%' }} /><col style={{ width: '130px' }} /><col style={{ width: '150px' }} /><col style={{ width: 'auto' }} /><col style={{ width: '48px' }} /></colgroup>
              <thead>
                <tr style={{ background: 'var(--page-bg)' }}>
                  {([['Akun', 'Account'], ['Tipe', 'Type'], ['Jumlah', 'Amount'], ['Keterangan Baris', 'Line Description'], ['', '']] as [string, string][]).map(([id, en], i) => (
                    <th key={i} style={{ padding: '8px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t(id, en)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map(line => (
                  <JournalRow
                    key={line.id}
                    line={line}
                    accounts={accounts.filter(a => a.is_active !== 0 && !a.is_header)}
                    onChange={u => setLines(prev => prev.map(l => (l.id === line.id ? u : l)))}
                    onRemove={() => setLines(prev => prev.filter(l => l.id !== line.id))}
                    canRemove={lines.length > 2}
                    controlKind={controlKindOf(accounts.find(a => a.id === line.account_id))}
                    parties={parties}
                    entryDate={startDate}
                    hideDueDate
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setLines(prev => [...prev, emptyLine()])} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: '1px dashed var(--brand)', borderRadius: 6, padding: '6px 14px', color: 'var(--brand)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              <PlusCircle size={15} /> {t('Tambah Baris', 'Add Line')}
            </button>
            <div style={{ fontSize: 12.5, display: 'flex', gap: 16, color: 'var(--text-secondary)' }}>
              <span>{t('Debit', 'Debit')}: <b>{formatIDR(totalDebit)}</b></span>
              <span>{t('Kredit', 'Credit')}: <b>{formatIDR(totalCredit)}</b></span>
              <span style={{ color: balanced ? 'var(--income)' : 'var(--expense)', fontWeight: 700 }}>{balanced ? `✓ ${t('Seimbang', 'Balanced')}` : t('Belum seimbang', 'Not balanced')}</span>
            </div>
          </div>
        </div>

        {error && <div role="alert" style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={save} disabled={!canSave} style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: canSave ? 'var(--brand)' : 'var(--border)', color: canSave ? '#fff' : 'var(--text-hint)', fontSize: 13, fontWeight: 600, cursor: canSave ? 'pointer' : 'not-allowed' }}>
            {saving ? t('Menyimpan…', 'Saving…') : t('Simpan', 'Save')}
          </button>
        </div>
      </div>
    </div>
  )
}
