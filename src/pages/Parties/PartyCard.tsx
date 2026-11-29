import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { subledgerDb, type OpenCredit, type PartyCard as PartyCardData, type PartyCardSection } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate, localToday } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import { AllocateDialog } from './AllocateDialog'

const TYPE_LABEL = {
  CUSTOMER: { id: 'Pelanggan', en: 'Customer' },
  VENDOR: { id: 'Pemasok', en: 'Vendor' },
  BOTH: { id: 'Pelanggan & Pemasok', en: 'Customer & Vendor' },
} as const

export function PartyCard() {
  const { t } = useTranslation()
  const { partyId } = useParams<{ partyId: string }>()
  const { activeCompanyId } = useCompanyStore()
  const [card, setCard] = useState<PartyCardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [allocating, setAllocating] = useState<{ section: PartyCardSection; credit: OpenCredit } | null>(null)

  const load = useCallback(async () => {
    if (!isElectron || !activeCompanyId || !partyId) { setLoading(false); return }
    try {
      setCard(await subledgerDb.partyCard(activeCompanyId, partyId, localToday()))
      setError(null)
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [activeCompanyId, partyId])

  useEffect(() => { setLoading(true); load() }, [load])

  async function removeAllocation(id: string) {
    if (!confirm(t('Hapus alokasi ini? Tagihan dan pembayarannya akan kembali terbuka.', 'Remove this allocation? The invoice and the payment become open again.'))) return
    try { await subledgerDb.unallocate(id); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  const th: React.CSSProperties = { padding: '9px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '9px 12px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  const right: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
  const card_: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }
  const chip = (color: string, bg: string): React.CSSProperties => ({ marginLeft: 8, padding: '1px 7px', borderRadius: 10, fontSize: 10.5, fontWeight: 700, color, background: bg, whiteSpace: 'nowrap' })

  if (!isElectron) {
    return <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Fitur ini hanya tersedia di aplikasi desktop.', 'This feature is only available in the desktop app.')}</p>
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <Link to="/parties" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--brand)', textDecoration: 'none', fontWeight: 600 }}>
          <ArrowLeft size={14} /> {t('Pelanggan & Pemasok', 'Customers & Vendors')}
        </Link>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '6px 0 0' }}>{card?.party.name ?? '…'}</h1>
        {card && (
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            {t(TYPE_LABEL[card.party.type].id, TYPE_LABEL[card.party.type].en)} · {t('termin', 'terms')} {card.party.payment_terms_days} {t('hari', 'days')}
            {card.party.npwp ? ` · NPWP ${card.party.npwp}` : ''}
          </p>
        )}
      </div>

      {error && <div role="alert" style={{ padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}
      {loading && <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>}

      {!loading && card && card.sections.length === 0 && (
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>
          {t('Belum ada tagihan atau pembayaran yang dikaitkan ke pihak ini. Pilih pihak ini pada baris akun piutang/utang saat membuat jurnal.', 'No invoices or payments are linked to this party yet. Choose this party on a receivable/payable line when creating a journal entry.')}
        </p>
      )}

      {card?.sections.map(section => {
        const isAr = section.kind === 'AR'
        return (
          <section key={section.kind} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
              {isAr ? t('Piutang', 'Receivables') : t('Utang', 'Payables')}
            </h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              {([
                [isAr ? t('Piutang terbuka', 'Open receivable') : t('Utang terbuka', 'Open payable'), section.totals.open, 'var(--text-primary)'],
                [t('Lewat jatuh tempo', 'Overdue'), section.totals.overdue, section.totals.overdue > 0 ? 'var(--expense)' : 'var(--text-primary)'],
                [t('Pembayaran belum dialokasikan', 'Unapplied payments'), section.totals.unapplied, 'var(--brand)'],
              ] as [string, number, string][]).map(([label, value, color]) => (
                <div key={label} style={{ ...card_, padding: '12px 16px' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{formatIDR(value)}</div>
                </div>
              ))}
            </div>

            <div style={card_}>
              <div style={{ padding: '12px 16px', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Tagihan terbuka', 'Open invoices')}</div>
              {section.origins.length === 0 ? (
                <p style={{ margin: 0, padding: '0 16px 14px', fontSize: 13, color: 'var(--text-hint)' }}>{t('Tidak ada.', 'None.')}</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={th}>{t('Tanggal', 'Date')}</th><th style={th}>{t('Dokumen', 'Document')}</th><th style={th}>{t('Jatuh tempo', 'Due')}</th>
                      <th style={{ ...th, ...right }}>{t('Jumlah', 'Amount')}</th><th style={{ ...th, ...right }}>{t('Dialokasikan', 'Allocated')}</th><th style={{ ...th, ...right }}>{t('Sisa', 'Open')}</th>
                    </tr></thead>
                    <tbody>
                      {section.origins.map(o => (
                        <tr key={o.id}>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatDate(o.date)}</td>
                          <td style={td}>
                            {o.reference || o.entryNumber}
                            <span style={{ color: 'var(--text-hint)', fontSize: 11.5 }}> {o.reference ? `· ${o.entryNumber}` : ''}</span>
                            {!o.isPosted && <span style={chip('var(--pending)', 'var(--pending-bg)')}>{t('belum diposting', 'not posted')}</span>}
                          </td>
                          <td style={{ ...td, whiteSpace: 'nowrap', color: o.overdue ? 'var(--expense)' : 'var(--text-secondary)' }}>
                            {o.dueDate ? formatDate(o.dueDate) : '—'}
                            {o.overdue && <span style={chip('var(--expense)', 'var(--expense-bg)')}>{t(`${o.daysPastDue} hari`, `${o.daysPastDue} days`)}</span>}
                          </td>
                          <td style={{ ...td, ...right }}>{formatIDR(o.amount)}</td>
                          <td style={{ ...td, ...right }}>{o.allocated > 0 ? formatIDR(o.allocated) : '—'}</td>
                          <td style={{ ...td, ...right, fontWeight: 600 }}>{formatIDR(o.open)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div style={card_}>
              <div style={{ padding: '12px 16px', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                {isAr ? t('Penerimaan belum dialokasikan', 'Unapplied receipts') : t('Pembayaran belum dialokasikan', 'Unapplied payments')}
              </div>
              {section.credits.length === 0 ? (
                <p style={{ margin: 0, padding: '0 16px 14px', fontSize: 13, color: 'var(--text-hint)' }}>{t('Tidak ada.', 'None.')}</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={th}>{t('Tanggal', 'Date')}</th><th style={th}>{t('Dokumen', 'Document')}</th>
                      <th style={{ ...th, ...right }}>{t('Jumlah', 'Amount')}</th><th style={{ ...th, ...right }}>{t('Sisa', 'Open')}</th><th style={th}></th>
                    </tr></thead>
                    <tbody>
                      {section.credits.map(c => (
                        <tr key={c.id}>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatDate(c.date)}</td>
                          <td style={td}>
                            {c.entryNumber}{c.reference ? ` · ${c.reference}` : ''}
                            {!c.isPosted && <span style={chip('var(--pending)', 'var(--pending-bg)')}>{t('belum diposting', 'not posted')}</span>}
                          </td>
                          <td style={{ ...td, ...right }}>{formatIDR(c.amount)}</td>
                          <td style={{ ...td, ...right, fontWeight: 600 }}>{formatIDR(c.open)}</td>
                          <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <button
                              type="button"
                              disabled={!c.isPosted}
                              title={c.isPosted ? undefined : t('Posting entri ini dulu di daftar jurnal.', 'Post this entry in the journal list first.')}
                              onClick={() => setAllocating({ section, credit: c })}
                              style={{ padding: '5px 12px', borderRadius: 6, border: 'none', fontSize: 12.5, fontWeight: 600, background: c.isPosted ? 'var(--brand)' : 'var(--border)', color: c.isPosted ? '#fff' : 'var(--text-hint)', cursor: c.isPosted ? 'pointer' : 'not-allowed' }}
                            >
                              {t('Alokasikan', 'Allocate')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {section.allocations.length > 0 && (
              <details style={card_}>
                <summary style={{ padding: '12px 16px', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                  {t(`Riwayat alokasi (${section.allocations.length})`, `Allocation history (${section.allocations.length})`)}
                </summary>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={th}>{t('Tagihan', 'Invoice')}</th><th style={th}>{isAr ? t('Penerimaan', 'Receipt') : t('Pembayaran', 'Payment')}</th>
                      <th style={{ ...th, ...right }}>{t('Jumlah', 'Amount')}</th><th style={th}></th>
                    </tr></thead>
                    <tbody>
                      {section.allocations.map(a => (
                        <tr key={a.id}>
                          <td style={td}>{a.originReference || a.originEntryNumber} <span style={{ color: 'var(--text-hint)', fontSize: 11.5 }}>{formatDate(a.originDate)}</span></td>
                          <td style={td}>{a.settlingEntryNumber} <span style={{ color: 'var(--text-hint)', fontSize: 11.5 }}>{formatDate(a.settlingDate)}</span></td>
                          <td style={{ ...td, ...right }}>{formatIDR(a.amount)}</td>
                          <td style={{ ...td, textAlign: 'right' }}>
                            <button type="button" onClick={() => removeAllocation(a.id)} style={{ background: 'none', border: 'none', color: 'var(--expense)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>{t('Hapus', 'Remove')}</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </section>
        )
      })}

      {allocating && (
        <AllocateDialog
          kind={allocating.section.kind}
          credit={allocating.credit}
          invoices={allocating.section.origins.filter(o => o.isPosted)}
          onClose={() => setAllocating(null)}
          onDone={() => { setAllocating(null); load() }}
        />
      )}
    </div>
  )
}
