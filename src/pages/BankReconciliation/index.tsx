import { useEffect, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { Upload, RefreshCw, Trash2, Link2 } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { bankReconDb, type CashAccount, type BankReconSummary } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'

const MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

function monthRange(month: number, year: number) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDay)}` }
}

function findCol(headers: string[], candidates: string[]): number {
  const lower = headers.map(h => h.toLowerCase().trim())
  for (const c of candidates) {
    const idx = lower.findIndex(h => h.includes(c))
    if (idx !== -1) return idx
  }
  return -1
}

function toDateStr(v: unknown): string {
  if (typeof v === 'number') {
    // Excel serial date
    const d = XLSX.SSF.parse_date_code(v)
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`
  }
  const s = String(v ?? '').trim()
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return s
}

function toAmount(v: unknown): number {
  if (typeof v === 'number') return v
  const n = parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''))
  return isNaN(n) ? 0 : n
}

export function BankReconciliation() {
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const company = activeCompany()
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [accountId, setAccountId] = useState('')
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [year, setYear] = useState(now.getFullYear())
  const [summary, setSummary] = useState<BankReconSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [selectedStatement, setSelectedStatement] = useState<string | null>(null)
  const [selectedJournal, setSelectedJournal] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!isElectron || !activeCompanyId) return
    bankReconDb.listCashAccounts(activeCompanyId).then(rows => {
      setCashAccounts(rows)
      if (rows.length > 0 && !accountId) setAccountId(rows[0].id)
    })
  }, [activeCompanyId])

  function loadSummary() {
    if (!isElectron || !activeCompanyId || !accountId) { setSummary(null); return }
    setLoading(true)
    const { from, to } = monthRange(month, year)
    bankReconDb.summary(activeCompanyId, accountId, from, to).then(s => { setSummary(s); setLoading(false) })
  }

  useEffect(loadSummary, [activeCompanyId, accountId, month, year])

  function onFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !activeCompanyId || !accountId) return
    const reader = new FileReader()
    reader.onload = async ev => {
      try {
        const data = new Uint8Array(ev.target?.result as ArrayBuffer)
        const wb = XLSX.read(data, { type: 'array' })
        const ws = wb.Sheets[wb.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 })
        if (rows.length < 2) { setMessage('File kosong atau tidak terbaca.'); return }

        const headers = (rows[0] as unknown[]).map(h => String(h ?? ''))
        const dateCol = findCol(headers, ['tanggal', 'date', 'tgl'])
        const descCol = findCol(headers, ['keterangan', 'deskripsi', 'description', 'uraian'])
        const amtCol = findCol(headers, ['jumlah', 'amount', 'nominal', 'nilai'])

        const dCol = dateCol !== -1 ? dateCol : 0
        const eCol = descCol !== -1 ? descCol : 1
        const aCol = amtCol !== -1 ? amtCol : 2

        const lines = rows.slice(1)
          .filter(r => r[dCol] !== undefined && r[dCol] !== '')
          .map(r => ({ date: toDateStr(r[dCol]), description: String(r[eCol] ?? ''), amount: toAmount(r[aCol]) }))

        if (lines.length === 0) { setMessage('Tidak ada baris data yang bisa dibaca.'); return }

        setBusy(true)
        await bankReconDb.importStatement(activeCompanyId, accountId, lines)
        setMessage(`${lines.length} baris rekening koran berhasil diimpor.`)
        loadSummary()
      } catch (err) {
        setMessage(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
        if (inputRef.current) inputRef.current.value = ''
      }
    }
    reader.readAsArrayBuffer(file)
  }

  async function handleAutoMatch() {
    if (!activeCompanyId || !accountId) return
    setBusy(true)
    try {
      const res = await bankReconDb.autoMatch(activeCompanyId, accountId)
      setMessage(`${res.matchedCount} baris berhasil dicocokkan otomatis.`)
      loadSummary()
    } finally {
      setBusy(false)
    }
  }

  async function handleManualMatch() {
    if (!selectedStatement || !selectedJournal) return
    setBusy(true)
    try {
      await bankReconDb.match(selectedStatement, selectedJournal)
      setSelectedStatement(null)
      setSelectedJournal(null)
      loadSummary()
    } finally {
      setBusy(false)
    }
  }

  async function handleClear() {
    if (!activeCompanyId || !accountId) return
    if (!confirm('Hapus semua data rekening koran yang sudah diimpor untuk akun ini?')) return
    setBusy(true)
    try {
      await bankReconDb.clear(activeCompanyId, accountId)
      loadSummary()
    } finally {
      setBusy(false)
    }
  }

  const thStyle: React.CSSProperties = {
    padding: '8px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)',
  }
  const tdStyle: React.CSSProperties = { padding: '8px 10px', fontSize: 12, color: 'var(--text-primary)' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Rekonsiliasi Bank</h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        Cocokkan mutasi rekening koran dengan catatan Kas/Bank di jurnal{company ? ` — ${company.name}` : ''}
      </p>

      {!activeCompanyId ? (
        <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>Pilih perusahaan terlebih dahulu.</p>
      ) : cashAccounts.length === 0 ? (
        <div style={{ padding: '10px 14px', background: 'var(--pending-bg)', border: '1px solid var(--pending)', borderRadius: 8, fontSize: 12.5, color: 'var(--pending)' }}>
          ⚠ Belum ada akun yang ditandai Kas &amp; Bank — atur di Daftar Akun (Buku Besar → Daftar Akun → Edit Akun → Klasifikasi Khusus) agar rekonsiliasi bisa dipakai.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            <select value={accountId} onChange={e => setAccountId(e.target.value)} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
              {cashAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
            <select value={month} onChange={e => setMonth(parseInt(e.target.value))} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
              {MONTHS.map((m, i) => <option key={i + 1} value={i + 1}>{m}</option>)}
            </select>
            <select value={year} onChange={e => setYear(parseInt(e.target.value))} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
              {[2023, 2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
            </select>

            <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
              <Upload size={13} /> Import Rekening Koran
            </button>
            <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={onFileInput} />

            <button type="button" onClick={handleAutoMatch} disabled={busy} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
              <RefreshCw size={13} /> Cocokkan Otomatis
            </button>

            <button type="button" onClick={handleClear} disabled={busy} style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: '1px solid var(--expense)', background: 'transparent', color: 'var(--expense)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
              <Trash2 size={13} /> Hapus Data Rekening
            </button>
          </div>

          {message && (
            <div style={{ padding: '8px 14px', background: 'var(--income-bg)', border: '1px solid var(--income)', borderRadius: 8, marginBottom: 16, fontSize: 12, color: 'var(--income)' }}>
              {message}
            </div>
          )}

          {loading || !summary ? (
            <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>Memuat…</p>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                <div style={{ padding: '10px 16px', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase' }}>Cocok</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--income)' }}>{summary.matched} / {summary.totalStatement}</div>
                </div>
                <div style={{ padding: '10px 16px', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase' }}>Belum Cocok (Bank)</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--pending)' }}>{summary.unmatchedStatement.length}</div>
                </div>
                <div style={{ padding: '10px 16px', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase' }}>Belum Cocok (Jurnal)</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--pending)' }}>{summary.unmatchedJournal.length}</div>
                </div>
                {selectedStatement && selectedJournal && (
                  <button type="button" onClick={handleManualMatch} disabled={busy} style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '10px 18px', borderRadius: 8, border: 'none', background: 'var(--income)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                    <Link2 size={14} /> Cocokkan Pilihan
                  </button>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '10px 14px', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Belum Cocok — Rekening Koran
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={thStyle}>Tgl</th><th style={thStyle}>Keterangan</th><th style={{ ...thStyle, textAlign: 'right' }}>Jumlah</th></tr></thead>
                    <tbody>
                      {summary.unmatchedStatement.length === 0 ? (
                        <tr><td colSpan={3} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 24 }}>Semua sudah cocok.</td></tr>
                      ) : summary.unmatchedStatement.map(s => (
                        <tr
                          key={s.id}
                          onClick={() => setSelectedStatement(prev => prev === s.id ? null : s.id)}
                          style={{ cursor: 'pointer', background: selectedStatement === s.id ? 'var(--brand-light)' : 'transparent', borderBottom: '1px solid var(--border)' }}
                        >
                          <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatDate(s.date)}</td>
                          <td style={tdStyle}>{s.description}</td>
                          <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: s.amount >= 0 ? 'var(--income)' : 'var(--expense)' }}>
                            {formatIDR(s.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '10px 14px', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Belum Cocok — Jurnal
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={thStyle}>Tgl</th><th style={thStyle}>Keterangan</th><th style={{ ...thStyle, textAlign: 'right' }}>Jumlah</th></tr></thead>
                    <tbody>
                      {summary.unmatchedJournal.length === 0 ? (
                        <tr><td colSpan={3} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 24 }}>Semua sudah cocok.</td></tr>
                      ) : summary.unmatchedJournal.map(j => (
                        <tr
                          key={j.id}
                          onClick={() => setSelectedJournal(prev => prev === j.id ? null : j.id)}
                          style={{ cursor: 'pointer', background: selectedJournal === j.id ? 'var(--brand-light)' : 'transparent', borderBottom: '1px solid var(--border)' }}
                        >
                          <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatDate(j.date)}</td>
                          <td style={tdStyle}>{j.entry_desc}</td>
                          <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: j.type === 'DEBIT' ? 'var(--income)' : 'var(--expense)' }}>
                            {j.type === 'DEBIT' ? formatIDR(j.amount) : `-${formatIDR(j.amount)}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
