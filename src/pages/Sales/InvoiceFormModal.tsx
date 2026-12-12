import { useMemo, useState } from 'react'
import { X, Plus, Trash2 } from 'lucide-react'
import { salesDb, type InventoryItem, type SalesInvoiceDetail } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { addDays, localToday } from '../../utils/date'
import { computeInvoice } from '../../../electron/salesCalc'
import type { Account } from '../../types/account.types'
import type { Party } from '../../types/party.types'
import { dialogStyle, errorBox, ghostBtn, inputStyle, labelStyle, overlayStyle, primaryBtn, smallBtn } from '../Inventory/styles'

type Row = { key: number; description: string; item_id: string; quantity: string; unit_price: string; revenue_account_id: string; taxable: boolean }

export function InvoiceFormModal({ companyId, invoice, customers, accounts, items, taxRate, onClose, onSaved }: {
  companyId: string; invoice: SalesInvoiceDetail | null; customers: Party[]; accounts: Account[]; items: InventoryItem[]
  taxRate: number; onClose: () => void; onSaved: (id: string) => void
}) {
  const { t } = useTranslation()
  const revenue = accounts.filter(a => a.type === 'INCOME' && !a.is_header && a.is_active === 1)
  const activeItems = items.filter(i => i.is_active === 1)
  const blank = (): Row => ({ key: Math.random(), description: '', item_id: '', quantity: '1', unit_price: '', revenue_account_id: revenue[0]?.id ?? '', taxable: true })

  const [customerId, setCustomerId] = useState(invoice?.customer_id ?? '')
  const [date, setDate] = useState(invoice?.date ?? localToday())
  const [dueDate, setDueDate] = useState(invoice?.due_date ?? localToday())
  const [dueEdited, setDueEdited] = useState(!!invoice)
  const [rate, setRate] = useState(String(Math.round((invoice?.tax_rate ?? taxRate) * 10000) / 100))
  const [notes, setNotes] = useState(invoice?.notes ?? '')
  const [rows, setRows] = useState<Row[]>(invoice
    ? invoice.lines.map(l => ({ key: Math.random(), description: l.description, item_id: l.item_id ?? '', quantity: String(l.quantity), unit_price: String(l.unit_price), revenue_account_id: l.revenue_account_id, taxable: l.taxable }))
    : [blank()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const customerList = customers.filter(c => c.is_active === 1 || c.id === invoice?.customer_id)
  const terms = (id: string) => customers.find(c => c.id === id)?.payment_terms_days ?? 0

  function pickCustomer(id: string) {
    setCustomerId(id)
    if (!dueEdited) setDueDate(addDays(date, terms(id)))
  }
  function pickDate(v: string) {
    setDate(v)
    if (!dueEdited && /^\d{4}-\d{2}-\d{2}$/.test(v)) setDueDate(addDays(v, terms(customerId)))
  }
  const patch = (key: number, p: Partial<Row>) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...p } : r))
  function pickItem(key: number, itemId: string) {
    const it = activeItems.find(i => i.id === itemId)
    patch(key, { item_id: itemId, ...(it ? { description: it.name } : {}) })
  }

  const rateFraction = (parseFloat(rate.replace(',', '.')) || 0) / 100
  const totals = useMemo(() => {
    try {
      return computeInvoice(rows.map(r => ({ quantity: parseFloat(r.quantity.replace(',', '.')) || 0.0001, unit_price: parseFloat(r.unit_price.replace(',', '.')) || 0, taxable: r.taxable })), rateFraction)
    } catch { return null }
  }, [rows, rateFraction])
  const canSave = !!customerId && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) && rows.length > 0
    && rows.every(r => r.description.trim() && r.revenue_account_id && parseFloat(r.quantity.replace(',', '.')) > 0 && r.unit_price !== '')

  async function handleSave() {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      const res = await salesDb.save({
        id: invoice?.id, company_id: companyId, customer_id: customerId, date, due_date: dueDate, tax_rate: rateFraction, notes: notes.trim() || null,
        lines: rows.map(r => ({
          description: r.description.trim(), item_id: r.item_id || null, quantity: parseFloat(r.quantity.replace(',', '.')),
          unit_price: parseFloat(r.unit_price.replace(',', '.')), revenue_account_id: r.revenue_account_id, taxable: r.taxable,
        })),
      })
      onSaved(res.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const cell: React.CSSProperties = { padding: '4px 4px', verticalAlign: 'top' }
  return (
    <div style={overlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={invoice ? t('Ubah Faktur', 'Edit Invoice') : t('Faktur Baru', 'New Invoice')} style={dialogStyle(880)}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{invoice ? t('Ubah Faktur (Draf)', 'Edit Invoice (Draft)') : t('Faktur Baru', 'New Invoice')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Pelanggan *', 'Customer *')}</label>
            <select value={customerId} onChange={e => pickCustomer(e.target.value)} style={inputStyle}>
              <option value="">{t('Pilih pelanggan...', 'Select customer...')}</option>
              {customerList.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label style={labelStyle}>{t('Tanggal *', 'Date *')}</label>
            <input type="date" value={date} onChange={e => pickDate(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Jatuh Tempo *', 'Due Date *')}</label>
            <input type="date" value={dueDate} min={date} onChange={e => { setDueDate(e.target.value); setDueEdited(true) }} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('PPN (%)', 'VAT (%)')}</label>
            <input type="number" min="0" max="100" step="any" value={rate} onChange={e => setRate(e.target.value)} style={inputStyle} />
          </div>
        </div>
        {customers.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-hint)' }}>{t('Belum ada pelanggan. Tambahkan dulu di menu Pelanggan & Pemasok.', 'No customers yet. Add one first under Customers & Vendors.')}</div>}

        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ fontSize: 11, color: 'var(--text-hint)', textAlign: 'left' }}>
              <th style={cell}>{t('Barang (opsional)', 'Item (optional)')}</th>
              <th style={cell}>{t('Uraian *', 'Description *')}</th>
              <th style={{ ...cell, width: 70 }}>{t('Jumlah', 'Qty')}</th>
              <th style={{ ...cell, width: 110 }}>{t('Harga *', 'Price *')}</th>
              <th style={cell}>{t('Akun pendapatan *', 'Revenue account *')}</th>
              <th style={{ ...cell, width: 44, textAlign: 'center' }}>{t('PPN', 'VAT')}</th>
              <th style={{ ...cell, width: 30 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td style={cell}>
                  <select value={r.item_id} onChange={e => pickItem(r.key, e.target.value)} style={inputStyle} aria-label={t('Barang', 'Item')}>
                    <option value="">—</option>
                    {activeItems.map(i => <option key={i.id} value={i.id}>{i.code} · {i.name} ({i.quantity} {i.unit})</option>)}
                  </select>
                </td>
                <td style={cell}><input type="text" value={r.description} onChange={e => patch(r.key, { description: e.target.value })} style={inputStyle} aria-label={t('Uraian', 'Description')} /></td>
                <td style={cell}><input type="number" min="0" step="any" value={r.quantity} onChange={e => patch(r.key, { quantity: e.target.value })} style={inputStyle} aria-label={t('Jumlah', 'Quantity')} /></td>
                <td style={cell}><input type="number" min="0" step="any" value={r.unit_price} onChange={e => patch(r.key, { unit_price: e.target.value })} style={inputStyle} aria-label={t('Harga', 'Price')} /></td>
                <td style={cell}>
                  <select value={r.revenue_account_id} onChange={e => patch(r.key, { revenue_account_id: e.target.value })} style={inputStyle} aria-label={t('Akun pendapatan', 'Revenue account')}>
                    <option value="">{t('Pilih...', 'Select...')}</option>
                    {revenue.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                  </select>
                </td>
                <td style={{ ...cell, textAlign: 'center' }}><input type="checkbox" checked={r.taxable} onChange={e => patch(r.key, { taxable: e.target.checked })} aria-label={t('Kena PPN', 'Subject to VAT')} style={{ marginTop: 10 }} /></td>
                <td style={cell}>
                  <button type="button" onClick={() => setRows(rs => rs.length > 1 ? rs.filter(x => x.key !== r.key) : rs)} disabled={rows.length === 1} aria-label={t('Hapus baris', 'Remove line')} style={{ ...smallBtn, marginTop: 4, padding: '4px 6px', opacity: rows.length === 1 ? 0.4 : 1 }}><Trash2 size={13} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" onClick={() => setRows(rs => [...rs, blank()])} style={{ ...smallBtn, alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Plus size={13} /> {t('Tambah baris', 'Add line')}
        </button>
        {revenue.length === 0 && <div style={errorBox}>{t('Belum ada akun pendapatan. Tambahkan dulu di Buku Besar.', 'There are no revenue accounts yet. Add one in the General Ledger first.')}</div>}

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            <label style={labelStyle}>{t('Catatan (tercetak di faktur)', 'Notes (printed on the invoice)')}</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
          </div>
          <div style={{ minWidth: 240, fontSize: 13, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span>{formatIDR(totals?.subtotal ?? 0)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('PPN', 'VAT')} {rate || 0}%</span><span>{formatIDR(totals?.tax ?? 0)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'var(--text-primary)', borderTop: '1px solid var(--border)', paddingTop: 4 }}>
              <span>Total</span><span>{formatIDR(totals?.total ?? 0)}</span>
            </div>
          </div>
        </div>

        {error && <div style={errorBox}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={ghostBtn}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={handleSave} disabled={!canSave || saving} style={{ ...primaryBtn, opacity: !canSave || saving ? 0.6 : 1 }}>
            {saving ? t('Menyimpan…', 'Saving…') : t('Simpan Draf', 'Save Draft')}
          </button>
        </div>
      </div>
    </div>
  )
}
