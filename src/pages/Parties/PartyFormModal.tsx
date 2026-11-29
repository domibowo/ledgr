import { useState } from 'react'
import { X } from 'lucide-react'
import type { Party, PartyType } from '../../types/party.types'
import { partyDb } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { useTranslation } from '../../lib/i18n'

type Props = {
  companyId: string
  party?: Party | null
  /** Pre-selected type for a brand-new party (e.g. "customer" when opened from a receivable line). */
  defaultType?: PartyType
  /** Pre-filled for a brand-new party, e.g. from a document that was just read. */
  initialName?: string
  initialNpwp?: string
  onSaved: (party: Party) => void
  onClose: () => void
}

const TYPES: { value: PartyType; id: string; en: string }[] = [
  { value: 'CUSTOMER', id: 'Pelanggan', en: 'Customer' },
  { value: 'VENDOR', id: 'Pemasok', en: 'Vendor' },
  { value: 'BOTH', id: 'Pelanggan & Pemasok', en: 'Customer & Vendor' },
]

export function PartyFormModal({ companyId, party, defaultType = 'CUSTOMER', initialName = '', initialNpwp = '', onSaved, onClose }: Props) {
  const { t } = useTranslation()
  const [type, setType] = useState<PartyType>(party?.type ?? defaultType)
  const [name, setName] = useState(party?.name ?? initialName)
  const [npwp, setNpwp] = useState(party?.npwp ?? initialNpwp)
  const [address, setAddress] = useState(party?.address ?? '')
  const [email, setEmail] = useState(party?.email ?? '')
  const [phone, setPhone] = useState(party?.phone ?? '')
  const [terms, setTerms] = useState(String(party?.payment_terms_days ?? 30))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canSave = name.trim() !== '' && terms.trim() !== '' && !saving

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    setError(null)
    try {
      const res = await partyDb.upsert({
        id: party?.id ?? crypto.randomUUID(),
        company_id: companyId,
        type,
        name: name.trim(),
        npwp: npwp.trim() || null,
        address: address.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        payment_terms_days: Number(terms),
        is_active: party?.is_active ?? 1,
      })
      onSaved(res.party)
    } catch (err) {
      setError(ipcErrorMessage(err))
      setSaving(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
    color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box',
  }
  const labelStyle: React.CSSProperties = {
    fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block',
  }

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 520, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            {party ? t('Edit Pihak', 'Edit Party') : t('Tambah Pelanggan / Pemasok', 'Add Customer / Vendor')}
          </h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Jenis *', 'Type *')}</label>
            <div style={{ display: 'inline-flex', gap: 4, background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
              {TYPES.map(o => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setType(o.value)}
                  style={{
                    padding: '5px 14px', borderRadius: 6, border: 'none', fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
                    background: type === o.value ? 'var(--brand)' : 'transparent',
                    color: type === o.value ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {t(o.id, o.en)}
                </button>
              ))}
            </div>
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Nama *', 'Name *')}</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="PT Maju Bersama" style={inputStyle} autoFocus />
          </div>
          <div>
            <label style={labelStyle}>NPWP</label>
            <input type="text" value={npwp} onChange={e => setNpwp(e.target.value)} placeholder="01.234.567.8-901.000" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Termin pembayaran (hari) *', 'Payment terms (days) *')}</label>
            <input type="number" min={0} max={3650} value={terms} onChange={e => setTerms(e.target.value)} style={{ ...inputStyle, textAlign: 'right' }} />
          </div>
          <div>
            <label style={labelStyle}>Email</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Telepon', 'Phone')}</label>
            <input type="text" value={phone} onChange={e => setPhone(e.target.value)} style={inputStyle} />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Alamat', 'Address')}</label>
            <input type="text" value={address} onChange={e => setAddress(e.target.value)} style={inputStyle} />
          </div>
        </div>

        {error && (
          <div role="alert" style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>
            {error}
          </div>
        )}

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
            {saving ? t('Menyimpan…', 'Saving…') : t('Simpan', 'Save')}
          </button>
        </div>
      </div>
    </div>
  )
}
