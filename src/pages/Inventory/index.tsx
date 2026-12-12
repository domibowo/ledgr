import { useEffect, useState } from 'react'
import { PlusCircle, ArrowDownToLine, ArrowUpFromLine, SlidersHorizontal, History as HistoryIcon, Pencil, Power, Trash2 } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { accountDb, inventoryDb, partyDb, type InventoryItem } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { formatIDR } from '../../utils/currency'
import { useTranslation } from '../../lib/i18n'
import type { Account } from '../../types/account.types'
import type { Party } from '../../types/party.types'
import { InfoTip } from '../../components/InfoTip'
import { NoCompanyNotice } from '../../components/NoCompanyNotice'
import { ItemModal } from './ItemModal'
import { MovementModal, type MoveMode } from './MovementModal'
import { HistoryModal } from './HistoryModal'
import { StockReport } from './StockReport'
import { tdStyle, thStyle } from './styles'

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(n)

export function Inventory() {
  const { t } = useTranslation()
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const company = activeCompany()
  const [tab, setTab] = useState<'items' | 'report'>('items')
  const [items, setItems] = useState<InventoryItem[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [parties, setParties] = useState<Party[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [version, setVersion] = useState(0) // bumps after any change so the report reloads too
  const [editing, setEditing] = useState<InventoryItem | 'new' | null>(null)
  const [moving, setMoving] = useState<{ item: InventoryItem; mode: MoveMode } | null>(null)
  const [history, setHistory] = useState<InventoryItem | null>(null)

  function load() {
    if (!isElectron || !activeCompanyId) { setLoading(false); return }
    setLoading(true)
    Promise.all([inventoryDb.items(activeCompanyId), accountDb.list(activeCompanyId), partyDb.list(activeCompanyId)]).then(([i, a, p]) => {
      setItems(i); setAccounts(a); setParties(p); setLoading(false); setVersion(v => v + 1)
    })
  }
  useEffect(load, [activeCompanyId])

  async function handleToggle(it: InventoryItem) {
    if (!activeCompanyId) return
    setBusyId(it.id)
    try {
      await inventoryDb.saveItem({ ...it, company_id: activeCompanyId, is_active: it.is_active === 0 })
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(it: InventoryItem) {
    if (!confirm(t(`Hapus barang "${it.name}"?`, `Delete item "${it.name}"?`))) return
    setBusyId(it.id)
    try {
      await inventoryDb.deleteItem(it.id)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  const iconBtnStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28,
    border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-secondary)', cursor: 'pointer',
  }
  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: 'transparent', border: 'none',
    borderBottom: active ? '2px solid var(--brand)' : '2px solid transparent', color: active ? 'var(--brand)' : 'var(--text-secondary)',
  })
  const total = items.reduce((s, i) => s + i.value, 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Persediaan', 'Inventory')}<InfoTip id="page.inventory" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        {t('Barang dagang dengan harga pokok rata-rata; setiap mutasi membuat jurnalnya sendiri', 'Trading goods at average cost; every movement creates its own journal')}{company ? ` — ${company.name}` : ''}
      </p>

      {!activeCompanyId ? (
        <NoCompanyNotice />
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border)', marginBottom: 16 }}>
            <button type="button" style={tabStyle(tab === 'items')} onClick={() => setTab('items')}>{t('Barang', 'Items')}</button>
            <button type="button" style={tabStyle(tab === 'report')} onClick={() => setTab('report')}>{t('Laporan Stok', 'Stock Report')}</button>
            {tab === 'items' && (
              <button
                type="button"
                onClick={() => setEditing('new')}
                style={{ marginLeft: 'auto', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: 'transparent', border: '1px solid var(--brand)', color: 'var(--brand)', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                <PlusCircle size={15} /> {t('Tambah Barang', 'Add Item')}
              </button>
            )}
          </div>

          {tab === 'report' ? (
            <StockReport companyId={activeCompanyId} refreshKey={version} />
          ) : (
            <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>{t('Kode', 'Code')}</th>
                    <th style={thStyle}>{t('Nama Barang', 'Item')}</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>{t('Stok', 'Stock')}</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>{t('Biaya Rata-rata', 'Average Cost')}</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>{t('Nilai', 'Value')}</th>
                    <th style={thStyle}>{t('Status', 'Status')}</th>
                    <th style={{ ...thStyle, textAlign: 'center' }}>{t('Aksi', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Memuat…', 'Loading…')}</td></tr>
                  ) : items.length === 0 ? (
                    <tr><td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Belum ada barang. Klik "Tambah Barang" untuk mulai.', 'No items yet. Click "Add Item" to start.')}</td></tr>
                  ) : (
                    <>
                      {items.map(it => (
                        <tr key={it.id} style={{ borderBottom: '1px solid var(--border)', opacity: it.is_active ? 1 : 0.55 }}>
                          <td style={tdStyle}>{it.code}</td>
                          <td style={{ ...tdStyle, fontWeight: 600 }}>{it.name}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtQty(it.quantity)} {it.unit}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(it.avgCost)}</td>
                          <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600 }}>{formatIDR(it.value)}</td>
                          <td style={tdStyle}>
                            {it.is_active ? (
                              <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--income-bg)', color: 'var(--income)' }}>{t('Aktif', 'Active')}</span>
                            ) : (
                              <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--pending-bg)', color: 'var(--pending)' }}>{t('Nonaktif', 'Inactive')}</span>
                            )}
                          </td>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button type="button" disabled={!it.is_active} onClick={() => setMoving({ item: it, mode: 'IN' })} title={t('Barang masuk (pembelian)', 'Stock in (purchase)')} style={iconBtnStyle}><ArrowDownToLine size={13} /></button>
                              <button type="button" disabled={!it.is_active || it.quantity <= 0} onClick={() => setMoving({ item: it, mode: 'OUT' })} title={t('Barang keluar (penjualan)', 'Stock out (sale)')} style={iconBtnStyle}><ArrowUpFromLine size={13} /></button>
                              <button type="button" disabled={!it.is_active} onClick={() => setMoving({ item: it, mode: 'ADJUST' })} title={t('Sesuaikan stok (stok opname)', 'Adjust stock (stocktake)')} style={iconBtnStyle}><SlidersHorizontal size={13} /></button>
                              <button type="button" onClick={() => setHistory(it)} title={t('Riwayat mutasi', 'Movement history')} style={iconBtnStyle}><HistoryIcon size={13} /></button>
                              <button type="button" onClick={() => setEditing(it)} title={t('Ubah', 'Edit')} style={iconBtnStyle}><Pencil size={13} /></button>
                              <button type="button" disabled={busyId === it.id} onClick={() => handleToggle(it)} title={it.is_active ? t('Nonaktifkan', 'Deactivate') : t('Aktifkan', 'Activate')} style={iconBtnStyle}><Power size={13} /></button>
                              {!it.hasMovements && (
                                <button type="button" disabled={busyId === it.id} onClick={() => handleDelete(it)} title={t('Hapus', 'Delete')} style={iconBtnStyle}><Trash2 size={13} /></button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      <tr style={{ background: 'var(--page-bg)' }}>
                        <td style={{ ...tdStyle, fontWeight: 700 }} colSpan={4}>{t('Total nilai persediaan', 'Total inventory value')}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700 }}>{formatIDR(total)}</td>
                        <td colSpan={2} />
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {editing && activeCompanyId && (
        <ItemModal
          companyId={activeCompanyId}
          accounts={accounts}
          item={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
        />
      )}
      {moving && (
        <MovementModal item={moving.item} mode={moving.mode} accounts={accounts} parties={parties} onClose={() => setMoving(null)} onDone={() => { setMoving(null); load() }} />
      )}
      {history && <HistoryModal item={history} onClose={() => setHistory(null)} onChanged={load} />}
    </div>
  )
}
