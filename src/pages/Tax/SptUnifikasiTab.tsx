import { useCallback, useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { accountDb, withholdingDb } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import type { Account } from '../../types/account.types'
import { ARTICLE_LABEL, type UnifikasiReport, type WithholdingArticle } from '../../types/withholding.types'

const th: React.CSSProperties = { padding: '9px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '8px 10px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
const right: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10 }
const input: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 12.5, outline: 'none', boxSizing: 'border-box' }
const lab: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }
const banner = (color: string, bg: string): React.CSSProperties => ({ padding: '9px 14px', borderRadius: 8, fontSize: 12.5, color, background: bg, border: `1px solid ${color}` })

const previousMonth = () => { const [y, m] = localToday().slice(0, 7).split('-').map(Number); const t = y * 12 + (m - 2); return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}` }

const STATUS: Record<UnifikasiReport['payment']['status'], { id: string; en: string; color: string }> = {
  NOTHING_DUE: { id: 'Tidak ada yang disetor', en: 'Nothing to deposit', color: 'var(--text-hint)' },
  PAID_ON_TIME: { id: 'Lunas, tepat waktu', en: 'Paid, on time', color: 'var(--income)' },
  PAID_LATE: { id: 'Lunas, terlambat', en: 'Paid, late', color: 'var(--pending)' },
  OPEN: { id: 'Belum disetor', en: 'Not deposited yet', color: 'var(--pending)' },
  OVERDUE: { id: 'Belum disetor, lewat jatuh tempo', en: 'Not deposited, overdue', color: 'var(--expense)' },
}

export function SptUnifikasiTab({ companyId }: { companyId: string }) {
  const { t } = useTranslation()
  const [masa, setMasa] = useState(previousMonth())
  const [r, setR] = useState<UnifikasiReport | null>(null)
  const [banks, setBanks] = useState<Account[]>([])
  const [error, setError] = useState<string | null>(null)
  const [dep, setDep] = useState({ date: localToday(), amount: '', bank: '', ref: '' })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(masa)) return
    try {
      const [rep, accs] = await Promise.all([withholdingDb.sptMasa(companyId, masa, localToday()), accountDb.list(companyId)])
      const assets = accs.filter(a => a.is_active === 1 && a.is_header === 0 && a.type === 'ASSET')
      setR(rep); setBanks(assets)
      setDep(d => ({ ...d, amount: rep.payment.outstanding > 0 ? String(rep.payment.outstanding) : '', bank: d.bank || (assets.find(a => a.sub_type === 'CASH_BANK')?.id ?? '') })); setError(null)
    } catch (err) { setError(ipcErrorMessage(err)) }
  }, [companyId, masa])
  useEffect(() => { load() }, [load])

  async function record() {
    setBusy(true); setError(null); setDone(null)
    try { const res = await withholdingDb.recordDeposit(companyId, masa, dep.date, Number(dep.amount), dep.bank, dep.ref.trim() || null, localToday()); setDone(res.entryNumber); await load() } catch (err) { setError(ipcErrorMessage(err)) } finally { setBusy(false) }
  }

  const st = r ? STATUS[r.payment.status] : null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('Masa pajak', 'Tax period')}</label>
        <input type="month" value={masa} onChange={e => setMasa(e.target.value)} style={{ ...input, padding: '6px 10px', fontSize: 13 }} />
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-hint)', flex: 1, minWidth: 260 }}>
          {t('Kertas kerja untuk menyiapkan SPT Masa PPh Unifikasi (PPh 23 dan 4(2) yang kamu potong). SPT-nya dibuat di Coretax dari bukti potong yang sudah terbit; tidak ada berkas untuk diimpor.', 'A workpaper for preparing the monthly PPh Unifikasi return (PPh 23 and 4(2) you withheld). The return is built in Coretax from the issued withholding slips; there is no file to import.')}
        </p>
        {r && <button type="button" onClick={() => withholdingDb.exportSptMasa(companyId, masa, localToday()).catch(err => setError(ipcErrorMessage(err)))} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}><Download size={14} /> {t('Ekspor kertas kerja', 'Export workpaper')}</button>}
      </div>

      {error && <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>{error}</div>}
      {done && <div role="status" style={banner('var(--income)', 'var(--income-bg)')}>{t(`Setoran dicatat di jurnal ${done}.`, `Deposit recorded in journal ${done}.`)}</div>}

      {r && st && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
            {([
              [t('PPh dipotong', 'Tax withheld'), formatIDR(r.tax), 'var(--text-primary)'],
              [t('Sudah disetor', 'Deposited'), formatIDR(r.payment.paid), 'var(--text-primary)'],
              [t('Sisa harus disetor', 'Still to deposit'), formatIDR(r.payment.outstanding), r.payment.outstanding > 0 ? 'var(--pending)' : 'var(--income)'],
              [t('Status setoran', 'Deposit status'), t(st.id, st.en), st.color],
            ] as [string, string, string][]).map(([label, value, color]) => (
              <div key={label} style={{ ...card, padding: '12px 16px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
                <div style={{ fontSize: 17, fontWeight: 700, color, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
              </div>
            ))}
          </div>

          <div style={{ ...card, padding: '10px 16px', fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            <span>{t('Setor paling lambat', 'Deposit by')}: <strong>{formatDate(r.dueDeposit)}</strong></span>
            <span>{t('Lapor paling lambat', 'File by')}: <strong>{formatDate(r.dueReport)}</strong></span>
            <span>{t('Bukti potong terbit', 'Slips issued')}: <strong>{r.issued} / {r.count}</strong></span>
            <span>{t('Sesuai Buku Besar', 'Ledger tie-out')}: <strong style={{ color: r.ledger.difference === 0 ? 'var(--income)' : 'var(--expense)' }}>{r.ledger.accountsTagged === 0 ? '—' : r.ledger.difference === 0 ? t('cocok', 'matches') : formatIDR(r.ledger.difference)}</strong></span>
            <span style={{ color: 'var(--text-hint)' }}>{t('Tanggal jatuh tempo belum memperhitungkan hari libur.', 'Due dates do not account for holidays.')}</span>
          </div>

          {r.notes.length > 0 && <div style={banner('var(--pending)', 'var(--pending-bg)')}><ul style={{ margin: 0, paddingLeft: 18 }}>{r.notes.map(n => <li key={n}>{n}</li>)}</ul></div>}

          {r.payment.outstanding > 0 && (
            <div style={{ ...card, padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div><label style={lab}>{t('Tanggal setor', 'Deposit date')}</label><input type="date" value={dep.date} onChange={e => setDep(d => ({ ...d, date: e.target.value }))} style={input} /></div>
              <div><label style={lab}>{t('Jumlah', 'Amount')}</label><input type="number" min={0} step="1" value={dep.amount} onChange={e => setDep(d => ({ ...d, amount: e.target.value }))} style={{ ...input, width: 140, textAlign: 'right' }} /></div>
              <div><label style={lab}>{t('Dari bank', 'From bank')}</label>
                <select value={dep.bank} onChange={e => setDep(d => ({ ...d, bank: e.target.value }))} style={{ ...input, minWidth: 220 }}>
                  <option value="">{t('— pilih akun bank —', '— choose bank account —')}</option>
                  {banks.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                </select></div>
              <div><label style={lab}>{t('NTPN / referensi', 'NTPN / reference')}</label><input type="text" value={dep.ref} onChange={e => setDep(d => ({ ...d, ref: e.target.value }))} style={{ ...input, width: 180 }} /></div>
              <button type="button" disabled={busy || !dep.bank || !(Number(dep.amount) > 0)} onClick={record} style={{ padding: '7px 16px', border: 'none', borderRadius: 7, background: !dep.bank ? 'var(--border)' : 'var(--brand)', color: !dep.bank ? 'var(--text-hint)' : '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Catat setoran', 'Record deposit')}</button>
            </div>
          )}

          <div style={{ ...card, overflow: 'hidden' }}>
            {r.groups.length === 0 ? <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Tidak ada pemotongan PPh 23/4(2) pada masa ini.', 'No PPh 23/4(2) withholding in this period.')}</p> : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>{t('Jenis', 'Type')}</th><th style={th}>{t('Pasal', 'Article')}</th><th style={th}>{t('Kode objek pajak', 'Tax object code')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Jumlah', 'Count')}</th><th style={{ ...th, textAlign: 'right' }}>DPP</th><th style={{ ...th, textAlign: 'right' }}>PPh</th><th style={th}>{t('Bukti potong terbit', 'Slips issued')}</th></tr></thead>
                  <tbody>
                    {r.groups.map(g => (
                      <tr key={`${g.article}|${g.typeName}`}>
                        <td style={td}>{g.typeName}</td><td style={td}>{ARTICLE_LABEL[g.article as WithholdingArticle] ?? g.article}</td>
                        <td style={td}>{g.code ?? <span style={{ color: 'var(--pending)' }}>{t('belum diisi', 'not set')}</span>}</td>
                        <td style={{ ...td, ...right }}>{g.count}</td><td style={{ ...td, ...right }}>{formatIDR(g.base)}</td><td style={{ ...td, ...right }}>{formatIDR(g.tax)}</td>
                        <td style={td}>{g.issued} / {g.count}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td style={{ ...td, fontWeight: 700 }} colSpan={3}>{t('Total', 'Total')}</td><td style={{ ...td, ...right, fontWeight: 700 }}>{r.count}</td><td style={{ ...td, ...right, fontWeight: 700 }}>{formatIDR(r.base)}</td><td style={{ ...td, ...right, fontWeight: 700 }}>{formatIDR(r.tax)}</td><td style={td}></td></tr></tfoot>
                </table>
              </div>
            )}
          </div>

          {r.payment.deposits.length > 0 && (
            <div style={{ ...card, padding: '10px 16px', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{t('Setoran untuk masa ini', 'Deposits for this period')}</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{r.payment.deposits.map(d => <li key={`${d.entryNumber}-${d.date}`}>{formatDate(d.date)} · {d.entryNumber ?? '—'} · {formatIDR(d.applied)}{d.applied !== d.amount ? ` ${t('dari', 'of')} ${formatIDR(d.amount)}` : ''}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
