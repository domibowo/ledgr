import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileUp, Plus } from 'lucide-react'
import { accountDb, payrollDb, type PayrollCoretaxResult } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import type { Account } from '../../types/account.types'
import type { PayInputs, PayrollComputation, PayrollRunSummary, PayrollSettings } from '../../types/payroll.types'

const th: React.CSSProperties = { padding: '9px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '8px 10px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
const right: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const link: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: '2px 6px' }
const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10 }
const banner = (color: string, bg: string): React.CSSProperties => ({ padding: '9px 14px', borderRadius: 8, fontSize: 12.5, color, background: bg, border: `1px solid ${color}` })
const input: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 12.5, outline: 'none', boxSizing: 'border-box' }

const FIELDS: { key: keyof PayInputs; id: string; en: string }[] = [
  { key: 'base_salary', id: 'Gaji pokok', en: 'Base salary' }, { key: 'allowance', id: 'Tunjangan', en: 'Allowance' },
  { key: 'overtime', id: 'Lembur', en: 'Overtime' }, { key: 'bonus', id: 'Bonus/THR', en: 'Bonus/THR' },
  { key: 'employer_insurance', id: 'Premi perusahaan', en: 'Employer premiums' }, { key: 'employee_pension', id: 'Iuran karyawan', en: 'Employee contrib.' },
  { key: 'zakat', id: 'Zakat', en: 'Zakat' }, { key: 'other_deduction', id: 'Potongan lain', en: 'Other ded.' },
]

export function RunsTab({ companyId }: { companyId: string }) {
  const { t } = useTranslation()
  const [runs, setRuns] = useState<PayrollRunSummary[]>([])
  const [settings, setSettings] = useState<PayrollSettings | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [masa, setMasa] = useState<string | null>(null)
  const [newMasa, setNewMasa] = useState(localToday().slice(0, 7))
  const [showSettings, setShowSettings] = useState(false)
  const [a1Year, setA1Year] = useState(new Date().getFullYear())
  const [coretax, setCoretax] = useState<PayrollCoretaxResult | null>(null)
  const [coretaxBusy, setCoretaxBusy] = useState(false)

  async function runCoretax(action: () => Promise<PayrollCoretaxResult>) {
    setCoretaxBusy(true); setCoretax(null)
    try { const res = await action(); if (res.ok || res.reason) setCoretax(res); setError(null); await load() } catch (err) { setError(ipcErrorMessage(err)) } finally { setCoretaxBusy(false) }
  }

  const load = useCallback(async () => {
    try {
      const [r, s, a] = await Promise.all([payrollDb.runs(companyId), payrollDb.settings(companyId), accountDb.list(companyId)])
      setRuns(r); setSettings(s); setAccounts(a); setError(null)
      if (!s.expense_account_id || !s.pph21_account_id || !s.pay_account_id) setShowSettings(true)
    } catch (err) { setError(ipcErrorMessage(err)) } finally { setLoading(false) }
  }, [companyId])
  useEffect(() => { load() }, [load])

  const configured = !!settings && !!settings.expense_account_id && !!settings.pph21_account_id && !!settings.pay_account_id

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>{error}</div>}

      {settings && (
        <div style={{ ...card, padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>{t('Akun penggajian', 'Payroll accounts')} {configured ? '' : <span style={{ color: 'var(--pending)', fontWeight: 500 }}> — {t('belum lengkap', 'incomplete')}</span>}</strong>
            <button type="button" style={link} onClick={() => setShowSettings(v => !v)}>{showSettings ? t('Sembunyikan', 'Hide') : t('Atur', 'Set up')}</button>
          </div>
          {showSettings && <SettingsForm companyId={companyId} settings={settings} accounts={accounts} onSaved={() => { load(); setShowSettings(false) }} />}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('Masa pajak', 'Tax period')}</label>
        <input type="month" value={newMasa} onChange={e => setNewMasa(e.target.value)} style={{ ...input, padding: '6px 10px', fontSize: 13 }} />
        <button type="button" disabled={!/^\d{4}-\d{2}$/.test(newMasa) || !configured} onClick={() => setMasa(newMasa)} title={configured ? '' : t('Atur akun penggajian dulu', 'Set up the payroll accounts first')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', border: 'none', borderRadius: 7, background: configured ? 'var(--brand)' : 'var(--border)', color: configured ? '#fff' : 'var(--text-hint)', fontSize: 13, fontWeight: 600, cursor: configured ? 'pointer' : 'not-allowed' }}>
          <Plus size={15} /> {t('Hitung / buka penggajian', 'Calculate / open payroll')}
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('Bukti potong A1 tahun', 'A1 slips for year')}</label>
        <input type="number" min={2000} max={2100} value={a1Year} onChange={e => setA1Year(Number(e.target.value))} style={{ ...input, width: 84, padding: '6px 10px', fontSize: 13 }} />
        <button type="button" disabled={coretaxBusy} onClick={() => runCoretax(() => payrollDb.exportA1(companyId, a1Year))} title={t('Mengisi template resmi DJP "BPA1 Excel to XML" yang kamu pilih', 'Fills DJP’s official "BPA1 Excel to XML" template that you pick')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', border: '1px solid var(--brand)', borderRadius: 7, background: 'var(--brand-light)', color: 'var(--brand)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
          <FileUp size={14} /> {t('Isi template Coretax (A1)', 'Fill Coretax template (A1)')}
        </button>
      </div>
      {coretax && <CoretaxPanel result={coretax} kind="A1" />}

      <div style={{ ...card, overflow: 'hidden' }}>
        {loading ? <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>
          : runs.length === 0 ? <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Belum ada penggajian.', 'No payroll runs yet.')}</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{t('Masa', 'Period')}</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>{t('Karyawan', 'Staff')}</th>
                <th style={{ ...th, textAlign: 'right' }}>{t('Bruto', 'Gross')}</th><th style={{ ...th, textAlign: 'right' }}>PPh 21</th><th style={{ ...th, textAlign: 'right' }}>{t('Gaji bersih', 'Net pay')}</th><th style={th}>{t('Jurnal', 'Journal')}</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {runs.map(r => (
                  <tr key={r.id}>
                    <td style={{ ...td, fontWeight: 600 }}>{r.masa}</td>
                    <td style={td}><span style={{ fontSize: 12, fontWeight: 600, color: r.status === 'POSTED' ? 'var(--income)' : 'var(--pending)' }}>{r.status === 'POSTED' ? t('Diposting', 'Posted') : t('Draf', 'Draft')}</span></td>
                    <td style={{ ...td, ...right }}>{r.count}</td>
                    <td style={{ ...td, ...right }}>{formatIDR(r.gross)}</td>
                    <td style={{ ...td, ...right }}>{formatIDR(r.pph21)}</td>
                    <td style={{ ...td, ...right }}>{formatIDR(r.net)}</td>
                    <td style={td}>{r.entry_number ?? '—'}</td>
                    <td style={{ ...td, textAlign: 'right' }}><button type="button" style={link} onClick={() => setMasa(r.masa)}>{r.status === 'POSTED' ? t('Lihat', 'View') : t('Buka', 'Open')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {masa && <RunEditor key={masa} companyId={companyId} masa={masa} onClose={() => setMasa(null)} onChanged={load} />}
    </div>
  )
}

function SettingsForm({ companyId, settings, accounts, onSaved }: { companyId: string; settings: PayrollSettings; accounts: Account[]; onSaved: () => void }) {
  const { t } = useTranslation()
  const [s, setS] = useState(settings)
  const [error, setError] = useState<string | null>(null)
  const usable = accounts.filter(a => a.is_active === 1 && a.is_header === 0)
  const sel = (key: keyof PayrollSettings, filter: (a: Account) => boolean) => (
    <select value={s[key] ?? ''} onChange={e => setS(p => ({ ...p, [key]: e.target.value || null }))} style={{ ...input, width: '100%' }}>
      <option value="">{t('— pilih akun —', '— choose account —')}</option>
      {usable.filter(filter).map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
    </select>
  )
  const lab: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }
  async function save() {
    setError(null)
    try { await payrollDb.saveSettings(companyId, s); onSaved() } catch (err) { setError(ipcErrorMessage(err)) }
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        <div><label style={lab}>{t('Beban gaji (debit)', 'Salary expense (debit)')}</label>{sel('expense_account_id', a => a.type === 'EXPENSE')}</div>
        <div><label style={lab}>{t('Utang PPh 21 (kredit)', 'PPh 21 payable (credit)')}</label>{sel('pph21_account_id', a => a.type === 'LIABILITY')}</div>
        <div><label style={lab}>{t('Utang iuran, zakat & potongan (kredit)', 'Contributions, zakat & deductions payable (credit)')}</label>{sel('deduction_account_id', a => a.type === 'LIABILITY')}</div>
        <div><label style={lab}>{t('Gaji bersih dibayar dari (kredit)', 'Net pay paid from (credit)')}</label>{sel('pay_account_id', a => a.type === 'ASSET' || a.type === 'LIABILITY')}</div>
      </div>
      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-hint)' }}>{t('Pakai akun PPh 21 tersendiri, bukan akun PPh 23/4(2). Akun potongan hanya wajib bila ada iuran, zakat, atau premi.', 'Use a separate PPh 21 account, not the PPh 23/4(2) one. The deductions account is only required when there are contributions, zakat or premiums.')}</p>
      {error && <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>{error}</div>}
      <div><button type="button" onClick={save} style={{ padding: '7px 18px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Simpan', 'Save')}</button></div>
    </div>
  )
}

type Draft = Record<string, PayInputs>

function RunEditor({ companyId, masa, onClose, onChanged }: { companyId: string; masa: string; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation()
  const [comp, setComp] = useState<PayrollComputation | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [runId, setRunId] = useState<string | null>(null)
  const [posted, setPosted] = useState<{ entry: string | null } | null>(null)
  const [payDate, setPayDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [savedRows, setSavedRows] = useState<Awaited<ReturnType<typeof payrollDb.run>>['lines']>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [coretax, setCoretax] = useState<PayrollCoretaxResult | null>(null)
  const [proofs, setProofs] = useState<Record<string, { n: string; d: string }>>({})

  async function runBpmp() {
    setBusy(true); setCoretax(null); setError(null)
    try { const res = await payrollDb.exportBpmp(companyId, masa); if (res.ok || res.reason) setCoretax(res) } catch (err) { setError(ipcErrorMessage(err)) } finally { setBusy(false) }
  }
  async function saveProof(lineId: string) {
    const p = proofs[lineId]
    const line = savedRows.find(l => l.id === lineId)
    if (!p || !line || (p.n === (line.proof_number ?? '') && p.d === (line.proof_date ?? ''))) return
    try { await payrollDb.setProof(lineId, p.n || null, p.d || null); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  const toInputs = (d: Draft) => Object.entries(d).map(([employee_id, v]) => ({ employee_id, ...v }))

  const load = useCallback(async () => {
    try {
      const list = await payrollDb.runs(companyId)
      const existing = list.find(r => r.masa === masa)
      if (existing?.status === 'POSTED') {
        const run = await payrollDb.run(existing.id)
        setPosted({ entry: existing.entry_number }); setRunId(existing.id); setSavedRows(run.lines); setPayDate(run.pay_date); setComp(null)
        return
      }
      let inputs: Draft = {}
      if (existing) {
        const run = await payrollDb.run(existing.id)
        setRunId(existing.id); setPayDate(run.pay_date)
        inputs = Object.fromEntries(run.lines.map(l => [l.employee_id, { base_salary: l.base_salary, allowance: l.allowance, overtime: l.overtime, bonus: l.bonus, employer_insurance: l.employer_insurance, employee_pension: l.employee_pension, zakat: l.zakat, other_deduction: l.other_deduction }]))
      }
      const c = await payrollDb.compute(companyId, masa, existing ? toInputs(inputs) : undefined)
      setComp(c)
      setDraft(Object.fromEntries(c.lines.map(l => [l.employee_id, { base_salary: l.base_salary, allowance: l.allowance, overtime: l.overtime, bonus: l.bonus, employer_insurance: l.employer_insurance, employee_pension: l.employee_pension, zakat: l.zakat, other_deduction: l.other_deduction }])))
      if (!existing) setPayDate('')
    } catch (err) { setError(ipcErrorMessage(err)) }
  }, [companyId, masa])
  useEffect(() => { load() }, [load])

  function edit(empId: string, key: keyof PayInputs, value: string) {
    const next = { ...draft, [empId]: { ...draft[empId], [key]: value === '' ? 0 : Number(value) } }
    setDraft(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      try { setComp(await payrollDb.compute(companyId, masa, toInputs(next))); setError(null) } catch (err) { setError(ipcErrorMessage(err)) }
    }, 350)
  }

  async function saveDraft(): Promise<string | null> {
    setBusy(true); setError(null)
    try { const res = await payrollDb.saveRun(companyId, masa, payDate || null, toInputs(draft)); setRunId(res.id); onChanged(); return res.id } catch (err) { setError(ipcErrorMessage(err)); return null } finally { setBusy(false) }
  }
  async function post() {
    const id = await saveDraft()
    if (!id) return
    if (!confirm(t(`Posting penggajian ${masa}? Jurnalnya dibuat dan penggajian ini tidak bisa diubah lagi.`, `Post the ${masa} payroll? The journal is created and this run can no longer be changed.`))) return
    setBusy(true)
    try { await payrollDb.postRun(id); onChanged(); await load() } catch (err) { setError(ipcErrorMessage(err)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!runId || !confirm(t('Hapus draf penggajian ini?', 'Delete this draft payroll?'))) return
    try { await payrollDb.deleteRun(runId); onChanged(); onClose() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  const warnings = useMemo(() => (comp?.lines ?? []).flatMap(l => l.warnings.map(w => `${l.employee_name}: ${w}`)), [comp])
  const totals = comp?.totals
  const numInput = (empId: string, key: keyof PayInputs) => (
    <input type="number" min={0} step="1" value={draft[empId]?.[key] ?? 0} onChange={e => edit(empId, key, e.target.value)} style={{ ...input, width: 104, textAlign: 'right' }} aria-label={key} />
  )

  return (
    <div style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Penggajian', 'Payroll')} {masa}</h2>
        {posted && <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--income)' }}>{t('Diposting', 'Posted')} · {posted.entry ?? '—'}</span>}
        {!posted && (
          <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {t('Tanggal bayar', 'Pay date')}
            <input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} style={input} />
            <span style={{ color: 'var(--text-hint)' }}>{payDate ? '' : t('(kosong = akhir bulan)', '(empty = end of month)')}</span>
          </label>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {posted && <button type="button" onClick={() => runBpmp()} disabled={busy} title={t('Mengisi template resmi DJP "BPMP Excel to XML" yang kamu pilih', 'Fills DJP’s official "BPMP Excel to XML" template that you pick')} style={{ display: 'flex', alignItems: 'center', gap: 6, ...secondary, borderColor: 'var(--brand)', color: 'var(--brand)', background: 'var(--brand-light)' }}><FileUp size={14} /> {t('Isi template Coretax (BPMP)', 'Fill Coretax template (BPMP)')}</button>}
          {runId && <button type="button" onClick={() => payrollDb.exportRun(runId).catch(err => setError(ipcErrorMessage(err)))} style={{ display: 'flex', alignItems: 'center', gap: 6, ...secondary }}><Download size={14} /> {t('Ekspor rekap', 'Export recap')}</button>}
          {!posted && runId && <button type="button" onClick={remove} style={{ ...secondary, color: 'var(--expense)' }}>{t('Hapus draf', 'Delete draft')}</button>}
          {!posted && <button type="button" onClick={saveDraft} disabled={busy || !comp || comp.lines.length === 0} style={secondary}>{t('Simpan draf', 'Save draft')}</button>}
          {!posted && <button type="button" onClick={post} disabled={busy || !comp || comp.lines.length === 0} style={{ padding: '7px 16px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Posting', 'Post')}</button>}
          <button type="button" onClick={onClose} style={secondary}>{t('Tutup', 'Close')}</button>
        </div>
      </div>

      {error && <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>{error}</div>}
      {coretax && <CoretaxPanel result={coretax} kind="BPMP" />}
      {warnings.length > 0 && (
        <div style={banner('var(--pending)', 'var(--pending-bg)')}>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{warnings.map(w => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      {posted ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('Nama', 'Name')}</th><th style={th}>PTKP</th><th style={th}>{t('Metode', 'Method')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Bruto', 'Gross')}</th><th style={{ ...th, textAlign: 'right' }}>PPh 21</th><th style={{ ...th, textAlign: 'right' }}>{t('Gaji bersih', 'Net pay')}</th><th style={th}>{t('No. bukti potong', 'Proof no.')}</th><th style={th}>{t('Tanggal', 'Date')}</th></tr></thead>
            <tbody>
              {savedRows.map(l => (
                <tr key={l.id}>
                  <td style={td}>{l.employee_name}</td><td style={td}>{l.ptkp_status}</td>
                  <td style={td}>{l.method === 'TER' ? `TER ${l.category} · ${l.ter_rate}%` : t('Perhitungan setahun', 'Annual calculation')}</td>
                  <td style={{ ...td, ...right }}>{formatIDR(l.gross)}</td><td style={{ ...td, ...right }}>{formatIDR(l.pph21)}</td><td style={{ ...td, ...right }}>{formatIDR(l.net_pay)}</td>
                  <td style={{ ...td, padding: '4px 6px' }}><input type="text" value={proofs[l.id]?.n ?? l.proof_number ?? ''} onChange={e => setProofs(p => ({ ...p, [l.id]: { n: e.target.value, d: p[l.id]?.d ?? l.proof_date ?? '' } }))} onBlur={() => saveProof(l.id)} placeholder={l.method === 'TER' ? 'BPMP' : 'A1'} style={{ ...input, width: 150 }} /></td>
                  <td style={{ ...td, padding: '4px 6px' }}><input type="date" value={proofs[l.id]?.d ?? l.proof_date ?? ''} onChange={e => setProofs(p => ({ ...p, [l.id]: { n: p[l.id]?.n ?? l.proof_number ?? '', d: e.target.value } }))} onBlur={() => saveProof(l.id)} style={input} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ fontSize: 11.5, color: 'var(--text-hint)', margin: '8px 0 0' }}>{t(`Dibayar ${formatDate(payDate)}.`, `Paid ${formatDate(payDate)}.`)}</p>
        </div>
      ) : !comp ? (
        <p style={{ margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Menghitung…', 'Calculating…')}</p>
      ) : comp.lines.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Tidak ada karyawan aktif pada masa ini. Tambahkan di tab Karyawan.', 'No active employees in this period. Add them in the Employees tab.')}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={th}>{t('Nama', 'Name')}</th><th style={th}>PTKP</th>
              <th style={{ ...th, textAlign: 'right' }}>{t('Bruto', 'Gross')}</th><th style={th}>{t('Metode', 'Method')}</th><th style={{ ...th, textAlign: 'right' }}>PPh 21</th><th style={{ ...th, textAlign: 'right' }}>{t('Gaji bersih', 'Net pay')}</th>
              {FIELDS.map(f => <th key={f.key} style={{ ...th, textAlign: 'right' }}>{t(f.id, f.en)}</th>)}
            </tr></thead>
            <tbody>
              {comp.lines.map(l => (
                <tr key={l.employee_id}>
                  <td style={{ ...td, fontWeight: 600, whiteSpace: 'nowrap' }}>{l.employee_name}</td><td style={td}>{l.ptkp_status}</td>
                  <td style={{ ...td, ...right }}>{formatIDR(l.gross)}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    {l.method === 'TER' ? `TER ${l.category} · ${l.terRate}%` : <span title={l.detail ? `PKP ${formatIDR(Number(l.detail.pkp))}` : ''}>{t('Setahun', 'Annual')}</span>}
                  </td>
                  <td style={{ ...td, ...right, color: l.pph21 < 0 ? 'var(--income)' : undefined }}>{formatIDR(l.pph21)}</td>
                  <td style={{ ...td, ...right, color: l.netPay < 0 ? 'var(--expense)' : undefined }}>{formatIDR(l.netPay)}</td>
                  {FIELDS.map(f => <td key={f.key} style={{ ...td, padding: '4px 6px' }}>{numInput(l.employee_id, f.key)}</td>)}
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot><tr>
                <td style={{ ...td, fontWeight: 700 }} colSpan={2}>{t('Total', 'Total')}</td>
                <td style={{ ...td, ...right, fontWeight: 700 }}>{formatIDR(totals.gross)}</td><td style={td}></td>
                <td style={{ ...td, ...right, fontWeight: 700 }}>{formatIDR(totals.pph21)}</td><td style={{ ...td, ...right, fontWeight: 700 }}>{formatIDR(totals.net)}</td><td style={td} colSpan={FIELDS.length}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  )
}

const secondary: React.CSSProperties = { padding: '7px 14px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }

function CoretaxPanel({ result, kind }: { result: PayrollCoretaxResult; kind: 'BPMP' | 'A1' }) {
  const { t } = useTranslation()
  return (
    <div role="status" style={{ ...banner(result.ok ? 'var(--income)' : 'var(--pending)', result.ok ? 'var(--income-bg)' : 'var(--pending-bg)'), display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>
        {result.ok ? t(`${result.exported} baris ${kind} diisikan ke template: ${result.filePath}`, `${result.exported} ${kind} rows written to the template: ${result.filePath}`) : result.reason}
      </strong>
      {result.ok && <span>{t('Buka berkas itu di Excel, lalu ikuti panduan DJP "Cara menggunakan Converter dan Impor Data" untuk membuat XML dan mengimpornya di Coretax. Nomor bukti potong terbit di Coretax; isi di tabel penggajian sesudahnya.', 'Open it in Excel and follow DJP’s "how to use the converter and import data" guide. The proof number is issued by Coretax; enter it in the payroll table afterwards.')}</span>}
      {(result.issues?.length ?? 0) > 0 && (
        <div>
          <div>{t(`${result.issues!.length} baris TIDAK diisikan:`, `${result.issues!.length} rows were NOT included:`)}</div>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{result.issues!.map(i => <li key={i.recordId}>{i.label}: {i.problem}</li>)}</ul>
        </div>
      )}
      {(result.comparison?.length ?? 0) > 0 && (
        <div>
          <div>{t('PPh 21 setahun menurut hitungan Ledgr (bandingkan dengan hasil Coretax):', 'Yearly PPh 21 as Ledgr calculated it (compare with Coretax):')}</div>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{result.comparison!.map(c => <li key={c.name}>{c.name}: {formatIDR(c.taxDue)} ({t('sudah dipotong', 'already withheld')} {formatIDR(c.withheldBefore)})</li>)}</ul>
        </div>
      )}
      {result.notes?.map(n => <span key={n}>• {n}</span>)}
    </div>
  )
}
