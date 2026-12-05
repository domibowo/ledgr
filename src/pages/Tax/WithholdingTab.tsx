import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, FileUp } from 'lucide-react'
import { withholdingDb, type CoretaxExportResult } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import { ARTICLE_LABEL, type WithholdingDirection, type WithholdingRecord, type WithholdingSummary } from '../../types/withholding.types'
import { hasValidNpwp } from '../../../electron/withholding'
import { InfoTip } from '../../components/InfoTip'

type Props = { companyId: string; direction: WithholdingDirection }

export function WithholdingTab({ companyId, direction }: Props) {
  const { t } = useTranslation()
  const [masa, setMasa] = useState(localToday().slice(0, 7))
  const [records, setRecords] = useState<WithholdingRecord[]>([])
  const [summary, setSummary] = useState<WithholdingSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<Record<string, { n: string; d: string }>>({})
  const [exporting, setExporting] = useState(false)
  const [coretax, setCoretax] = useState<CoretaxExportResult | null>(null)
  const withheld = direction === 'WITHHELD'

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(masa)) return
    setLoading(true)
    try {
      const [r, s] = await Promise.all([withholdingDb.list(companyId, direction, masa), withholdingDb.summary(companyId, direction, masa)])
      setRecords(r); setSummary(s); setError(null); setDrafts({})
    } catch (err) { setError(ipcErrorMessage(err)) } finally { setLoading(false) }
  }, [companyId, direction, masa])
  useEffect(() => { load() }, [load])

  async function saveProof(rec: WithholdingRecord) {
    const d = drafts[rec.id]
    if (!d || (d.n === (rec.proof_number ?? '') && d.d === (rec.proof_date ?? ''))) return
    try { await withholdingDb.setProof(rec.id, d.n || null, d.d || null); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }
  async function exportRecap() {
    setExporting(true)
    try { await withholdingDb.exportRecap(companyId, direction, masa) } catch (err) { setError(ipcErrorMessage(err)) } finally { setExporting(false) }
  }

  async function exportCoretax() {
    setExporting(true); setCoretax(null)
    try { const res = await withholdingDb.exportCoretax(companyId, masa); if (res.ok || res.reason) setCoretax(res); setError(null) } catch (err) { setError(ipcErrorMessage(err)) } finally { setExporting(false) }
  }

  const th: React.CSSProperties = { padding: '9px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '9px 12px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  const right: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
  const input: React.CSSProperties = { padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 12.5, outline: 'none', boxSizing: 'border-box' }
  const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10 }
  const banner = (color: string, bg: string): React.CSSProperties => ({ padding: '9px 14px', borderRadius: 8, fontSize: 12.5, color, background: bg, border: `1px solid ${color}` })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('Masa pajak', 'Tax period')}</label>
        <input type="month" value={masa} onChange={e => setMasa(e.target.value)} style={{ ...input, padding: '6px 10px', fontSize: 13 }} />
        <button type="button" onClick={exportRecap} disabled={exporting || records.length === 0} style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: records.length === 0 ? 'not-allowed' : 'pointer' }}>
          <Download size={14} /> {t('Ekspor rekap (Excel)', 'Export recap (Excel)')}
        </button>
        {withheld && (
          <button type="button" onClick={exportCoretax} disabled={exporting || records.length === 0} title={t('Mengisi template resmi DJP "BPPU Excel to XML" yang kamu pilih', 'Fills DJP’s official "BPPU Excel to XML" template that you pick')} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', border: '1px solid var(--brand)', borderRadius: 7, background: 'var(--brand-light)', color: 'var(--brand)', fontSize: 13, fontWeight: 600, cursor: records.length === 0 ? 'not-allowed' : 'pointer' }}>
            <FileUp size={14} /> {t('Isi template Coretax (BPPU)', 'Fill Coretax template (BPPU)')}
          </button>
        )}
        {withheld && (
          <InfoTip id="tax.coretax" />
        )}
      </div>

      {error && <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>{error}</div>}

      {coretax && (
        <div role="status" style={{ ...banner(coretax.ok ? 'var(--income)' : 'var(--pending)', coretax.ok ? 'var(--income-bg)' : 'var(--pending-bg)'), display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>
            {coretax.ok
              ? t(`${coretax.exported} baris (PPh ${formatIDR(coretax.totalTax ?? 0)}) diisikan ke template: ${coretax.filePath}`, `${coretax.exported} rows (tax ${formatIDR(coretax.totalTax ?? 0)}) written to the template: ${coretax.filePath}`)
              : coretax.reason}
          </strong>
          {coretax.ok && <span>{t('Buka berkas itu di Excel, lalu ikuti panduan DJP "Cara menggunakan Converter dan Impor Data" untuk membuat XML dan mengimpornya di Coretax. Nomor bukti potong terbit di Coretax; isi di tabel ini sesudahnya.', 'Open it in Excel and follow DJP’s "how to use the converter and import data" guide to produce the XML and import it into Coretax. The proof number is issued by Coretax; enter it in this table afterwards.')}</span>}
          {(coretax.issues?.length ?? 0) > 0 && (
            <div>
              <div>{t(`${coretax.issues!.length} baris TIDAK diisikan:`, `${coretax.issues!.length} rows were NOT included:`)}</div>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{coretax.issues!.map(i => <li key={i.recordId}>{i.label}: {i.problem}</li>)}</ul>
            </div>
          )}
          {coretax.notes?.map(n => <span key={n}>• {n}</span>)}
        </div>
      )}

      {summary && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
            {([
              [withheld ? t('PPh dipotong', 'Tax withheld') : t('Kredit pajak', 'Tax credit'), formatIDR(summary.totalTax), 'var(--text-primary)'],
              [t('Total DPP', 'Total base'), formatIDR(summary.totalBase), 'var(--text-primary)'],
              [t('Jumlah bukti potong', 'Proofs'), String(summary.count), 'var(--text-primary)'],
              [t('Belum ada nomor bukti potong', 'Without proof number'), String(summary.withoutProof), summary.withoutProof > 0 ? 'var(--pending)' : 'var(--income)'],
            ] as [string, string, string][]).map(([label, value, color]) => (
              <div key={label} style={{ ...card, padding: '12px 16px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
                <div style={{ fontSize: 18, fontWeight: 700, color, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
              </div>
            ))}
          </div>

          {summary.accountsTagged === 0 ? (
            <div style={banner('var(--pending)', 'var(--pending-bg)')}>
              {withheld
                ? t('Belum ada akun yang ditandai "Utang PPh (PPh 23/4(2) yang dipotong)". ', 'No account is marked "Income tax payable". ')
                : t('Belum ada akun yang ditandai "PPh dibayar dimuka". ', 'No account is marked "Prepaid income tax". ')}
              <Link to="/ledger" style={{ color: 'var(--brand)' }}>{t('Tandai di Bagan Akun (Klasifikasi Khusus)', 'Mark it in the Chart of Accounts (Special Classification)')}</Link>
            </div>
          ) : Math.abs(summary.difference) > 0.005 ? (
            <div role="alert" style={banner('var(--expense)', 'var(--expense-bg)')}>
              {t(
                `Rekap (${formatIDR(summary.totalTax)}) berbeda ${formatIDR(Math.abs(summary.difference))} dari yang dijurnal ke akun PPh bulan ini (${formatIDR(summary.ledgerAmount)}). ${summary.difference < 0 ? 'Ada baris pada akun PPh yang belum diberi rincian pemotongan.' : 'Ada rincian pemotongan yang tidak sesuai dengan jurnalnya.'}`,
                `The recap (${formatIDR(summary.totalTax)}) differs by ${formatIDR(Math.abs(summary.difference))} from what was journalled to the tax accounts this month (${formatIDR(summary.ledgerAmount)}). ${summary.difference < 0 ? 'Some lines on the tax account have no withholding details.' : 'Some withholding details do not match their journal.'}`,
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--income)' }}>✓ {t(`Sesuai dengan jurnal pada akun PPh bulan ini (${formatIDR(summary.ledgerAmount)}).`, `Matches what was journalled to the tax accounts this month (${formatIDR(summary.ledgerAmount)}).`)}</div>
          )}
        </>
      )}

      <div style={{ ...card, overflow: 'hidden' }}>
        {loading ? (
          <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>
        ) : records.length === 0 ? (
          <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>
            {withheld
              ? t('Belum ada PPh yang dipotong pada masa ini. Saat membuat jurnal, tambahkan baris pada akun Utang PPh lalu isi rincian pemotongannya.', 'No tax withheld in this period. When creating a journal, add a line on the tax payable account and fill in the withholding details.')
              : t('Belum ada PPh yang dipotong pelanggan pada masa ini. Catat pada jurnal penerimaan: baris debit pada akun PPh dibayar dimuka beserta rincian pemotongannya.', 'No tax withheld by customers in this period. Record it on the receipt journal: a debit line on the prepaid tax account with the withholding details.')}
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{t('Tanggal', 'Date')}</th><th style={th}>{withheld ? t('Dipotong dari', 'Withheld from') : t('Pemotong', 'Withheld by')}</th><th style={th}>{t('Jenis', 'Type')}</th>
                <th style={{ ...th, ...right }}>DPP</th><th style={{ ...th, ...right }}>{t('Tarif', 'Rate')}</th><th style={{ ...th, ...right }}>PPh</th>
                <th style={th}>{t('No. bukti potong', 'Proof no.')}</th><th style={th}>{t('Tgl bukti potong', 'Proof date')}</th><th style={th}>{t('Jurnal', 'Journal')}</th>
              </tr></thead>
              <tbody>
                {records.map(r => {
                  const d = drafts[r.id] ?? { n: r.proof_number ?? '', d: r.proof_date ?? '' }
                  return (
                    <tr key={r.id}>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatDate(r.date)}</td>
                      <td style={td}>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{r.party_name ?? '—'}</div>
                        {r.party_name && (r.party_npwp && hasValidNpwp(r.party_npwp)
                          ? <div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>NPWP {r.party_npwp}</div>
                          : <div style={{ fontSize: 11.5, color: 'var(--pending)' }}>{t('tanpa NPWP yang valid', 'no valid NPWP')}</div>)}
                      </td>
                      <td style={td}>
                        <div>{r.type_name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>{ARTICLE_LABEL[r.article]}{r.tax_object_code ? ` · ${r.tax_object_code}` : ` · ${t('kode objek belum diisi', 'object code not set')}`}</div>
                      </td>
                      <td style={{ ...td, ...right }}>{formatIDR(r.base)}</td>
                      <td style={{ ...td, ...right }}>{r.rate}%</td>
                      <td style={{ ...td, ...right, fontWeight: 600 }}>{formatIDR(r.tax)}</td>
                      <td style={td}>
                        <input type="text" value={d.n} onChange={e => setDrafts(p => ({ ...p, [r.id]: { ...d, n: e.target.value } }))} onBlur={() => saveProof(r)} aria-label={t('Nomor bukti potong', 'Proof number')} placeholder="—" style={{ ...input, width: 150 }} />
                      </td>
                      <td style={td}>
                        <input type="date" value={d.d} onChange={e => setDrafts(p => ({ ...p, [r.id]: { ...d, d: e.target.value } }))} onBlur={() => saveProof(r)} aria-label={t('Tanggal bukti potong', 'Proof date')} style={input} />
                      </td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>
                        {r.entry_number}
                        {r.is_posted === 0 && <span style={{ marginLeft: 6, padding: '1px 7px', borderRadius: 10, fontSize: 10.5, fontWeight: 700, color: 'var(--pending)', background: 'var(--pending-bg)' }}>{t('draf', 'draft')}</span>}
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
        {withheld
          ? t('Nomor bukti potong dibuat oleh Coretax; isi di sini setelah kamu menerbitkannya. Rekap Excel dapat dipakai untuk mengisi template resmi DJP.', 'The proof number is issued by Coretax; enter it here once you have created it. The Excel recap can be used to fill in DJP’s official template.')
          : t('Isi nomor dan tanggal dari bukti potong yang kamu terima dari pelanggan; ini menjadi dasar kredit pajak di SPT.', 'Enter the number and date from the proof you received from the customer; it supports the tax credit in the annual return.')}
      </p>
    </div>
  )
}
