import { useState } from 'react'
import { X } from 'lucide-react'
import { inventoryDb, type InventoryItem } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import type { Account } from '../../types/account.types'
import { dialogStyle, errorBox, ghostBtn, inputStyle, labelStyle, overlayStyle, primaryBtn } from './styles'

export function ItemModal({ companyId, accounts, item, onClose, onSaved }: {
  companyId: string; accounts: Account[]; item?: InventoryItem; onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation()
  const usable = (type: string) => accounts.filter(a => a.type === type && !a.is_header && a.is_active === 1)
  const inventoryAccounts = usable('ASSET')
  const cogsAccounts = usable('EXPENSE')
  const [code, setCode] = useState(item?.code ?? '')
  const [name, setName] = useState(item?.name ?? '')
  const [unit, setUnit] = useState(item?.unit ?? '')
  const [inventoryAccountId, setInventoryAccountId] = useState(item?.inventory_account_id ?? '')
  const [cogsAccountId, setCogsAccountId] = useState(item?.cogs_account_id ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const locked = !!item?.hasMovements // accounts of an item with movements cannot change

  const canSave = code.trim() && name.trim() && unit.trim() && inventoryAccountId && cogsAccountId

  async function handleSave() {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      await inventoryDb.saveItem({
        id: item?.id, company_id: companyId, code: code.trim(), name: name.trim(), unit: unit.trim(),
        inventory_account_id: inventoryAccountId, cogs_account_id: cogsAccountId,
      })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={overlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={item ? t('Ubah Barang', 'Edit Item') : t('Tambah Barang', 'Add Item')} style={dialogStyle(460)}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{item ? t('Ubah Barang', 'Edit Item') : t('Tambah Barang', 'Add Item')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Kode *', 'Code *')}</label>
            <input type="text" value={code} onChange={e => setCode(e.target.value)} placeholder="BRG-001" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Nama Barang *', 'Item Name *')}</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('Kertas A4', 'A4 Paper')} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Satuan *', 'Unit *')}</label>
            <input type="text" value={unit} onChange={e => setUnit(e.target.value)} placeholder="pcs" style={inputStyle} />
          </div>
        </div>
        <div>
          <label style={labelStyle}>{t('Akun Persediaan *', 'Inventory Account *')}</label>
          <select value={inventoryAccountId} onChange={e => setInventoryAccountId(e.target.value)} disabled={locked} style={inputStyle}>
            <option value="">{t('Pilih akun...', 'Select account...')}</option>
            {inventoryAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
          </select>
        </div>
        <div>
          <label style={labelStyle}>{t('Akun HPP (Harga Pokok Penjualan) *', 'Cost of Goods Sold Account *')}</label>
          <select value={cogsAccountId} onChange={e => setCogsAccountId(e.target.value)} disabled={locked} style={inputStyle}>
            <option value="">{t('Pilih akun...', 'Select account...')}</option>
            {cogsAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
          </select>
          {cogsAccounts.length === 0 && (
            <div style={{ fontSize: 11, color: 'var(--pending)', marginTop: 4 }}>{t('Belum ada akun beban. Tambahkan akun HPP (misalnya 5-1000) di Buku Besar dulu.', 'There is no expense account yet. Add a cost-of-goods-sold account (for example 5-1000) in the Ledger first.')}</div>
          )}
        </div>
        {locked && <div style={{ fontSize: 11, color: 'var(--text-hint)' }}>{t('Akun tidak bisa diubah karena barang ini sudah punya mutasi.', 'The accounts cannot be changed because this item already has movements.')}</div>}

        {error && <div style={errorBox}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={ghostBtn}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={handleSave} disabled={!canSave || saving} style={{ ...primaryBtn, opacity: !canSave || saving ? 0.6 : 1 }}>{saving ? t('Menyimpan…', 'Saving…') : t('Simpan', 'Save')}</button>
        </div>
      </div>
    </div>
  )
}
