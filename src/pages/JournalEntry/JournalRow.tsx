import { Fragment } from 'react'
import { Trash2, Plus } from 'lucide-react'
import { Account } from '../../types/account.types'
import { partyFitsKind, type ControlKind, type Party } from '../../types/party.types'
import { addDays } from '../../utils/date'
import { formatIDR } from '../../utils/currency'
import type { WithholdingDirection, WithholdingType } from '../../types/withholding.types'
// Pure rate maths shared with the main process.
import { computeTax, effectiveRate, hasValidNpwp } from '../../../electron/withholding'
import { useTranslation } from '../../lib/i18n'

export type FormLine = {
  id: string
  account_id: string
  type: 'DEBIT' | 'CREDIT'
  amount: string
  description: string
  /** Customer/vendor id — only used on receivable/payable control accounts. '' = none. */
  party_id: string
  /** '' = automatic: entry date + the party's payment terms, resolved when saving. */
  due_date: string
  /** PPh withholding details — only on a line of a PPh-tagged account. */
  wh_type_id?: string
  wh_base?: string
  wh_party_id?: string
}

type Props = {
  line: FormLine
  accounts: Account[]
  onChange: (updated: FormLine) => void
  onRemove: () => void
  canRemove: boolean
  /** Set when the chosen account is a receivable/payable control account. */
  controlKind: ControlKind | null
  parties: Party[]
  entryDate: string
  /** Omit to hide the "New" party button. */
  onCreateParty?: () => void
  /** Hide the due-date input (e.g. recurring templates derive it from the party's terms). */
  hideDueDate?: boolean
  /** Set when the chosen account is a PPh account: shows the withholding details. */
  whDirection?: WithholdingDirection | null
  whTypes?: WithholdingType[]
  /** Party suggested for the withholding (the entry's receivable/payable party). */
  defaultPartyId?: string
}

const smallInput: React.CSSProperties = {
  padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
  color: 'var(--text-primary)', fontSize: 12.5, outline: 'none', boxSizing: 'border-box',
}

export function JournalRow({ line, accounts, onChange, onRemove, canRemove, controlKind, parties, entryDate, onCreateParty, hideDueDate, whDirection, whTypes = [], defaultPartyId }: Props) {
  const { t } = useTranslation()
  const set = (patch: Partial<FormLine>) => onChange({ ...line, ...patch })

  const selectedParty = parties.find(p => p.id === line.party_id)
  // Active parties of the right kind, plus the current choice even if it no longer qualifies.
  const partyOptions = controlKind
    ? parties.filter(p => p.id === line.party_id || (p.is_active === 1 && partyFitsKind(p, controlKind)))
    : []
  const autoDue = selectedParty && entryDate ? addDays(entryDate, selectedParty.payment_terms_days) : ''
  const partyLabel = controlKind === 'AP' ? t('Pemasok', 'Vendor') : t('Pelanggan', 'Customer')

  return (
    <Fragment>
    <tr style={{ borderBottom: controlKind || whDirection ? 'none' : '1px solid var(--border)' }}>
      <td style={{ padding: '8px 10px' }}>
        <select
          value={line.account_id}
          onChange={e => set({ account_id: e.target.value })}
          style={{
            width: '100%',
            padding: '6px 8px',
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'var(--card-bg)',
            color: 'var(--text-primary)',
            fontSize: 13,
            outline: 'none',
          }}
        >
          <option value="">{t('— Pilih Akun —', '— Select Account —')}</option>
          {accounts.map(a => (
            <option key={a.id} value={a.id}>
              {a.code} — {a.name}
            </option>
          ))}
        </select>
      </td>
      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
        <div style={{ display: 'flex', borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border)' }}>
          {(['DEBIT', 'CREDIT'] as const).map(lineType => (
            <button
              key={lineType}
              type="button"
              onClick={() => set({ type: lineType })}
              style={{
                flex: 1,
                padding: '6px 10px',
                fontSize: 12,
                fontWeight: 600,
                border: 'none',
                cursor: 'pointer',
                background: line.type === lineType ? 'var(--brand)' : 'var(--card-bg)',
                color: line.type === lineType ? '#fff' : 'var(--text-secondary)',
                transition: 'background 0.15s',
              }}
            >
              {lineType === 'DEBIT' ? t('Debit', 'Debit') : t('Kredit', 'Credit')}
            </button>
          ))}
        </div>
      </td>
      <td style={{ padding: '8px 10px' }}>
        <input
          type="number"
          min={0}
          value={line.amount}
          onChange={e => set({ amount: e.target.value })}
          placeholder="0"
          style={{
            width: '100%',
            padding: '6px 8px',
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'var(--card-bg)',
            color: 'var(--text-primary)',
            fontSize: 13,
            outline: 'none',
            textAlign: 'right',
            boxSizing: 'border-box',
          }}
        />
      </td>
      <td style={{ padding: '8px 10px' }}>
        <input
          type="text"
          value={line.description}
          onChange={e => set({ description: e.target.value })}
          placeholder={t('Keterangan baris (opsional)', 'Line description (optional)')}
          style={{
            width: '100%',
            padding: '6px 8px',
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'var(--card-bg)',
            color: 'var(--text-primary)',
            fontSize: 13,
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
      </td>
      <td style={{ padding: '8px 10px', textAlign: 'center' }}>
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          title={t('Hapus baris', 'Delete line')}
          style={{
            background: 'none',
            border: 'none',
            cursor: canRemove ? 'pointer' : 'not-allowed',
            color: canRemove ? 'var(--expense)' : 'var(--text-hint)',
            padding: 4,
            borderRadius: 4,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Trash2 size={15} />
        </button>
      </td>
    </tr>
    {controlKind && (
      <tr style={{ borderBottom: '1px solid var(--border)' }}>
        <td colSpan={5} style={{ padding: '0 10px 10px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 10px', background: 'var(--page-bg)', borderRadius: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{partyLabel}</label>
            <select
              value={line.party_id}
              onChange={e => set({ party_id: e.target.value })}
              aria-label={partyLabel}
              style={{ ...smallInput, minWidth: 220 }}
            >
              <option value="">{t('— Pilih —', '— Select —')}</option>
              {partyOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {onCreateParty && (
              <button
                type="button"
                onClick={onCreateParty}
                style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: '1px dashed var(--brand)', borderRadius: 6, padding: '4px 10px', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                <Plus size={13} />
                {t('Baru', 'New')}
              </button>
            )}

            {!hideDueDate && (
              <>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 8 }}>{t('Jatuh tempo', 'Due date')}</label>
                <input
                  type="date"
                  value={line.due_date}
                  onChange={e => set({ due_date: e.target.value })}
                  aria-label={t('Jatuh tempo', 'Due date')}
                  style={smallInput}
                />
                {line.due_date === '' && autoDue && (
                  <span style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>
                    {t(`otomatis: ${autoDue} (termin ${selectedParty!.payment_terms_days} hari)`, `automatic: ${autoDue} (${selectedParty!.payment_terms_days}-day terms)`)}
                  </span>
                )}
              </>
            )}
            {!line.party_id && (
              <span style={{ fontSize: 11.5, color: 'var(--pending)' }}>
                {controlKind === 'AR'
                  ? t('Pilih pelanggan agar tagihan ini masuk ke aging piutang.', 'Choose a customer so this lands in receivables aging.')
                  : t('Pilih pemasok agar tagihan ini masuk ke aging hutang.', 'Choose a vendor so this lands in payables aging.')}
              </span>
            )}
          </div>
        </td>
      </tr>
    )}
    {whDirection && (() => {
      const type = whTypes.find(x => x.id === line.wh_type_id)
      const partyId = line.wh_party_id || defaultPartyId || ''
      const whParty = parties.find(p => p.id === partyId)
      const base = parseFloat(line.wh_base ?? '') || 0
      const knownNpwp = whParty ? hasValidNpwp(whParty.npwp) : true
      const rate = type && type.rate !== null ? effectiveRate(type.rate, type.non_npwp_multiplier, knownNpwp) : null
      const tax = rate !== null ? computeTax(base, rate) : 0
      const wrongSide = (whDirection === 'WITHHELD' && line.type === 'DEBIT') || (whDirection === 'RECEIVED' && line.type === 'CREDIT')
      return (
        <tr style={{ borderBottom: '1px solid var(--border)' }}>
          <td colSpan={5} style={{ padding: '0 10px 10px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 10px', background: 'var(--page-bg)', borderRadius: 6 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{whDirection === 'WITHHELD' ? t('PPh dipotong', 'Tax withheld') : t('PPh dipotong pelanggan', 'Tax withheld by customer')}</label>
              <select value={line.wh_type_id ?? ''} onChange={e => set({ wh_type_id: e.target.value })} aria-label={t('Jenis pemotongan', 'Withholding type')} style={{ ...smallInput, minWidth: 240, maxWidth: 360 }}>
                <option value="">{t('— Jenis pemotongan —', '— Withholding type —')}</option>
                {whTypes.filter(x => x.is_active === 1 || x.id === line.wh_type_id).map(x => (
                  <option key={x.id} value={x.id} disabled={x.rate === null}>{x.name}{x.rate === null ? ` — ${t('tarif belum diisi', 'rate not set')}` : ` (${x.rate}%)`}</option>
                ))}
              </select>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>DPP</label>
              <input type="number" min={0} value={line.wh_base ?? ''} onChange={e => set({ wh_base: e.target.value })} aria-label="DPP" placeholder="0" style={{ ...smallInput, width: 130, textAlign: 'right' }} />
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{whDirection === 'WITHHELD' ? t('Dipotong dari', 'Withheld from') : t('Pemotong', 'Withheld by')}</label>
              <select value={partyId} onChange={e => set({ wh_party_id: e.target.value })} aria-label={t('Pihak pada PPh', 'Party on the tax')} style={{ ...smallInput, minWidth: 180 }}>
                <option value="">{t('— Pilih —', '— Select —')}</option>
                {parties.filter(p => p.is_active === 1 || p.id === partyId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '6px 10px 0', fontSize: 11.5, color: 'var(--text-hint)' }}>
              {rate !== null && base > 0 && (
                <>
                  <span>PPh = DPP × {rate}% = <b style={{ color: 'var(--text-primary)' }}>{formatIDR(tax)}</b></span>
                  {tax > 0 && Math.abs(tax - (parseFloat(line.amount) || 0)) > 0.005 && (
                    <button type="button" onClick={() => set({ amount: String(tax) })} style={{ background: 'none', border: '1px solid var(--brand)', borderRadius: 5, padding: '2px 8px', color: 'var(--brand)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}>
                      {t('Isi jumlah baris', 'Use as line amount')}
                    </button>
                  )}
                </>
              )}
              {type && whParty && !knownNpwp && type.non_npwp_multiplier > 1 && <span style={{ color: 'var(--pending)' }}>{t(`${whParty.name} tidak punya NPWP yang valid: tarif dikali ${type.non_npwp_multiplier}.`, `${whParty.name} has no valid NPWP: the rate is multiplied by ${type.non_npwp_multiplier}.`)}</span>}
              {!line.wh_type_id && <span style={{ color: 'var(--pending)' }}>{t('Pilih jenis pemotongan agar PPh ini tercatat di rekap bukti potong.', 'Choose a withholding type so this tax is recorded in the proof-of-withholding recap.')}</span>}
              {wrongSide && <span style={{ color: 'var(--expense)' }}>{whDirection === 'WITHHELD' ? t('PPh yang dipotong dicatat di sisi Kredit.', 'Tax withheld is booked on the Credit side.') : t('PPh dipotong pelanggan dicatat di sisi Debit.', 'Tax withheld by a customer is booked on the Debit side.')}</span>}
            </div>
          </td>
        </tr>
      )
    })()}
    </Fragment>
  )
}
