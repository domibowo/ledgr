import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { inventoryDb, type InventoryItem, type InventoryKind } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { localToday } from '../../utils/date'
import { applyMovement } from '../../../electron/inventoryCosting'
import type { Account } from '../../types/account.types'
import type { Party } from '../../types/party.types'
import { dialogStyle, errorBox, ghostBtn, inputStyle, labelStyle, overlayStyle, primaryBtn } from './styles'

export type MoveMode = 'IN' | 'OUT' | 'ADJUST'

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(n)

export function MovementModal({ item, mode, accounts, parties, onClose, onDone }: {
  item: InventoryItem; mode: MoveMode; accounts: Account[]; parties: Party[]; onClose: () => void; onDone: () => void
}) {
  const { t } = useTranslation()
  const today = localToday()
  const minDate = item.lastMovementDate ?? ''
  const [date, setDate] = useState(minDate > today ? minDate : today)
  const [found, setFound] = useState(true) // adjustment: stock found (true) or lost (false)
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const counterOptions = accounts.filter(a => !a.is_header && a.is_active === 1 && a.id !== item.inventory_account_id)
  const [counterId, setCounterId] = useState(mode === 'IN' ? counterOptions.find(a => a.sub_type === 'CASH_BANK')?.id ?? '' : '')
  const [partyId, setPartyId] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const kind: InventoryKind = mode === 'IN' ? 'IN' : mode === 'OUT' ? 'OUT' : found ? 'ADJUST_IN' : 'ADJUST_OUT'
  const needsCounter = kind !== 'OUT'
  const needsUnitCost = kind === 'IN' || (kind === 'ADJUST_IN' && item.quantity <= 0)
  const counter = accounts.find(a => a.id === counterId)
  const showVendor = needsCounter && counter?.sub_type === 'AP_CONTROL'
  const vendors = parties.filter(p => p.is_active === 1 && (p.type === 'VENDOR' || p.type === 'BOTH'))

  const qty = parseFloat(quantity.replace(',', '.'))
  const cost = parseFloat(unitCost.replace(',', '.'))
  const calc = useMemo(() => {
    if (!(qty > 0)) return { error: null as string | null, result: null }
    try {
      return { error: null, result: applyMovement({ quantity: item.quantity, value: item.value }, { kind, quantity: qty, unitCost: needsUnitCost ? cost : undefined }) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e), result: null }
    }
  }, [item.quantity, item.value, kind, qty, cost, needsUnitCost])

  const canSave = !!calc.result && /^\d{4}-\d{2}-\d{2}$/.test(date) && (!needsCounter || !!counterId)

  const title = mode === 'IN' ? t('Barang Masuk (Pembelian)', 'Stock In (Purchase)') : mode === 'OUT' ? t('Barang Keluar (Penjualan)', 'Stock Out (Sale)') : t('Penyesuaian Stok', 'Stock Adjustment')
  const nameOf = (id: string) => { const a = accounts.find(x => x.id === id); return a ? `${a.code} ${a.name}` : '' }

  async function handleSave() {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      await inventoryDb.move({
        item_id: item.id, kind, date, quantity: qty, unit_cost: needsUnitCost ? cost : undefined,
        counter_account_id: needsCounter ? counterId : null, party_id: showVendor && partyId ? partyId : null,
        reference: reference.trim() || null, description: note.trim() || null,
      })
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const r = calc.result
  const invDebit = kind === 'IN' || kind === 'ADJUST_IN'
  const journalLines = r ? (kind === 'OUT'
    ? [{ side: 'D', account: nameOf(item.cogs_account_id), amount: r.totalCost }, { side: 'K', account: nameOf(item.inventory_account_id), amount: r.totalCost }]
    : invDebit
      ? [{ side: 'D', account: nameOf(item.inventory_account_id), amount: r.totalCost }, { side: 'K', account: nameOf(counterId), amount: r.totalCost }]
      : [{ side: 'D', account: nameOf(counterId), amount: r.totalCost }, { side: 'K', account: nameOf(item.inventory_account_id), amount: r.totalCost }]) : []

  return (
    <div style={overlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={`${title} — ${item.name}`} style={dialogStyle(500)}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h2>
            <div style={{ fontSize: 12, color: 'var(--text-hint)', marginTop: 2 }}>
              {item.code} · {item.name} — {t('stok', 'stock')} {fmtQty(item.quantity)} {item.unit}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        {mode === 'ADJUST' && (
          <div style={{ display: 'flex', gap: 16, fontSize: 13, color: 'var(--text-primary)' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="radio" checked={found} onChange={() => setFound(true)} />{t('Stok lebih (ditemukan)', 'Stock found (more than booked)')}</label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="radio" checked={!found} onChange={() => setFound(false)} />{t('Stok kurang (hilang/rusak)', 'Stock lost (missing/damaged)')}</label>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: needsUnitCost ? '1fr 1fr 1fr' : '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Tanggal *', 'Date *')}</label>
            <input type="date" value={date} min={minDate || undefined} onChange={e => setDate(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t(`Jumlah (${item.unit}) *`, `Quantity (${item.unit}) *`)}</label>
            <input type="number" min="0" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} style={inputStyle} autoFocus />
          </div>
          {needsUnitCost && (
            <div>
              <label style={labelStyle}>{t('Biaya per satuan *', 'Cost per unit *')}</label>
              <input type="number" min="0" step="any" value={unitCost} onChange={e => setUnitCost(e.target.value)} style={inputStyle} />
            </div>
          )}
        </div>
        {minDate && <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: -6 }}>{t(`Tanggal tidak boleh sebelum mutasi terakhir barang ini (${minDate}).`, `The date cannot be before this item's latest movement (${minDate}).`)}</div>}

        {needsCounter && (
          <div>
            <label style={labelStyle}>
              {mode === 'IN' ? t('Dibayar dari / Akun lawan *', 'Paid from / Counter account *')
                : found ? t('Akun selisih persediaan (lawan, dikredit) *', 'Stock difference account (credited) *')
                  : t('Akun selisih persediaan (lawan, didebit) *', 'Stock difference account (debited) *')}
            </label>
            <select value={counterId} onChange={e => { setCounterId(e.target.value); setPartyId('') }} style={inputStyle}>
              <option value="">{t('Pilih akun...', 'Select account...')}</option>
              {counterOptions.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
            {mode === 'IN' && <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 4 }}>{t('Pembelian tunai: pilih Kas/Bank. Pembelian kredit: pilih Utang Usaha. Saldo awal: pilih akun modal.', 'Cash purchase: pick Cash/Bank. Credit purchase: pick Accounts Payable. Opening balance: pick an equity account.')}</div>}
          </div>
        )}
        {showVendor && (
          <div>
            <label style={labelStyle}>{t('Pemasok', 'Vendor')}</label>
            <select value={partyId} onChange={e => setPartyId(e.target.value)} style={inputStyle}>
              <option value="">{t('(Tanpa pemasok)', '(No vendor)')}</option>
              {vendors.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Referensi', 'Reference')}</label>
            <input type="text" value={reference} onChange={e => setReference(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Catatan', 'Note')}</label>
            <input type="text" value={note} onChange={e => setNote(e.target.value)} style={inputStyle} />
          </div>
        </div>

        {calc.error && <div style={errorBox}>{calc.error}</div>}
        {r && (
          <div style={{ background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div>{t('Total biaya', 'Total cost')}: <strong style={{ color: 'var(--text-primary)' }}>{formatIDR(r.totalCost)}</strong> ({formatIDR(r.unitCost)} / {item.unit})</div>
            <div>{t('Stok setelahnya', 'Stock afterwards')}: <strong style={{ color: 'var(--text-primary)' }}>{fmtQty(r.after.quantity)} {item.unit}</strong> · {t('nilai', 'value')} {formatIDR(r.after.value)}</div>
            <div style={{ marginTop: 4, fontWeight: 600 }}>{t('Jurnal yang dibuat:', 'Journal created:')}</div>
            {journalLines.map((l, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span>{l.side === 'D' ? t('Debit', 'Debit') : t('Kredit', 'Credit')} {l.account || '—'}</span><span>{formatIDR(l.amount)}</span>
              </div>
            ))}
            {mode === 'OUT' && <div style={{ marginTop: 4, color: 'var(--text-hint)' }}>{t('Pendapatan penjualan dicatat terpisah lewat jurnal; di sini hanya stok dan HPP.', 'Sales revenue is recorded separately as a journal; here only stock and cost of goods sold.')}</div>}
          </div>
        )}

        {error && <div style={errorBox}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={ghostBtn}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={handleSave} disabled={!canSave || saving} style={{ ...primaryBtn, opacity: !canSave || saving ? 0.6 : 1 }}>{saving ? t('Menyimpan…', 'Saving…') : t('Simpan & Buat Jurnal', 'Save & Create Journal')}</button>
        </div>
      </div>
    </div>
  )
}
