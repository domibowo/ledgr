import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { accountDb, partyDb, type UnassignedLine } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { NoCompanyNotice } from '../../components/NoCompanyNotice'
import { ipcErrorMessage } from '../../lib/ipcError'
import type { Account } from '../../types/account.types'
import type { Party, PartyType, PartyWithBalance } from '../../types/party.types'
import { formatIDR } from '../../utils/currency'
import { useTranslation } from '../../lib/i18n'
import { PartyFormModal } from './PartyFormModal'
import { ControlAccountSetup } from './ControlAccountSetup'
import { UnassignedLines } from './UnassignedLines'
import { InfoTip } from '../../components/InfoTip'

type Filter = 'ALL' | 'CUSTOMER' | 'VENDOR'

const TYPE_LABEL: Record<PartyType, { id: string; en: string }> = {
  CUSTOMER: { id: 'Pelanggan', en: 'Customer' },
  VENDOR: { id: 'Pemasok', en: 'Vendor' },
  BOTH: { id: 'Pelanggan & Pemasok', en: 'Customer & Vendor' },
}

export function Parties() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [parties, setParties] = useState<PartyWithBalance[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [unassigned, setUnassigned] = useState<UnassignedLine[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Party | 'new' | null>(null)

  const load = useCallback(async () => {
    if (!isElectron || !activeCompanyId) { setLoading(false); return }
    try {
      const [p, a, u] = await Promise.all([
        partyDb.list(activeCompanyId),
        accountDb.list(activeCompanyId),
        partyDb.unassigned(activeCompanyId),
      ])
      setParties(p); setAccounts(a); setUnassigned(u)
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [activeCompanyId])

  useEffect(() => { setLoading(true); load() }, [load])

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try { await action(); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  const q = search.trim().toLowerCase()
  const qDigits = q.replace(/\D/g, '')
  const visible = parties.filter(p =>
    (showInactive || p.is_active === 1) &&
    (filter === 'ALL' || p.type === 'BOTH' || p.type === filter) &&
    (q === '' ||
      p.name.toLowerCase().includes(q) ||
      (qDigits !== '' && (p.npwp ?? '').replace(/\D/g, '').includes(qDigits))),
  )

  const th: React.CSSProperties = { padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '10px 12px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  const linkBtn: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: '2px 6px' }

  if (!isElectron) {
    return (
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 20px' }}>{t('Pelanggan & Pemasok', 'Customers & Vendors')}</h1>
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Fitur ini hanya tersedia di aplikasi desktop.', 'This feature is only available in the desktop app.')}</p>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{t('Pelanggan & Pemasok', 'Customers & Vendors')}<InfoTip id="page.parties" /></h1>
        <button
          type="button"
          onClick={() => setEditing('new')}
          disabled={!activeCompanyId}
          title={activeCompanyId ? undefined : t('Pilih atau buat perusahaan dulu', 'Select or create a company first')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: activeCompanyId ? 'pointer' : 'not-allowed', opacity: activeCompanyId ? 1 : 0.5 }}
        >
          <Plus size={15} />
          {t('Tambah Pihak', 'Add Party')}
        </button>
      </div>

      {!activeCompanyId && <NoCompanyNotice />}

      {error && (
        <div role="alert" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label={t('Tutup', 'Dismiss')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}

      {!loading && activeCompanyId && <ControlAccountSetup accounts={accounts} onChanged={load} />}
      {!loading && <UnassignedLines lines={unassigned} parties={parties} onAssigned={load} />}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'inline-flex', gap: 4, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
          {([['ALL', 'Semua', 'All'], ['CUSTOMER', 'Pelanggan', 'Customers'], ['VENDOR', 'Pemasok', 'Vendors']] as [Filter, string, string][]).map(([key, id, en]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              style={{ padding: '5px 14px', borderRadius: 6, border: 'none', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', background: filter === key ? 'var(--brand)' : 'transparent', color: filter === key ? '#fff' : 'var(--text-secondary)' }}
            >
              {t(id, en)}
            </button>
          ))}
        </div>
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-hint)' }} />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('Cari nama atau NPWP…', 'Search name or NPWP…')}
            style={{ padding: '7px 10px 7px 30px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: 240 }}
          />
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} style={{ accentColor: 'var(--brand)' }} />
          {t('Tampilkan nonaktif', 'Show inactive')}
        </label>
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        {loading ? (
          <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>
        ) : !activeCompanyId ? null : visible.length === 0 ? (
          <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>
            {parties.length === 0
              ? t('Belum ada pelanggan atau pemasok. Klik "Tambah Pihak" untuk memulai.', 'No customers or vendors yet. Click "Add Party" to start.')
              : t('Tidak ada pihak yang cocok dengan filter.', 'No parties match the filter.')}
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={th}>{t('Nama', 'Name')}</th>
                  <th style={th}>{t('Jenis', 'Type')}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{t('Termin', 'Terms')}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{t('Piutang', 'Receivable')}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{t('Utang', 'Payable')}</th>
                  <th style={th}></th>
                </tr>
              </thead>
              <tbody>
                {visible.map(p => (
                  <tr key={p.id} style={{ opacity: p.is_active === 1 ? 1 : 0.55 }}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}><Link to={`/parties/${p.id}`} style={{ color: 'inherit', textDecoration: 'none' }} title={t('Buka kartu piutang/utang', 'Open statement')}>{p.name}</Link>{p.is_active === 0 && <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--text-hint)' }}>({t('nonaktif', 'inactive')})</span>}</div>
                      {p.npwp && <div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>NPWP {p.npwp}</div>}
                    </td>
                    <td style={td}>{t(TYPE_LABEL[p.type].id, TYPE_LABEL[p.type].en)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{p.payment_terms_days} {t('hari', 'days')}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{p.ar_balance !== 0 ? formatIDR(p.ar_balance) : '—'}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{p.ap_balance !== 0 ? formatIDR(p.ap_balance) : '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                      <button type="button" style={linkBtn} onClick={() => setEditing(p)}>{t('Edit', 'Edit')}</button>
                      <button type="button" style={linkBtn} onClick={() => run(() => partyDb.setActive(p.id, p.is_active !== 1))}>
                        {p.is_active === 1 ? t('Nonaktifkan', 'Deactivate') : t('Aktifkan', 'Activate')}
                      </button>
                      {p.usage_count === 0 && (
                        <button
                          type="button"
                          style={{ ...linkBtn, color: 'var(--expense)' }}
                          onClick={() => { if (confirm(t(`Hapus "${p.name}"?`, `Delete "${p.name}"?`))) run(() => partyDb.delete(p.id)) }}
                        >
                          {t('Hapus', 'Delete')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && activeCompanyId && (
        <PartyFormModal
          companyId={activeCompanyId}
          party={editing === 'new' ? null : editing}
          defaultType={filter === 'VENDOR' ? 'VENDOR' : 'CUSTOMER'}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
        />
      )}
    </div>
  )
}
