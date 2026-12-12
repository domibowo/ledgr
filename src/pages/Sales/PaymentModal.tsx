import { useState } from 'react'
import { X } from 'lucide-react'
import { salesDb, type SalesInvoiceDetail } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { localToday } from '../../utils/date'
import type { Account } from '../../types/account.types'
import { dialogStyle, errorBox, ghostBtn, inputStyle, labelStyle, overlayStyle, primaryBtn } from '../Inventory/styles'

export function PaymentModal({ invoice, accounts, onClose, onDone }: {
  invoice: SalesInvoiceDetail; accounts: Account[]; onClose: () => void; onDone: () => void
}) {
  const { t } = useTranslation()
  const today = localToday()
  const usable = accounts.filter(a => !a.is_header && a.is_active === 1)
  const cashAccounts = usable.filter(a => a.type === 'ASSET' && a.sub_type !== 'AR_CONTROL')
  const deductionAccounts = usable.filter(a => a.sub_type !== 'AR_CONTROL')
  const [date, setDate] = useState(today < invoice.date ? invoice.date : today)
  const [amount, setAmount] = useState(String(invoice.outstanding))
  const [accountId, setAccountId] = useState(cashAccounts.find(a => a.sub_type === 'CASH_BANK')?.id ?? '')
  const [showDeduction, setShowDeduction] = useState(false)
  const [deduction, setDeduction] = useState('')
  const [deductionAccountId, setDeductionAccountId] = useState('')
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amt = parseFloat(amount.replace(',', '.')) || 0
  const ded = showDeduction ? parseFloat(deduction.replace(',', '.')) || 0 : 0
  const remainder = Math.round((invoice.outstanding - amt - ded) * 100) / 100
  const canSave = /^\d{4}-\d{2}-\d{2}$/.test(date) && amt + ded > 0 && remainder >= 0 && (amt === 0 || !!accountId) && (ded === 0 || !!deductionAccountId)

  async function handleSave() {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      await salesDb.pay(invoice.id, {
        date, amount: amt, account_id: accountId,
        deduction_amount: ded > 0 ? ded : undefined, deduction_account_id: ded > 0 ? deductionAccountId : null,
        reference: reference.trim() || null,
      })
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={overlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={t('Terima Pembayaran', 'Receive Payment')} style={dialogStyle(480)}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Terima Pembayaran', 'Receive Payment')}</h2>
            <div style={{ fontSize: 12, color: 'var(--text-hint)', marginTop: 2 }}>
              {invoice.number} · {invoice.customer_name} — {t('sisa tagihan', 'outstanding')} {formatIDR(invoice.outstanding)}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Tanggal *', 'Date *')}</label>
            <input type="date" value={date} min={invoice.date} onChange={e => setDate(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Jumlah diterima *', 'Amount received *')}</label>
            <input type="number" min="0" step="any" value={amount} onChange={e => setAmount(e.target.value)} style={inputStyle} autoFocus />
          </div>
        </div>
        <div>
          <label style={labelStyle}>{t('Diterima di akun *', 'Received in account *')}</label>
          <select value={accountId} onChange={e => setAccountId(e.target.value)} style={inputStyle}>
            <option value="">{t('Pilih akun kas/bank...', 'Select cash/bank account...')}</option>
            {cashAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
          </select>
        </div>

        {!showDeduction ? (
          <button type="button" onClick={() => setShowDeduction(true)} style={{ ...ghostBtn, alignSelf: 'flex-start', padding: '4px 12px', fontSize: 12 }}>
            {t('+ Ada potongan (PPh 23, biaya transfer, diskon)', '+ Add a deduction (withholding tax, bank fee, discount)')}
          </button>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12, padding: 12, background: 'var(--page-bg)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <div>
              <label style={labelStyle}>{t('Potongan', 'Deduction')}</label>
              <input type="number" min="0" step="any" value={deduction} onChange={e => setDeduction(e.target.value)} style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>{t('Dicatat ke akun *', 'Booked to account *')}</label>
              <select value={deductionAccountId} onChange={e => setDeductionAccountId(e.target.value)} style={inputStyle}>
                <option value="">{t('Pilih akun...', 'Select account...')}</option>
                {deductionAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1', fontSize: 11, color: 'var(--text-hint)' }}>
              {t('Potongan ikut melunasi faktur. Contoh: pelanggan memotong PPh 23 lalu menyetor ke negara; catat ke akun PPh dibayar di muka.', 'The deduction also settles the invoice. Example: the customer withholds income tax and pays it to the state; book it to a prepaid tax account.')}
            </div>
          </div>
        )}

        <div>
          <label style={labelStyle}>{t('Referensi', 'Reference')}</label>
          <input type="text" value={reference} onChange={e => setReference(e.target.value)} style={inputStyle} />
        </div>

        <div style={{ fontSize: 12, color: remainder < 0 ? 'var(--expense)' : 'var(--text-secondary)' }}>
          {t('Sisa setelah pembayaran', 'Remaining after payment')}: <strong>{formatIDR(remainder)}</strong>
          {remainder < 0 && ` — ${t('melebihi sisa tagihan', 'exceeds the outstanding amount')}`}
        </div>

        {error && <div style={errorBox}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={ghostBtn}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={handleSave} disabled={!canSave || saving} style={{ ...primaryBtn, opacity: !canSave || saving ? 0.6 : 1 }}>
            {saving ? t('Menyimpan…', 'Saving…') : t('Simpan & Buat Jurnal', 'Save & Create Journal')}
          </button>
        </div>
      </div>
    </div>
  )
}
