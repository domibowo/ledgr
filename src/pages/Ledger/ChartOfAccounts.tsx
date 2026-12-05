import { Fragment, useState, useEffect } from 'react'
import { PlusCircle, Pencil, Search } from 'lucide-react'
import type { Account, AccountType } from '../../types/account.types'
import { standardAccounts } from './standardAccounts'
import { AccountFormModal } from './AccountFormModal'
import { accountDb } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'

const TYPE_META: Record<AccountType, { id: string; en: string; color: string; bg: string }> = {
  ASSET:     { id: 'Aset',        en: 'Asset',     color: 'var(--brand)',   bg: 'var(--brand-light)' },
  LIABILITY: { id: 'Kewajiban',   en: 'Liability', color: 'var(--expense)', bg: 'var(--expense-bg)' },
  EQUITY:    { id: 'Ekuitas',     en: 'Equity',    color: 'var(--pending)', bg: 'var(--pending-bg)' },
  INCOME:    { id: 'Pendapatan',  en: 'Income',    color: 'var(--income)',  bg: 'var(--income-bg)' },
  EXPENSE:   { id: 'Beban',       en: 'Expense',   color: 'var(--expense)', bg: 'var(--expense-bg)' },
}

const TYPE_ORDER: AccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']

export function ChartOfAccounts() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [search,   setSearch]   = useState('')
  const [modal,    setModal]    = useState<{ open: boolean; account?: Account }>({ open: false })

  useEffect(() => {
    if (!isElectron || !activeCompanyId) { setAccounts([]); return }
    accountDb.list(activeCompanyId).then(setAccounts)
  }, [activeCompanyId])

  async function fillStandard() {
    if (!isElectron || !activeCompanyId) return
    await accountDb.bulkInsert(standardAccounts(activeCompanyId))
    setAccounts(await accountDb.list(activeCompanyId))
  }

  async function saveAccount(account: Account) {
    if (isElectron && activeCompanyId) {
      await accountDb.upsert({ ...account, company_id: activeCompanyId })
      const rows = await accountDb.list(activeCompanyId)
      setAccounts(rows)
    } else {
      const idx = accounts.findIndex(a => a.id === account.id)
      if (idx >= 0) { const next = [...accounts]; next[idx] = account; setAccounts(next) }
      else setAccounts(prev => [...prev, account])
    }
  }

  const filtered = accounts.filter(a => {
    const q = search.toLowerCase()
    return a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)
  })

  const grouped = TYPE_ORDER.reduce<Record<AccountType, Account[]>>((acc, type) => {
    acc[type] = filtered.filter(a => a.type === type)
    return acc
  }, {} as Record<AccountType, Account[]>)

  async function handleSave(account: Account) {
    await saveAccount(account)
    setModal({ open: false })
  }

  async function toggleActive(id: string) {
    const account = accounts.find(a => a.id === id)
    if (!account) return
    const updated = { ...account, is_active: account.is_active === 1 ? 0 : 1 }
    await saveAccount(updated)
  }

  const thStyle: React.CSSProperties = {
    padding: '10px 14px',
    textAlign: 'left',
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--text-hint)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    background: 'var(--page-bg)',
    borderBottom: '1px solid var(--border)',
    whiteSpace: 'nowrap',
  }

  const tdStyle: React.CSSProperties = {
    padding: '11px 14px',
    fontSize: 13,
    color: 'var(--text-primary)',
    verticalAlign: 'middle',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Daftar Akun', 'Chart of Accounts')}</h2>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            {accounts.length} {t('akun terdaftar', 'accounts registered')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ open: true })}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
        >
          <PlusCircle size={15} />
          {t('Tambah Akun', 'Add Account')}
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}>
        <Search size={15} color="var(--text-hint)" />
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('Cari berdasarkan kode atau nama akun…', 'Search by account code or name…')}
          style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 13, color: 'var(--text-primary)' }}
        />
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle}>{t('Kode', 'Code')}</th>
                <th style={thStyle}>{t('Nama Akun', 'Account Name')}</th>
                <th style={thStyle}>{t('Tipe', 'Type')}</th>
                <th style={thStyle}>{t('Saldo Normal', 'Normal Balance')}</th>
                <th style={{ ...thStyle, textAlign: 'center' }}>{t('Status', 'Status')}</th>
                <th style={{ ...thStyle, textAlign: 'center' }}>{t('Aksi', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {TYPE_ORDER.map(type => {
                const rows = grouped[type]
                if (rows.length === 0) return null
                const meta = TYPE_META[type]
                return (
                  <Fragment key={type}>
                    <tr>
                      <td
                        colSpan={6}
                        style={{
                          padding: '8px 14px',
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          color: meta.color,
                          background: meta.bg,
                          borderBottom: '1px solid var(--border)',
                          borderTop: '1px solid var(--border)',
                        }}
                      >
                        {t(meta.id, meta.en)}
                      </td>
                    </tr>
                    {rows.map(account => (
                      <tr
                        key={account.id}
                        style={{ borderBottom: '1px solid var(--border)', opacity: account.is_active ? 1 : 0.5 }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--page-bg)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <td style={{ ...tdStyle, fontFamily: 'monospace', fontWeight: 600, color: 'var(--brand)' }}>
                          {account.code}
                        </td>
                        <td style={tdStyle}>
                          <span style={{ fontWeight: account.is_header ? 700 : 400 }}>{account.name}</span>
                          {account.description && (
                            <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 2 }}>{account.description}</div>
                          )}
                        </td>
                        <td style={tdStyle}>
                          <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, color: meta.color, background: meta.bg }}>
                            {t(meta.id, meta.en)}
                          </span>
                        </td>
                        <td style={{ ...tdStyle, color: 'var(--text-secondary)' }}>
                          {account.normal_balance === 'DEBIT' ? t('Debit', 'Debit') : t('Kredit', 'Credit')}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'center' }}>
                          <span
                            style={{
                              padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700,
                              background: account.is_active ? 'var(--income-bg)' : 'var(--border)',
                              color: account.is_active ? 'var(--income)' : 'var(--text-secondary)',
                            }}
                          >
                            {account.is_active ? t('Aktif', 'Active') : t('Nonaktif', 'Inactive')}
                          </span>
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                            <button
                              type="button"
                              onClick={() => setModal({ open: true, account })}
                              title={t('Edit', 'Edit')}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                            >
                              <Pencil size={11} /> {t('Edit', 'Edit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleActive(account.id)}
                              title={account.is_active ? t('Nonaktifkan', 'Deactivate') : t('Aktifkan', 'Activate')}
                              style={{ padding: '4px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: account.is_active ? 'var(--expense)' : 'var(--income)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                            >
                              {account.is_active ? t('Nonaktif', 'Deactivate') : t('Aktifkan', 'Activate')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>
                    {!activeCompanyId ? (
                      t('Belum ada perusahaan aktif. Buat atau pilih perusahaan di menu Perusahaan terlebih dahulu.', 'No active company. Create or select one under Companies first.')
                    ) : accounts.length === 0 ? (
                      <>
                        <div style={{ marginBottom: 12 }}>{t('Belum ada akun. Tambahkan sendiri lewat “Tambah Akun”, atau mulai dari bagan akun standar.', 'No accounts yet. Add your own with “Add Account”, or start from a standard chart.')}</div>
                        <button
                          type="button"
                          onClick={fillStandard}
                          style={{ padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                        >
                          {t('Isi bagan akun standar (14 akun)', 'Add standard chart (14 accounts)')}
                        </button>
                      </>
                    ) : t('Tidak ada akun ditemukan', 'No accounts found')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modal.open && (
        <AccountFormModal
          account={modal.account}
          onSave={handleSave}
          onClose={() => setModal({ open: false })}
        />
      )}
    </div>
  )
}
