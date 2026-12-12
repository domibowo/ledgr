import { useEffect, useMemo, useState } from 'react'
import { PlusCircle } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { accountDb, inventoryDb, partyDb, salesDb, type InventoryItem, type SalesInvoice, type SalesInvoiceDetail } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import type { Account } from '../../types/account.types'
import type { Party } from '../../types/party.types'
import { InfoTip } from '../../components/InfoTip'
import { NoCompanyNotice } from '../../components/NoCompanyNotice'
import { inputStyle, tdStyle, thStyle } from '../Inventory/styles'
import { InvoiceDetailModal } from './InvoiceDetailModal'
import { InvoiceFormModal } from './InvoiceFormModal'
import { statusColors, statusLabel } from './statusLabels'

type Filter = 'ALL' | 'DRAFT' | 'OPEN' | 'PAID'

export function Sales() {
  const { t } = useTranslation()
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const company = activeCompany()
  const [invoices, setInvoices] = useState<SalesInvoice[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [parties, setParties] = useState<Party[]>([])
  const [items, setItems] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<SalesInvoiceDetail | 'new' | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)

  function load() {
    if (!isElectron || !activeCompanyId) { setLoading(false); return }
    setLoading(true)
    Promise.all([salesDb.list(activeCompanyId), accountDb.list(activeCompanyId), partyDb.list(activeCompanyId), inventoryDb.items(activeCompanyId)])
      .then(([i, a, p, it]) => { setInvoices(i); setAccounts(a); setParties(p); setItems(it); setLoading(false) })
  }
  useEffect(load, [activeCompanyId])

  const customers = useMemo(() => parties.filter(p => p.type === 'CUSTOMER' || p.type === 'BOTH'), [parties])
  const hasAr = accounts.some(a => a.sub_type === 'AR_CONTROL' && !a.is_header && a.is_active === 1)
  const shown = invoices.filter(i => {
    if (filter === 'DRAFT' && i.displayStatus !== 'DRAFT') return false
    if (filter === 'OPEN' && !(i.displayStatus === 'ISSUED' || i.displayStatus === 'PARTIAL')) return false
    if (filter === 'PAID' && i.displayStatus !== 'PAID') return false
    const q = search.trim().toLowerCase()
    return !q || (i.number ?? '').toLowerCase().includes(q) || i.customer_name.toLowerCase().includes(q)
  })
  const openTotal = invoices.filter(i => i.status === 'ISSUED').reduce((s, i) => s + i.outstanding, 0)

  const filterBtn = (f: Filter, label: string) => (
    <button type="button" onClick={() => setFilter(f)} style={{
      padding: '6px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer', borderRadius: 16,
      border: filter === f ? '1px solid var(--brand)' : '1px solid var(--border)',
      background: filter === f ? 'var(--brand)' : 'var(--card-bg)', color: filter === f ? '#fff' : 'var(--text-secondary)',
    }}>{label}</button>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Penjualan', 'Sales')}<InfoTip id="page.sales" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        {t('Faktur penjualan dan penerimaan pembayaran; setiap faktur dan pembayaran membuat jurnalnya sendiri', 'Sales invoices and received payments; every invoice and payment creates its own journal')}{company ? ` — ${company.name}` : ''}
      </p>

      {!activeCompanyId ? (
        <NoCompanyNotice />
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            {filterBtn('ALL', t('Semua', 'All'))}
            {filterBtn('DRAFT', t('Draf', 'Draft'))}
            {filterBtn('OPEN', t('Belum lunas', 'Unpaid'))}
            {filterBtn('PAID', t('Lunas', 'Paid'))}
            <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Cari nomor atau pelanggan…', 'Search number or customer…')} style={{ ...inputStyle, width: 240 }} aria-label={t('Cari', 'Search')} />
            <span style={{ fontSize: 12, color: 'var(--text-hint)', marginLeft: 'auto' }}>{t('Piutang berjalan', 'Open receivables')}: <strong style={{ color: 'var(--text-primary)' }}>{formatIDR(openTotal)}</strong></span>
            <button
              type="button" onClick={() => setEditing('new')}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: 'transparent', border: '1px solid var(--brand)', color: 'var(--brand)', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <PlusCircle size={15} /> {t('Faktur Baru', 'New Invoice')}
            </button>
          </div>
          {!loading && !hasAr && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
              {t('Faktur baru bisa diterbitkan setelah satu akun ditandai sebagai Piutang Usaha di menu Pelanggan & Pemasok.', 'Invoices can be issued once an account is marked as Accounts Receivable under Customers & Vendors.')}
            </div>
          )}

          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>{t('Nomor', 'Number')}</th>
                  <th style={thStyle}>{t('Tanggal', 'Date')}</th>
                  <th style={thStyle}>{t('Pelanggan', 'Customer')}</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Total</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>{t('Sisa', 'Outstanding')}</th>
                  <th style={thStyle}>{t('Status', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Memuat…', 'Loading…')}</td></tr>
                ) : shown.length === 0 ? (
                  <tr><td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>
                    {invoices.length === 0 ? t('Belum ada faktur. Klik "Faktur Baru" untuk mulai.', 'No invoices yet. Click "New Invoice" to start.') : t('Tidak ada faktur yang cocok.', 'No matching invoices.')}
                  </td></tr>
                ) : shown.map(i => {
                  const c = statusColors[i.displayStatus]
                  return (
                    <tr key={i.id} onClick={() => setViewing(i.id)} style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{i.number ?? '—'}</td>
                      <td style={tdStyle}>{formatDate(i.date)}</td>
                      <td style={tdStyle}>{i.customer_name}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(i.total)}</td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600 }}>{i.status === 'ISSUED' ? formatIDR(i.outstanding) : '—'}</td>
                      <td style={tdStyle}>
                        <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: c.bg, color: c.fg }}>{statusLabel(i.displayStatus, t)}</span>
                        {i.overdue && <span style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--expense-bg)', color: 'var(--expense)' }}>{t('Jatuh tempo', 'Overdue')}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && activeCompanyId && (
        <InvoiceFormModal
          companyId={activeCompanyId} invoice={editing === 'new' ? null : editing} customers={customers} accounts={accounts} items={items}
          taxRate={(company?.tax_rate ?? 11) / 100}
          onClose={() => setEditing(null)}
          onSaved={id => { setEditing(null); setViewing(id); load() }}
        />
      )}
      {viewing && !editing && (
        <InvoiceDetailModal
          key={viewing} invoiceId={viewing} accounts={accounts}
          onEdit={inv => setEditing(inv)}
          onClose={() => setViewing(null)} onChanged={load}
        />
      )}
    </div>
  )
}
