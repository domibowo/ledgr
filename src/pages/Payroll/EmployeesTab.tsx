import { useCallback, useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { payrollDb } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import { PTKP_STATUSES, type Employee, type PtkpStatus } from '../../types/payroll.types'

const th: React.CSSProperties = { padding: '9px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '9px 12px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
const link: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: '2px 6px' }

export function EmployeesTab({ companyId }: { companyId: string }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)

  const load = useCallback(async () => {
    try { setRows(await payrollDb.employees(companyId)); setError(null) } catch (err) { setError(ipcErrorMessage(err)) } finally { setLoading(false) }
  }, [companyId])
  useEffect(() => { load() }, [load])

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try { await action(); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 760 }}>
          {t('Status PTKP menentukan kategori TER (A/B/C) dan PTKP setahun. Nilai di sini adalah isian bulanan standar; lembur, bonus, dan THR diisi per bulan saat penggajian.', 'The PTKP status decides the TER category (A/B/C) and the yearly PTKP. These are the standing monthly amounts; overtime, bonus and THR are entered per month in the payroll run.')}
        </p>
        <button type="button" onClick={() => setEditing('new')} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <Plus size={15} /> {t('Tambah karyawan', 'Add employee')}
        </button>
      </div>
      {error && <div role="alert" style={{ padding: '9px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        {loading ? <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>
          : rows.length === 0 ? <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Belum ada karyawan.', 'No employees yet.')}</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{t('Nama', 'Name')}</th><th style={th}>{t('Posisi', 'Position')}</th><th style={th}>NPWP/NIK</th><th style={th}>PTKP</th><th style={th}>{t('Mulai – berhenti', 'Start – end')}</th>
                <th style={{ ...th, textAlign: 'right' }}>{t('Gaji pokok', 'Base salary')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Tunjangan', 'Allowance')}</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {rows.map(x => (
                  <tr key={x.id} style={{ opacity: x.is_active === 1 ? 1 : 0.55 }}>
                    <td style={td}><div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{x.name}</div>{x.is_active === 0 && <div style={{ fontSize: 11, color: 'var(--text-hint)' }}>{t('nonaktif', 'inactive')}</div>}</td>
                    <td style={td}>{x.position ?? <span style={{ color: 'var(--pending)' }}>{t('belum diisi', 'not set')}</span>}</td>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: 12 }}>{x.tin ?? <span style={{ color: 'var(--pending)' }}>{t('belum diisi', 'not set')}</span>}</td>
                    <td style={td}>{x.ptkp_status}</td>
                    <td style={td}>{formatDate(x.start_date)}{x.end_date ? ` – ${formatDate(x.end_date)}` : ''}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatIDR(x.base_salary)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatIDR(x.fixed_allowance)}</td>
                    <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" style={link} onClick={() => setEditing(x)}>{t('Edit', 'Edit')}</button>
                      <button type="button" style={{ ...link, color: 'var(--expense)' }} onClick={() => { if (confirm(t(`Hapus "${x.name}"?`, `Delete "${x.name}"?`))) run(() => payrollDb.deleteEmployee(x.id)) }}>{t('Hapus', 'Delete')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <EmployeeForm companyId={companyId} employee={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

function EmployeeForm({ companyId, employee, onClose, onSaved }: { companyId: string; employee: Employee | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const op = employee?.opening?.[0]
  const [f, setF] = useState({
    name: employee?.name ?? '', tin: employee?.tin ?? '', ptkp: (employee?.ptkp_status ?? 'TK/0') as PtkpStatus,
    position: employee?.position ?? '', foreign: employee?.foreign_national === 1, passport: employee?.passport ?? '',
    start: employee?.start_date ?? localToday(), end: employee?.end_date ?? '', newResident: employee?.new_resident === 1,
    base: String(employee?.base_salary ?? ''), allowance: String(employee?.fixed_allowance ?? ''), insurance: String(employee?.employer_insurance ?? ''),
    pension: String(employee?.employee_pension ?? ''), zakat: String(employee?.zakat ?? ''), other: String(employee?.other_deduction ?? ''),
    active: employee ? employee.is_active === 1 : true,
    opYear: String(op?.year ?? new Date().getFullYear()), opThrough: String(op?.through_month ?? ''), opGross: String(op?.gross ?? ''), opPension: String(op?.pension ?? ''), opZakat: String(op?.zakat ?? ''), opTax: String(op?.tax ?? ''),
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(p => ({ ...p, [k]: v }))
  const n = (s: string) => (s.trim() === '' ? 0 : Number(s))

  async function save() {
    setSaving(true); setError(null)
    try {
      await payrollDb.saveEmployee({
        id: employee?.id, company_id: companyId, name: f.name.trim(), tin: f.tin.trim() || null, ptkp_status: f.ptkp,
        position: f.position.trim() || null, foreign_national: f.foreign ? 1 : 0, passport: f.passport.trim() || null,
        start_date: f.start, end_date: f.end || null, new_resident: f.newResident ? 1 : 0,
        base_salary: n(f.base), fixed_allowance: n(f.allowance), employer_insurance: n(f.insurance), employee_pension: n(f.pension), zakat: n(f.zakat), other_deduction: n(f.other),
        is_active: f.active ? 1 : 0, note: null,
        opening: f.opThrough ? { year: n(f.opYear), through_month: n(f.opThrough), gross: n(f.opGross), pension: n(f.opPension), zakat: n(f.opZakat), tax: n(f.opTax) } : null,
      })
      onSaved()
    } catch (err) { setError(ipcErrorMessage(err)); setSaving(false) }
  }

  const input: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box' }
  const num: React.CSSProperties = { ...input, textAlign: 'right' }
  const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }
  const field = (l: string, el: React.ReactNode, span = 1) => <div style={{ gridColumn: `span ${span}` }}><label style={label}>{l}</label>{el}</div>
  const money = (k: 'base' | 'allowance' | 'insurance' | 'pension' | 'zakat' | 'other' | 'opGross' | 'opPension' | 'opZakat' | 'opTax') => <input type="number" min={0} step="1" value={f[k]} onChange={e => set(k, e.target.value)} style={num} />

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 680, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{employee ? t('Edit Karyawan', 'Edit Employee') : t('Tambah Karyawan', 'Add Employee')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          {field(t('Nama *', 'Name *'), <input type="text" value={f.name} onChange={e => set('name', e.target.value)} style={input} autoFocus />, 2)}
          {field(t('Status PTKP', 'PTKP status'), <select value={f.ptkp} onChange={e => set('ptkp', e.target.value as PtkpStatus)} style={input}>{PTKP_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}</select>)}
          {field('NPWP / NIK', <input type="text" value={f.tin} onChange={e => set('tin', e.target.value)} placeholder={t('15 atau 16 digit', '15 or 16 digits')} style={input} />, 2)}
          {field(t('Posisi / jabatan', 'Position'), <input type="text" value={f.position} onChange={e => set('position', e.target.value)} placeholder={t('wajib untuk bukti potong Coretax', 'required for Coretax slips')} style={input} />, 2)}
          {field(t('No. paspor (karyawan asing)', 'Passport no. (foreign employee)'), <input type="text" value={f.passport} onChange={e => set('passport', e.target.value)} style={input} />)}
          {field(t('Mulai bekerja *', 'Start date *'), <input type="date" value={f.start} onChange={e => set('start', e.target.value)} style={input} />)}
          {field(t('Berhenti (jika ada)', 'End date (if any)'), <input type="date" value={f.end} onChange={e => set('end', e.target.value)} style={input} />)}
          <div style={{ gridColumn: 'span 3', display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}><input type="checkbox" checked={f.newResident} onChange={e => set('newResident', e.target.checked)} /> {t('Baru menjadi subjek pajak dalam negeri tahun ini (mis. baru menetap di Indonesia)', 'Became a tax resident this year (e.g. newly settled in Indonesia)')}</label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}><input type="checkbox" checked={f.foreign} onChange={e => set('foreign', e.target.checked)} /> {t('Warga negara asing', 'Foreign national')}</label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}><input type="checkbox" checked={f.active} onChange={e => set('active', e.target.checked)} /> {t('Aktif', 'Active')}</label>
          </div>
          {field(t('Gaji pokok / bulan', 'Base salary / month'), money('base'))}
          {field(t('Tunjangan tetap', 'Fixed allowance'), money('allowance'))}
          {field(t('Premi ditanggung perusahaan', 'Premiums paid by company'), money('insurance'))}
          {field(t('Iuran pensiun/JHT/JP karyawan', 'Employee pension/JHT/JP'), money('pension'))}
          {field(t('Zakat wajib', 'Mandatory zakat'), money('zakat'))}
          {field(t('Potongan lain (tidak kena pajak)', 'Other deductions (no tax effect)'), money('other'))}
        </div>
        <details>
          <summary style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer' }}>{t('Saldo awal tahun berjalan (jika sudah digaji sebelum memakai Ledgr)', 'Opening balance for the year (if already paid before using Ledgr)')}</summary>
          <p style={{ fontSize: 12, color: 'var(--text-hint)', margin: '8px 0' }}>{t('Dibutuhkan agar perhitungan bulan terakhir (Desember) benar: isi total Januari sampai bulan terakhir sebelum penggajian pertama di sini.', 'Needed for a correct last-month (December) calculation: enter the totals from January up to the last month before your first payroll here.')}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
            {field(t('Tahun', 'Year'), <input type="number" value={f.opYear} onChange={e => set('opYear', e.target.value)} style={num} />)}
            {field(t('Sampai bulan (1–11)', 'Through month (1–11)'), <input type="number" min={1} max={11} value={f.opThrough} onChange={e => set('opThrough', e.target.value)} style={num} />)}
            <div />
            {field(t('Penghasilan bruto', 'Gross income'), money('opGross'))}
            {field(t('Iuran pensiun/JHT', 'Pension contributions'), money('opPension'))}
            {field('Zakat', money('opZakat'))}
            {field(t('PPh 21 sudah dipotong', 'PPh 21 already withheld'), money('opTax'))}
          </div>
        </details>
        {error && <div role="alert" style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={save} disabled={saving || f.name.trim() === ''} style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: f.name.trim() === '' ? 'var(--border)' : 'var(--brand)', color: f.name.trim() === '' ? 'var(--text-hint)' : '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{saving ? t('Menyimpan…', 'Saving…') : t('Simpan', 'Save')}</button>
        </div>
      </div>
    </div>
  )
}
