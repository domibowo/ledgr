import { Fragment } from 'react'
import { Trash2, Plus } from 'lucide-react'
import { Account } from '../../types/account.types'
import { partyFitsKind, type ControlKind, type Party } from '../../types/party.types'
import { addDays } from '../../utils/date'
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
}

const smallInput: React.CSSProperties = {
  padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
  color: 'var(--text-primary)', fontSize: 12.5, outline: 'none', boxSizing: 'border-box',
}

export function JournalRow({ line, accounts, onChange, onRemove, canRemove, controlKind, parties, entryDate, onCreateParty, hideDueDate }: Props) {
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
    <tr style={{ borderBottom: controlKind ? 'none' : '1px solid var(--border)' }}>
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
    </Fragment>
  )
}
