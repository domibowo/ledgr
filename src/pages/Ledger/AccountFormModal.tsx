import { useState } from 'react'
import { X } from 'lucide-react'
import type { Account, AccountType, NormalBalance } from '../../types/account.types'
import { useTranslation } from '../../lib/i18n'

type Props = {
  account?: Account
  onSave: (account: Account) => void
  onClose: () => void
}

const ACCOUNT_TYPES: { value: AccountType; id: string; en: string; normal: NormalBalance }[] = [
  { value: 'ASSET', id: 'Aset', en: 'Asset', normal: 'DEBIT' },
  { value: 'LIABILITY', id: 'Kewajiban', en: 'Liability', normal: 'CREDIT' },
  { value: 'EQUITY', id: 'Ekuitas', en: 'Equity', normal: 'CREDIT' },
  { value: 'INCOME', id: 'Pendapatan', en: 'Income', normal: 'CREDIT' },
  { value: 'EXPENSE', id: 'Beban', en: 'Expense', normal: 'DEBIT' },
]

// Reserved sub_type values the app looks for when computing reports
// (electron/ipc/reports.ts queryPpn / queryCashFlow) and for the receivable/payable
// sub-ledger (AR_CONTROL / AP_CONTROL, see electron/subledger.ts). Only shown for the
// account types they actually apply to.
const SPECIAL_SUBTYPE_OPTIONS: Partial<Record<AccountType, { value: string; id: string; en: string }[]>> = {
  LIABILITY: [
    { value: '', id: '(Tidak ada)', en: '(None)' },
    { value: 'PPN_KELUARAN', id: 'PPN Keluaran (Utang PPN)', en: 'Output VAT (VAT Payable)' },
    { value: 'AP_CONTROL', id: 'Utang Usaha (dilacak per pemasok)', en: 'Accounts Payable (tracked per vendor)' },
    { value: 'PPH_PAYABLE', id: 'Utang PPh (PPh 23/4(2) yang dipotong)', en: 'Income tax payable (PPh 23/4(2) withheld)' },
  ],
  ASSET: [
    { value: '', id: '(Tidak ada)', en: '(None)' },
    { value: 'PPN_MASUKAN', id: 'PPN Masukan (Piutang PPN)', en: 'Input VAT (VAT Receivable)' },
    { value: 'CASH_BANK', id: 'Kas & Bank', en: 'Cash & Bank' },
    { value: 'AR_CONTROL', id: 'Piutang Usaha (dilacak per pelanggan)', en: 'Accounts Receivable (tracked per customer)' },
    { value: 'PPH_PREPAID', id: 'PPh dibayar dimuka (dipotong pelanggan)', en: 'Prepaid income tax (withheld by customers)' },
  ],
}

function makeId() {
  return 'a-' + Math.random().toString(36).slice(2)
}

export function AccountFormModal({ account, onSave, onClose }: Props) {
  const { t } = useTranslation()
  const [code, setCode] = useState(account?.code ?? '')
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'ASSET')
  const [subType, setSubType] = useState(account?.sub_type ?? '')
  const [description, setDescription] = useState(account?.description ?? '')
  const [isActive, setIsActive] = useState(account ? account.is_active === 1 : true)

  const normalBalance = ACCOUNT_TYPES.find(at => at.value === type)?.normal ?? 'DEBIT'
  const specialOptions = SPECIAL_SUBTYPE_OPTIONS[type]
  const canSave = code.trim() !== '' && name.trim() !== ''

  function handleTypeChange(next: AccountType) {
    setType(next)
    if (!SPECIAL_SUBTYPE_OPTIONS[next]?.some(o => o.value === subType)) setSubType('')
  }

  function handleSave() {
    if (!canSave) return
    onSave({
      id: account?.id ?? makeId(),
      company_id: 'c-1',
      code: code.trim(),
      name: name.trim(),
      type,
      sub_type: subType || undefined,
      normal_balance: normalBalance,
      description: description.trim() || undefined,
      is_header: account?.is_header ?? 0,
      is_active: isActive ? 1 : 0,
      created_at: account?.created_at ?? new Date().toISOString(),
    })
  }

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px',
    border: '1px solid var(--border)',
    borderRadius: 6,
    background: 'var(--card-bg)',
    color: 'var(--text-primary)',
    fontSize: 13,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  }

  const labelStyle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--text-secondary)',
    marginBottom: 4,
    display: 'block',
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        background: 'rgba(0,0,0,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div style={{
        background: 'var(--card-bg)', border: '1px solid var(--border)',
        borderRadius: 12, width: 480, padding: 24,
        display: 'flex', flexDirection: 'column', gap: 20,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            {account ? t('Edit Akun', 'Edit Account') : t('Tambah Akun Baru', 'Add New Account')}
          </h2>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div>
            <label style={labelStyle}>{t('Kode Akun *', 'Account Code *')}</label>
            <input type="text" value={code} onChange={e => setCode(e.target.value)} placeholder="1-1001" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Tipe Akun *', 'Account Type *')}</label>
            <select value={type} onChange={e => handleTypeChange(e.target.value as AccountType)} style={inputStyle}>
              {ACCOUNT_TYPES.map(at => <option key={at.value} value={at.value}>{t(at.id, at.en)}</option>)}
            </select>
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Nama Akun *', 'Account Name *')}</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('Nama akun', 'Account name')} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Saldo Normal', 'Normal Balance')}</label>
            <input type="text" value={normalBalance === 'DEBIT' ? t('Debit', 'Debit') : t('Kredit', 'Credit')} readOnly style={{ ...inputStyle, color: 'var(--text-hint)', cursor: 'default' }} />
          </div>
          {specialOptions && (
            <div>
              <label style={labelStyle}>{t('Klasifikasi Khusus', 'Special Classification')}</label>
              <select value={subType} onChange={e => setSubType(e.target.value)} style={inputStyle}>
                {specialOptions.map(o => <option key={o.value} value={o.value}>{t(o.id, o.en)}</option>)}
              </select>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 20 }}>
            <input
              type="checkbox"
              id="is-active"
              checked={isActive}
              onChange={e => setIsActive(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--brand)', cursor: 'pointer' }}
            />
            <label htmlFor="is-active" style={{ ...labelStyle, margin: 0, cursor: 'pointer' }}>{t('Akun Aktif', 'Active Account')}</label>
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Deskripsi', 'Description')}</label>
            <input type="text" value={description} onChange={e => setDescription(e.target.value)} placeholder={t('Deskripsi akun (opsional)', 'Account description (optional)')} style={inputStyle} />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            {t('Batal', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: canSave ? 'var(--brand)' : 'var(--border)', color: canSave ? '#fff' : 'var(--text-hint)', fontSize: 13, fontWeight: 600, cursor: canSave ? 'pointer' : 'not-allowed' }}
          >
            {t('Simpan', 'Save')}
          </button>
        </div>
      </div>
    </div>
  )
}
