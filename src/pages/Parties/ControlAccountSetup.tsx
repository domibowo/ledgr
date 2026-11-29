import { useState } from 'react'
import { Info } from 'lucide-react'
import type { Account } from '../../types/account.types'
import { AR_CONTROL, AP_CONTROL } from '../../types/party.types'
import { accountDb } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { useTranslation } from '../../lib/i18n'

type Props = {
  accounts: Account[]
  /** Called after an account was tagged, so the page can reload. */
  onChanged: () => void
}

// Existing charts of accounts have no AR/AP tag. Rather than guessing silently, we suggest
// accounts by name and let the user confirm each one.
const AR_NAME = /piutang\s+usaha|accounts?\s+receivable|^piutang\b/i
const AP_NAME = /(utang|hutang)\s+usaha|accounts?\s+payable/i

function suggest(accounts: Account[], type: Account['type'], name: RegExp): Account[] {
  return accounts.filter(a => a.type === type && !a.is_header && a.is_active === 1 && !a.sub_type && name.test(a.name))
}

export function ControlAccountSetup({ accounts, onChanged }: Props) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const hasAr = accounts.some(a => a.sub_type === AR_CONTROL)
  const hasAp = accounts.some(a => a.sub_type === AP_CONTROL)
  if (hasAr && hasAp) return null

  async function mark(account: Account, subType: string) {
    setBusy(account.id)
    setError(null)
    try {
      await accountDb.upsert({ ...account, sub_type: subType })
      onChanged()
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const rows: { missing: boolean; subType: string; label: string; options: Account[] }[] = [
    {
      missing: !hasAr, subType: AR_CONTROL,
      label: t('Akun piutang usaha (dilacak per pelanggan)', 'Accounts receivable (tracked per customer)'),
      options: suggest(accounts, 'ASSET', AR_NAME),
    },
    {
      missing: !hasAp, subType: AP_CONTROL,
      label: t('Akun utang usaha (dilacak per pemasok)', 'Accounts payable (tracked per vendor)'),
      options: suggest(accounts, 'LIABILITY', AP_NAME),
    },
  ]

  return (
    <div style={{ padding: '12px 16px', borderRadius: 8, fontSize: 12.5, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          {t(
            'Tandai akun piutang dan utang usaha agar jurnal pada akun tersebut bisa dikaitkan ke pelanggan/pemasok. Jurnal yang sudah ada tidak berubah.',
            'Mark your receivable and payable accounts so journal lines on them can be linked to customers/vendors. Existing journal entries are not changed.',
          )}
        </span>
      </div>
      {rows.filter(r => r.missing).map(r => (
        <div key={r.subType} style={{ paddingLeft: 23 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{r.label}</div>
          {r.options.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {r.options.map(a => (
                <button
                  key={a.id}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => mark(a, r.subType)}
                  style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid var(--pending)', background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 12.5, fontWeight: 600, cursor: busy ? 'wait' : 'pointer' }}
                >
                  {t('Tandai', 'Mark')} {a.code} — {a.name}
                </button>
              ))}
            </div>
          ) : (
            <span style={{ color: 'var(--text-secondary)' }}>
              {t(
                'Tidak ada akun yang cocok. Di Buku Besar → Bagan Akun, edit akun terkait dan pilih "Klasifikasi Khusus".',
                'No matching account found. In Ledger → Chart of Accounts, edit the account and choose "Special Classification".',
              )}
            </span>
          )}
        </div>
      ))}
      {error && <div role="alert" style={{ paddingLeft: 23, color: 'var(--expense)' }}>{error}</div>}
    </div>
  )
}
