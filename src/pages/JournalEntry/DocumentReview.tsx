import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, FileText, Info, Plus } from 'lucide-react'
import type { Company } from '../../types/company.types'
import type { JournalEntry } from '../../types/transaction.types'
import type { Account } from '../../types/account.types'
import { AP_CONTROL, AR_CONTROL, partyFitsKind, type ControlKind, type Party } from '../../types/party.types'
import { accountDb, partyDb, withholdingDb, type DocumentKind, type DocumentReadResult, type DocumentWarning, type SuggestedAccount } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { matchParty } from '../../lib/partyMatch'
import { addDays } from '../../utils/date'
import { useCompanyStore } from '../../store/company.store'
import { PartyFormModal } from '../Parties/PartyFormModal'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { hasValidNpwp } from '../../../electron/withholding'
import { PPH_PAYABLE, PPH_PREPAID, type WithholdingType as CatalogType } from '../../types/withholding.types'
import { InfoTip } from '../../components/InfoTip'
import {
  buildPrefill, counterpartyFor, counterpartyParty, detectDirection, netOf, withholdingFor,
  type Direction, type JournalPrefill, type ReviewValues,
} from './documentDraft'

type ReadDoc = Extract<DocumentReadResult, { ok: true }>

type Props = {
  doc: ReadDoc
  company: Company | null
  entries: JournalEntry[]
  onCancel: () => void
  onContinue: (prefill: JournalPrefill) => void
}

const KIND_LABEL: Record<DocumentKind, { id: string; en: string }> = {
  faktur_pajak: { id: 'Faktur Pajak', en: 'Tax Invoice (Faktur Pajak)' },
  invoice: { id: 'Invoice / Tagihan', en: 'Invoice' },
  receipt: { id: 'Struk / Nota', en: 'Receipt' },
  unknown: { id: 'Jenis dokumen tidak dikenali', en: 'Unrecognised document type' },
}

const WARNING_TEXT: Record<DocumentWarning, { id: string; en: string }> = {
  date_not_found: { id: 'Tanggal tidak ditemukan — isi manual.', en: 'Date not found — please enter it manually.' },
  total_not_found: { id: 'Total tidak ditemukan — isi manual.', en: 'Total not found — please enter it manually.' },
  total_computed: {
    id: 'Total tidak tertulis di dokumen; dihitung dari subtotal + PPN.',
    en: 'No total printed on the document; it was calculated as subtotal + VAT.',
  },
  amounts_mismatch: {
    id: 'Subtotal + PPN tidak sama dengan Total (mungkin ada diskon, ongkos kirim, atau pembulatan). Periksa kembali.',
    en: 'Subtotal + VAT does not equal Total (a discount, shipping, or rounding may be involved). Please double-check.',
  },
}

const amountStr = (n: number | null) => (n === null ? '' : String(n))
const num = (s: string) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : 0)

export function DocumentReview({ doc, company, entries, onCancel, onContinue }: Props) {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const { parsed } = doc

  // Remembered separately so the hint can say whether the side was detected or guessed.
  const [detected] = useState<Direction | null>(() => detectDirection(parsed, company))
  const [values, setValues] = useState<ReviewValues>(() => {
    const direction = detected ?? 'purchase'
    return {
      date: parsed.date ?? '',
      number: parsed.number ?? '',
      counterparty: counterpartyFor(parsed, direction),
      direction,
      subtotal: amountStr(parsed.subtotal),
      ppn: amountStr(parsed.ppn),
      total: amountStr(parsed.total),
      partyId: '',
      dueDate: parsed.dueDate ?? '',
      whTypeId: '',
      whBase: '',
    }
  })
  const [showText, setShowText] = useState(false)
  // PPh withheld on the document. The catalog is read only once the user asks for it (reading creates it).
  const [withhold, setWithhold] = useState(false)
  const [whTypes, setWhTypes] = useState<CatalogType[]>([])
  const [whError, setWhError] = useState<string | null>(null)

  // Saved customers/vendors and the chart of accounts: needed to link the document to a
  // party, to know whether a receivable/payable account exists, and to suggest accounts.
  const [parties, setParties] = useState<Party[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [creatingParty, setCreatingParty] = useState(false)
  const [suggested, setSuggested] = useState<SuggestedAccount | null>(null)
  // Once the user picks a party themselves we stop auto-matching, so a later direction
  // toggle or list refresh never overrides their choice.
  const partyTouched = useRef(false)

  useEffect(() => {
    if (!isElectron || !activeCompanyId) return
    Promise.all([partyDb.list(activeCompanyId), accountDb.list(activeCompanyId)])
      .then(([p, a]) => { setParties(p); setAccounts(a) })
      .catch(() => { /* optional enrichment: the review still works without it */ })
  }, [activeCompanyId])

  const set = (patch: Partial<ReviewValues>) => setValues(v => ({ ...v, ...patch }))
  const setDirection = (direction: Direction) => {
    partyTouched.current = false
    set({ direction, counterparty: counterpartyFor(parsed, direction), partyId: '' })
  }

  const kind: ControlKind = values.direction === 'purchase' ? 'AP' : 'AR'
  const controlAvailable = accounts.some(a => a.sub_type === (kind === 'AP' ? AP_CONTROL : AR_CONTROL) && a.is_active !== 0)
  // A till receipt is paid on the spot — nothing is owed, so no party/due date.
  const showParty = controlAvailable && parsed.kind !== 'receipt'

  const counterparty = counterpartyParty(parsed, values.direction)
  const match = useMemo(
    () => matchParty(parties, { name: counterparty.name, npwp: counterparty.npwp }),
    [parties, counterparty.name, counterparty.npwp],
  )
  useEffect(() => {
    if (partyTouched.current || !showParty) return
    setValues(v => ({ ...v, partyId: match && match.by !== 'similar' ? match.party.id : '' }))
  }, [match, showParty])

  const chosenParty = parties.find(p => p.id === values.partyId)

  const pphTag = values.direction === 'purchase' ? PPH_PAYABLE : PPH_PREPAID
  const pphAccountAvailable = accounts.some(a => a.sub_type === pphTag && a.is_active !== 0 && !a.is_header)
  function toggleWithhold(on: boolean) {
    setWithhold(on)
    if (!on) { set({ whTypeId: '', whBase: '' }); return }
    if (isElectron && activeCompanyId && whTypes.length === 0) {
      withholdingDb.types(activeCompanyId).then(setWhTypes).catch(err => setWhError(String(err?.message ?? err)))
    }
  }
  const whType = whTypes.find(x => x.id === values.whTypeId)
  const whHasNpwp = chosenParty ? hasValidNpwp(chosenParty.npwp) : hasValidNpwp(counterpartyParty(parsed, values.direction).npwp)
  const whChoice = withhold && whType ? withholdingFor(values, whType, whHasNpwp) : null
  useEffect(() => {
    if (!isElectron || !activeCompanyId || !values.partyId) { setSuggested(null); return }
    let stale = false
    partyDb.suggestAccount(activeCompanyId, values.partyId, values.direction === 'purchase' ? 'DEBIT' : 'CREDIT')
      .then(a => { if (!stale) setSuggested(a) })
      .catch(() => { if (!stale) setSuggested(null) })
    return () => { stale = true }
  }, [activeCompanyId, values.partyId, values.direction])

  const total = num(values.total)
  const mismatch =
    values.subtotal.trim() !== '' && total > 0 && Math.abs(num(values.subtotal) + num(values.ppn) - total) > 1
  const duplicate = values.number.trim()
    ? entries.find(e => e.reference && e.reference.trim() === values.number.trim())
    : undefined
  // With the PPh box ticked, a valid type and amount are required: a half-filled choice would silently book no tax.
  const canContinue = values.date !== '' && total > 0 && !(withhold && !whChoice)

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
    color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box',
  }
  const labelStyle: React.CSSProperties = {
    fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block',
  }
  const noteStyle = (color: string, bg: string): React.CSSProperties => ({
    display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 14px', borderRadius: 8,
    fontSize: 12.5, color, background: bg, border: `1px solid ${color}`,
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
          {t('Hasil Pembacaan Dokumen', 'Document Reading Result')}
        </h2>
        <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <FileText size={14} />
          {doc.fileName} · {t(KIND_LABEL[parsed.kind].id, KIND_LABEL[parsed.kind].en)} · {doc.pageCount} {t('halaman', 'page(s)')}
        </p>
      </div>

      <div style={noteStyle('var(--brand)', 'var(--brand-light)')}>
        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          {t(
            'Dibaca langsung di komputer ini — dokumen tidak diunggah ke mana pun. Hasil bacaan bisa keliru, jadi periksa dan koreksi sebelum lanjut.',
            'Read directly on this computer — the document is not uploaded anywhere. Reading can be wrong, so please check and correct the values before continuing.',
          )}
        </span>
      </div>

      {parsed.warnings.map(w => (
        <div key={w} style={noteStyle('var(--pending)', 'var(--pending-bg)')}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t(WARNING_TEXT[w].id, WARNING_TEXT[w].en)}</span>
        </div>
      ))}
      {mismatch && !parsed.warnings.includes('amounts_mismatch') && (
        <div style={noteStyle('var(--pending)', 'var(--pending-bg)')}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t(WARNING_TEXT.amounts_mismatch.id, WARNING_TEXT.amounts_mismatch.en)}</span>
        </div>
      )}
      {duplicate && (
        <div style={noteStyle('var(--expense)', 'var(--expense-bg)')}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            {t(
              `Sudah ada jurnal dengan referensi yang sama (${duplicate.entry_number}). Pastikan dokumen ini belum dicatat.`,
              `A journal entry with the same reference already exists (${duplicate.entry_number}). Make sure this document has not been recorded yet.`,
            )}
          </span>
        </div>
      )}

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <label style={labelStyle}>{t('Jenis transaksi', 'Transaction type')}</label>
          <div style={{ display: 'inline-flex', gap: 4, background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
            {([['purchase', 'Pembelian', 'Purchase'], ['sale', 'Penjualan', 'Sale']] as [Direction, string, string][]).map(([dir, id, en]) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirection(dir)}
                style={{
                  padding: '6px 18px', borderRadius: 6, border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  background: values.direction === dir ? 'var(--brand)' : 'transparent',
                  color: values.direction === dir ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {t(id, en)}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: detected ? 'var(--text-hint)' : 'var(--pending)', marginTop: 6 }}>
            {detected
              ? t('Terdeteksi otomatis dari data perusahaan aktif.', 'Detected automatically from the active company details.')
              : t(
                  'Tidak bisa dipastikan dari dokumen — pilih sesuai posisi perusahaan Anda (membeli atau menjual).',
                  'Could not be determined from the document — choose according to whether your company is buying or selling.',
                )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 16 }}>
          <div>
            <label style={labelStyle}>{t('Tanggal *', 'Date *')}</label>
            <input type="date" value={values.date} onChange={e => set({ date: e.target.value })} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('No. Dokumen', 'Document No.')}</label>
            <input type="text" value={values.number} onChange={e => set({ number: e.target.value })} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>
              {values.direction === 'purchase' ? t('Pemasok / Penjual', 'Supplier / Seller') : t('Pelanggan / Pembeli', 'Customer / Buyer')}
            </label>
            <input type="text" value={values.counterparty} onChange={e => set({ counterparty: e.target.value })} style={inputStyle} />
          </div>
        </div>

        {showParty && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 16 }}>
              <div>
                <label style={labelStyle}>
                  {kind === 'AP' ? t('Catat sebagai utang kepada pemasok', 'Record as payable to vendor') : t('Catat sebagai piutang dari pelanggan', 'Record as receivable from customer')}
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select
                    value={values.partyId}
                    onChange={e => { partyTouched.current = true; set({ partyId: e.target.value }) }}
                    aria-label={kind === 'AP' ? t('Pemasok terdaftar', 'Saved vendor') : t('Pelanggan terdaftar', 'Saved customer')}
                    style={inputStyle}
                  >
                    <option value="">{t('— Belum dipilih —', '— None selected —')}</option>
                    {parties.filter(p => p.id === values.partyId || (p.is_active === 1 && partyFitsKind(p, kind))).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <button
                    type="button"
                    onClick={() => setCreatingParty(true)}
                    style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', background: 'none', border: '1px dashed var(--brand)', borderRadius: 6, padding: '4px 12px', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
                  >
                    <Plus size={13} /> {t('Baru', 'New')}
                  </button>
                </div>
              </div>
              <div>
                <label style={labelStyle}>{t('Jatuh tempo', 'Due date')}</label>
                <input type="date" value={values.dueDate} onChange={e => set({ dueDate: e.target.value })} style={inputStyle} />
              </div>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-hint)', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {chosenParty && match && match.by !== 'similar' && match.party.id === chosenParty.id && (
                <span>{match.by === 'npwp' ? t('Cocok otomatis berdasarkan NPWP.', 'Matched automatically by NPWP.') : t('Cocok otomatis berdasarkan nama.', 'Matched automatically by name.')}</span>
              )}
              {!chosenParty && match?.by === 'similar' && (
                <span style={{ color: 'var(--pending)' }}>
                  {t(`Mirip dengan "${match.party.name}" — `, `Similar to "${match.party.name}" — `)}
                  <button type="button" onClick={() => { partyTouched.current = true; set({ partyId: match.party.id }) }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', fontSize: 12 }}>
                    {t('gunakan', 'use it')}
                  </button>
                </span>
              )}
              {!chosenParty && !match && (counterparty.name || counterparty.npwp) && (
                <span>{t('Pihak ini belum terdaftar. Pilih yang ada atau klik "Baru" — nama dan NPWP dari dokumen sudah terisi.', 'This party is not saved yet. Pick an existing one or click "New" — the name and NPWP from the document are pre-filled.')}</span>
              )}
              {chosenParty && values.dueDate === '' && values.date && (
                <span>{t(`Jatuh tempo kosong: otomatis ${addDays(values.date, chosenParty.payment_terms_days)} (termin ${chosenParty.payment_terms_days} hari).`, `Due date empty: automatically ${addDays(values.date, chosenParty.payment_terms_days)} (${chosenParty.payment_terms_days}-day terms).`)}</span>
              )}
              {parsed.dueDate && values.dueDate === parsed.dueDate && <span>{t('Jatuh tempo dibaca dari dokumen.', 'Due date was read from the document.')}</span>}
              {suggested && (
                <span style={{ color: 'var(--brand)' }}>
                  {t(
                    `Akun biasa untuk pihak ini: ${suggested.code} — ${suggested.name} (dipakai di ${suggested.uses} jurnal). Akan diisi otomatis.`,
                    `Usual account for this party: ${suggested.code} — ${suggested.name} (used in ${suggested.uses} journal(s)). It will be filled in.`,
                  )}
                </span>
              )}
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, alignItems: 'end' }}>
          {([
            ['subtotal', 'Subtotal / DPP', 'Subtotal / tax base'],
            ['ppn', 'PPN', 'VAT (PPN)'],
            ['total', 'Total *', 'Total *'],
          ] as [keyof ReviewValues, string, string][]).map(([key, id, en]) => (
            <div key={key}>
              <label style={labelStyle}>{t(id, en)}</label>
              <input
                type="number"
                value={values[key]}
                onChange={e => set({ [key]: e.target.value } as Partial<ReviewValues>)}
                style={{ ...inputStyle, textAlign: 'right' }}
              />
              <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 4, textAlign: 'right' }}>
                {values[key] !== '' ? formatIDR(num(values[key])) : '—'}
              </div>
            </div>
          ))}
        </div>

        {/* PPh withheld on this document */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', cursor: pphAccountAvailable ? 'pointer' : 'not-allowed' }}>
            <input type="checkbox" checked={withhold} disabled={!pphAccountAvailable} onChange={e => toggleWithhold(e.target.checked)} />
            {values.direction === 'purchase'
              ? t('Potong PPh 23 / 4(2) atas pembelian ini', 'Withhold PPh 23 / 4(2) on this purchase')
              : t('Pelanggan memotong PPh 23 / 4(2) atas penjualan ini', 'The customer withholds PPh 23 / 4(2) on this sale')}
            <InfoTip id="journal.withhold" />
          </label>
          {!pphAccountAvailable && (
            <span style={{ fontSize: 12, color: 'var(--pending)' }}>
              {values.direction === 'purchase'
                ? t('Belum ada akun yang ditandai "Utang PPh (dipotong)". Tandai satu akun di Bagan Akun dulu.', 'No account is tagged "PPh payable (withheld)" yet. Tag one in the Chart of Accounts first.')
                : t('Belum ada akun yang ditandai "PPh dibayar dimuka". Tandai satu akun di Bagan Akun dulu.', 'No account is tagged "Prepaid PPh" yet. Tag one in the Chart of Accounts first.')}
            </span>
          )}
          {withhold && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 16 }}>
                <div>
                  <label style={labelStyle}>{t('Jenis pemotongan', 'Withholding type')}</label>
                  <select value={values.whTypeId} onChange={e => set({ whTypeId: e.target.value })} style={inputStyle} aria-label={t('Jenis pemotongan', 'Withholding type')}>
                    <option value="">{t('— Pilih jenis —', '— Choose a type —')}</option>
                    {whTypes.filter(x => x.is_active === 1).map(x => (
                      <option key={x.id} value={x.id} disabled={x.rate === null}>{x.name}{x.rate === null ? ` (${t('tarif belum diisi', 'rate not set')})` : ` — ${x.rate}%`}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>{t('DPP pemotongan', 'Withholding base')}</label>
                  <input type="number" min={0} value={values.whBase} placeholder={String(netOf(values) || '')} onChange={e => set({ whBase: e.target.value })} style={{ ...inputStyle, textAlign: 'right' }} />
                </div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-hint)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                {whChoice && (
                  <span style={{ color: 'var(--text-primary)' }}>
                    PPh = {formatIDR(whChoice.base)} × {Math.round(whChoice.ratePercent * 10000) / 10000}% = <b>{formatIDR(whChoice.tax)}</b>
                    {' · '}{values.direction === 'purchase' ? t('dibayar ke pemasok', 'payable to the vendor') : t('diterima dari pelanggan', 'received from the customer')}: <b>{formatIDR(num(values.total) - whChoice.tax)}</b>
                  </span>
                )}
                {whType && !whChoice && values.whTypeId && <span style={{ color: 'var(--pending)' }}>{t('PPh tidak bisa dihitung: periksa DPP, atau tarifnya terlalu besar untuk total dokumen.', 'The tax cannot be calculated: check the base, or the rate is too large for the document total.')}</span>}
                {whType && !whHasNpwp && whType.non_npwp_multiplier > 1 && <span style={{ color: 'var(--pending)' }}>{t(`Pihak ini tidak punya NPWP yang valid: tarif dikali ${whType.non_npwp_multiplier}.`, `This party has no valid NPWP: the rate is multiplied by ${whType.non_npwp_multiplier}.`)}</span>}
                {!chosenParty && <span style={{ color: 'var(--pending)' }}>{t('Pilih pemasok/pelanggan terdaftar di atas agar NPWP-nya tercatat pada bukti potong.', 'Choose a saved vendor/customer above so the NPWP is recorded on the withholding slip.')}</span>}
                {whError && <span style={{ color: 'var(--expense)' }}>{whError}</span>}
              </div>
            </>
          )}
        </div>
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10 }}>
        <button
          type="button"
          onClick={() => setShowText(s => !s)}
          style={{ width: '100%', textAlign: 'left', padding: '12px 20px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}
        >
          {showText ? '▾' : '▸'} {t('Teks yang terbaca dari dokumen', 'Text read from the document')}
        </button>
        {showText && (
          <pre style={{ margin: 0, padding: '0 20px 16px', fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', maxHeight: 280, overflow: 'auto' }}>
            {doc.lines.join('\n')}
          </pre>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button
          type="button"
          onClick={onCancel}
          style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
        >
          {t('Batal', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={!canContinue}
          onClick={() => onContinue(buildPrefill(values, { token: doc.token, fileName: doc.fileName }, t, {
            kind: parsed.kind,
            controlAvailable,
            partyName: chosenParty?.name,
            suggested,
            withholding: whChoice,
          }))}
          style={{
            padding: '8px 20px', border: 'none', borderRadius: 7, fontSize: 13, fontWeight: 600,
            background: canContinue ? 'var(--brand)' : 'var(--border)',
            color: canContinue ? '#fff' : 'var(--text-hint)',
            cursor: canContinue ? 'pointer' : 'not-allowed',
          }}
        >
          {t('Lanjut ke Jurnal', 'Continue to Journal')}
        </button>
      </div>
      {creatingParty && activeCompanyId && (
        <PartyFormModal
          companyId={activeCompanyId}
          defaultType={kind === 'AP' ? 'VENDOR' : 'CUSTOMER'}
          initialName={counterparty.name ?? ''}
          initialNpwp={counterparty.npwp ?? ''}
          onClose={() => setCreatingParty(false)}
          onSaved={party => {
            partyTouched.current = true
            setParties(prev => [...prev.filter(p => p.id !== party.id), party])
            set({ partyId: party.id })
            setCreatingParty(false)
          }}
        />
      )}
    </div>
  )
}
