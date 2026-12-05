import { Fragment, useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { budgetDb, type BudgetGridRow, type BudgetVarianceRow } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { formatIDR } from '../../utils/currency'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'

const MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
type Tab = 'input' | 'variance'

export function Budget() {
  const { t } = useTranslation()
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const company = activeCompany()
  const [tab, setTab] = useState<Tab>('input')
  const [year, setYear] = useState(new Date().getFullYear())

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Anggaran', 'Budget')}<InfoTip id="page.budget" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        {t('Rencanakan anggaran pendapatan & beban, lalu bandingkan dengan realisasi', 'Plan your income & expense budget, then compare it against actuals')}{company ? ` — ${company.name}` : ''}
      </p>

      {!activeCompanyId ? (
        <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>{t('Pilih perusahaan terlebih dahulu.', 'Please select a company first.')}</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', gap: 4, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
              {([{ key: 'input', id: 'Input Anggaran', en: 'Budget Input' }, { key: 'variance', id: 'Realisasi vs Anggaran', en: 'Actual vs Budget' }] as { key: Tab; id: string; en: string }[]).map(tb => (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setTab(tb.key)}
                  style={{
                    padding: '6px 16px', borderRadius: 6, border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    background: tab === tb.key ? 'var(--brand)' : 'transparent',
                    color: tab === tb.key ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {t(tb.id, tb.en)}
                </button>
              ))}
            </div>
            <select value={year} onChange={e => setYear(parseInt(e.target.value))} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
              {[2023, 2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          {tab === 'input'
            ? <BudgetGrid companyId={activeCompanyId} year={year} />
            : <VarianceReport companyId={activeCompanyId} year={year} />}
        </>
      )}
    </div>
  )
}

function BudgetGrid({ companyId, year }: { companyId: string; year: number }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<BudgetGridRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  function load() {
    if (!isElectron) { setLoading(false); return }
    setLoading(true)
    budgetDb.listGrid(companyId, year).then(r => { setRows(r); setLoading(false) })
  }
  useEffect(load, [companyId, year])

  function updateCell(accountId: string, monthIdx: number, value: string) {
    const amount = parseFloat(value) || 0
    setRows(prev => prev.map(r => r.account_id === accountId
      ? { ...r, months: r.months.map((m, i) => i === monthIdx ? amount : m) }
      : r))
    setSaved(false)
  }

  async function handleSave() {
    setSaving(true)
    try {
      await budgetDb.saveGrid(companyId, year, rows.map(r => ({ account_id: r.account_id, months: r.months })))
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } finally {
      setSaving(false)
    }
  }

  const thStyle: React.CSSProperties = {
    padding: '8px 10px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap',
  }

  if (loading) return <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>{t('Memuat…', 'Loading…')}</p>
  if (rows.length === 0) return <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>{t('Belum ada akun Pendapatan/Beban di Daftar Akun.', 'No Income/Expense accounts in the Chart of Accounts yet.')}</p>

  const income = rows.filter(r => r.type === 'INCOME')
  const expense = rows.filter(r => r.type === 'EXPENSE')

  return (
    <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...thStyle, textAlign: 'left', position: 'sticky', left: 0, background: 'var(--page-bg)' }}>{t('Akun', 'Account')}</th>
              {MONTHS.map(m => <th key={m} style={{ ...thStyle, minWidth: 100 }}>{m}</th>)}
            </tr>
          </thead>
          <tbody>
            {[{ label: t('PENDAPATAN', 'INCOME'), list: income }, { label: t('BEBAN', 'EXPENSE'), list: expense }].map(section => (
              <Fragment key={section.label}>
                <tr>
                  <td colSpan={13} style={{ padding: 0, fontSize: 11, fontWeight: 700, color: 'var(--brand)', background: 'var(--brand-light)' }}>
                    <div style={{ position: 'sticky', left: 0, width: 'fit-content', padding: '6px 10px' }}>{section.label}</div>
                  </td>
                </tr>
                {section.list.map(r => (
                  <tr key={r.account_id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '6px 10px', fontSize: 12, color: 'var(--text-primary)', whiteSpace: 'nowrap', position: 'sticky', left: 0, background: 'var(--card-bg)' }}>
                      <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', marginRight: 6 }}>{r.code}</span>{r.name}
                    </td>
                    {r.months.map((m, i) => (
                      <td key={i} style={{ padding: '2px' }}>
                        <input
                          type="number"
                          value={m || ''}
                          onChange={e => updateCell(r.account_id, i, e.target.value)}
                          placeholder="0"
                          style={{ width: '100%', minWidth: 90, boxSizing: 'border-box', padding: '5px 6px', border: '1px solid transparent', borderRadius: 4, background: 'transparent', color: 'var(--text-primary)', fontSize: 12, textAlign: 'right', outline: 'none' }}
                          onFocus={e => e.currentTarget.style.border = '1px solid var(--brand)'}
                          onBlur={e => e.currentTarget.style.border = '1px solid transparent'}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: 14, borderTop: '1px solid var(--border)', background: 'var(--page-bg)' }}>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 8, border: 'none', background: saved ? 'var(--income)' : 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}
        >
          <Save size={14} /> {saving ? t('Menyimpan…', 'Saving…') : saved ? t('Tersimpan ✓', 'Saved ✓') : t('Simpan Anggaran', 'Save Budget')}
        </button>
      </div>
    </div>
  )
}

function VarianceReport({ companyId, year }: { companyId: string; year: number }) {
  const { t } = useTranslation()
  const [month, setMonth] = useState(new Date().getMonth() + 1)
  const [rows, setRows] = useState<BudgetVarianceRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isElectron) { setLoading(false); return }
    setLoading(true)
    budgetDb.variance(companyId, month, year).then(r => { setRows(r); setLoading(false) })
  }, [companyId, month, year])

  const thStyle: React.CSSProperties = {
    padding: '10px 14px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)',
  }
  const tdStyle: React.CSSProperties = { padding: '10px 14px', fontSize: 13, color: 'var(--text-primary)', textAlign: 'right' }

  const income = rows.filter(r => r.type === 'INCOME')
  const expense = rows.filter(r => r.type === 'EXPENSE')

  function renderRow(r: BudgetVarianceRow) {
    // Income: over target (variance > 0) is good → green. Expense: over budget (variance > 0) is bad → red.
    const good = r.type === 'INCOME' ? r.variance >= 0 : r.variance <= 0
    const pct = r.budget !== 0 ? Math.round((r.actual / r.budget) * 100) : r.actual !== 0 ? null : 100
    return (
      <tr key={r.code} style={{ borderBottom: '1px solid var(--border)' }}>
        <td style={{ ...tdStyle, textAlign: 'left' }}>
          <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', marginRight: 8, fontSize: 11 }}>{r.code}</span>{r.name}
        </td>
        <td style={tdStyle}>{formatIDR(r.budget)}</td>
        <td style={tdStyle}>{formatIDR(r.actual)}</td>
        <td style={{ ...tdStyle, fontWeight: 600, color: good ? 'var(--income)' : 'var(--expense)' }}>
          {r.variance >= 0 ? '+' : ''}{formatIDR(r.variance)}
        </td>
        <td style={{ ...tdStyle, color: good ? 'var(--income)' : 'var(--expense)' }}>{pct === null ? '—' : `${pct}%`}</td>
      </tr>
    )
  }

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <select value={month} onChange={e => setMonth(parseInt(e.target.value))} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
          {MONTHS.map((m, i) => <option key={i + 1} value={i + 1}>{m} {year}</option>)}
        </select>
      </div>
      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...thStyle, textAlign: 'left' }}>{t('Akun', 'Account')}</th>
              <th style={thStyle}>{t('Anggaran', 'Budget')}</th>
              <th style={thStyle}>{t('Realisasi', 'Actual')}</th>
              <th style={thStyle}>{t('Selisih', 'Variance')}</th>
              <th style={thStyle}>{t('% Capaian', '% Achieved')}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Memuat…', 'Loading…')}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={5} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Belum ada data.', 'No data yet.')}</td></tr>
            ) : (
              <>
                <tr><td colSpan={5} style={{ padding: '6px 14px', fontSize: 11, fontWeight: 700, color: 'var(--brand)', background: 'var(--brand-light)' }}>{t('PENDAPATAN', 'INCOME')}</td></tr>
                {income.map(renderRow)}
                <tr><td colSpan={5} style={{ padding: '6px 14px', fontSize: 11, fontWeight: 700, color: 'var(--brand)', background: 'var(--brand-light)' }}>{t('BEBAN', 'EXPENSE')}</td></tr>
                {expense.map(renderRow)}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
