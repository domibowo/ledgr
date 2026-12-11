import { useEffect, useRef, useState } from 'react'
import { Upload, CheckCircle2, Loader2 } from 'lucide-react'
import * as XLSX from 'xlsx'
import { accountDb } from '../../lib/db'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'
import { NoCompanyNotice } from '../../components/NoCompanyNotice'
import { TemplateDownload } from './TemplateDownload'
import { parseAccountRows } from './accountImport'
import type { AccountImportRow } from './accountImport'
import type { Account } from '../../types/account.types'

const TYPE_NAME: Record<string, [string, string]> = { ASSET: ['Aset', 'Asset'], LIABILITY: ['Kewajiban', 'Liability'], EQUITY: ['Ekuitas', 'Equity'], INCOME: ['Pendapatan', 'Income'], EXPENSE: ['Beban', 'Expense'] }

export function AccountImport() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<AccountImportRow[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ added: number; skipped: number } | null>(null)

  useEffect(() => { setRows(null); setDone(null); setError('') }, [activeCompanyId])

  async function onFile(file: File) {
    setError(''); setDone(null); setRows(null); setFileName(file.name)
    try {
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', raw: /\.csv$/i.test(file.name) })
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
      const existing = new Set((await accountDb.list(activeCompanyId!)).map(a => a.code))
      const result = parseAccountRows(aoa, existing)
      if (result.ok) setRows(result.rows); else setError(t(result.error.id, result.error.en))
    } catch {
      setError(t('File tidak bisa dibaca. Pastikan formatnya .xlsx, .xls, atau .csv.', 'The file could not be read. Use .xlsx, .xls or .csv.'))
    }
  }

  async function doImport() {
    if (!rows || !activeCompanyId) return
    setBusy(true); setError('')
    try {
      const fresh = rows.filter(r => r.state === 'new')
      const now = new Date().toISOString()
      const accounts: Account[] = fresh.map(r => ({
        id: crypto.randomUUID(), company_id: activeCompanyId, code: r.code, name: r.name, type: r.type,
        is_header: 0, normal_balance: r.normal_balance, is_active: r.is_active, created_at: now,
      }))
      await accountDb.bulkInsert(accounts)
      setDone({ added: accounts.length, skipped: rows.length - accounts.length })
      setRows(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  if (!activeCompanyId) return <NoCompanyNotice />

  const counts = rows ? { new: rows.filter(r => r.state === 'new').length, exists: rows.filter(r => r.state === 'exists').length, invalid: rows.filter(r => r.state === 'invalid').length } : null
  const card = { background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12 } as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {!rows && !done && (
        <div style={{ ...card, border: '2px dashed var(--border)', padding: '40px 32px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => inputRef.current?.click()}>
          <Upload size={38} color="var(--text-hint)" />
          <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Klik untuk memilih file daftar akun', 'Click to choose a chart of accounts file')}</p>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-hint)' }}>{t('Kolom: Kode | Nama Akun | Tipe | Normal Balance | Aktif (.xlsx, .xls, .csv)', 'Columns: Code | Account Name | Type | Normal Balance | Active (.xlsx, .xls, .csv)')}</p>
          <TemplateDownload mode="accounts" />
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = '' }} />
        </div>
      )}

      {error && <div role="alert" style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--expense-bg)', color: 'var(--expense)', fontSize: 13 }}>{error}</div>}

      {done && (
        <div role="status" style={{ ...card, padding: 24, textAlign: 'center' }}>
          <CheckCircle2 size={36} color="var(--income)" />
          <p style={{ margin: '8px 0 2px', fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Import Berhasil!', 'Import complete!')}</p>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            {t(`${done.added} akun ditambahkan, ${done.skipped} dilewati.`, `${done.added} ${done.added === 1 ? 'account' : 'accounts'} added, ${done.skipped} skipped.`)}
          </p>
          <button type="button" onClick={() => setDone(null)} style={{ marginTop: 12, padding: '7px 16px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            {t('Import File Lain', 'Import Another File')}
          </button>
        </div>
      )}

      {rows && counts && (
        <div style={{ ...card, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{fileName}</strong> — {t(`${counts.new} baru, ${counts.exists} sudah ada (dilewati), ${counts.invalid} bermasalah`, `${counts.new} new, ${counts.exists} already in the chart (skipped), ${counts.invalid} with problems`)}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => setRows(null)} style={{ padding: '7px 14px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Batal', 'Cancel')}</button>
              <button type="button" disabled={busy || counts.new === 0} onClick={() => void doImport()} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 16px', borderRadius: 7, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: counts.new === 0 ? 'not-allowed' : 'pointer', opacity: counts.new === 0 ? 0.5 : 1 }}>
                {busy && <Loader2 size={13} />}
                {t(`Import ${counts.new} Akun Baru`, `Import ${counts.new} New ${counts.new === 1 ? 'Account' : 'Accounts'}`)}
              </button>
            </div>
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 420 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--text-hint)', fontSize: 11, textTransform: 'uppercase' }}>
                  {[t('Baris', 'Row'), t('Kode', 'Code'), t('Nama Akun', 'Account Name'), t('Tipe', 'Type'), t('Normal', 'Normal'), t('Aktif', 'Active'), t('Status', 'Status')].map(h => <th key={h} style={{ padding: '8px 12px' }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.line} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '7px 12px', color: 'var(--text-hint)' }}>{r.line}</td>
                    <td style={{ padding: '7px 12px', fontFamily: 'monospace' }}>{r.code}</td>
                    <td style={{ padding: '7px 12px' }}>{r.name}</td>
                    <td style={{ padding: '7px 12px' }}>{r.state === 'invalid' ? '—' : t(...TYPE_NAME[r.type])}</td>
                    <td style={{ padding: '7px 12px' }}>{r.state === 'invalid' ? '—' : r.normal_balance === 'DEBIT' ? 'Debit' : t('Kredit', 'Credit')}</td>
                    <td style={{ padding: '7px 12px' }}>{r.state === 'invalid' ? '—' : r.is_active ? t('Ya', 'Yes') : t('Tidak', 'No')}</td>
                    <td style={{ padding: '7px 12px', color: r.state === 'new' ? 'var(--income)' : r.state === 'exists' ? 'var(--text-hint)' : 'var(--expense)' }}>
                      {r.state === 'new' ? t('Baru', 'New') : r.state === 'exists' ? t('Sudah ada — dilewati', 'Exists — skipped') : r.issue ? t(r.issue.id, r.issue.en) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
