import { useState } from 'react'
import { X } from 'lucide-react'
import type { Company, PphScheme } from '../../types/company.types'
import { PPH_SCHEMES } from '../../types/company.types'
import { useTranslation } from '../../lib/i18n'

type Props = {
  company?: Company
  onSave: (company: Company) => void
  onClose: () => void
}

function makeId() {
  return 'c-' + Math.random().toString(36).slice(2)
}

const MONTHS: { id: string; en: string }[] = [
  { id: 'Januari',   en: 'January' },
  { id: 'Februari',  en: 'February' },
  { id: 'Maret',     en: 'March' },
  { id: 'April',     en: 'April' },
  { id: 'Mei',       en: 'May' },
  { id: 'Juni',      en: 'June' },
  { id: 'Juli',      en: 'July' },
  { id: 'Agustus',   en: 'August' },
  { id: 'September', en: 'September' },
  { id: 'Oktober',   en: 'October' },
  { id: 'November',  en: 'November' },
  { id: 'Desember',  en: 'December' },
]

export function CompanyFormModal({ company, onSave, onClose }: Props) {
  const { t } = useTranslation()
  const [name, setName] = useState(company?.name ?? '')
  const [legalName, setLegalName] = useState(company?.legal_name ?? '')
  const [npwp, setNpwp] = useState(company?.npwp ?? '')
  const [address, setAddress] = useState(company?.address ?? '')
  const [phone, setPhone] = useState(company?.phone ?? '')
  const [email, setEmail] = useState(company?.email ?? '')
  const [currency, setCurrency] = useState(company?.currency ?? 'IDR')
  const [fiscalYearStart, setFiscalYearStart] = useState(company?.fiscal_year_start ?? 1)
  const [taxRate, setTaxRate] = useState(String(company?.tax_rate ?? 11))
  const [pphScheme, setPphScheme] = useState<PphScheme | ''>(company?.pph_scheme ?? '')

  const canSave = name.trim() !== ''

  function handleSave() {
    if (!canSave) return
    const now = new Date().toISOString()
    onSave({
      id: company?.id ?? makeId(),
      name: name.trim(),
      legal_name: legalName.trim() || undefined,
      npwp: npwp.trim() || undefined,
      address: address.trim() || undefined,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      currency,
      fiscal_year_start: fiscalYearStart,
      tax_rate: parseFloat(taxRate) || 0,
      pph_scheme: pphScheme || null,
      is_active: company?.is_active ?? 0,
      created_at: company?.created_at ?? now,
      updated_at: now,
    })
  }

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px',
    border: '1px solid var(--border)',
    borderRadius: 6,
    background: 'var(--card-bg)',
    color: 'var(--text-primary)',
    fontSize: 13,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  }

  const labelStyle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--text-secondary)',
    marginBottom: 4,
    display: 'block',
  }

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 560, maxHeight: '90vh', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            {company ? t('Edit Perusahaan', 'Edit Company') : t('Tambah Perusahaan Baru', 'Add New Company')}
          </h2>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Nama Perusahaan *', 'Company Name *')}</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('PT Contoh Indonesia', 'PT Contoh Indonesia')} style={inputStyle} />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Nama Legal', 'Legal Name')}</label>
            <input type="text" value={legalName} onChange={e => setLegalName(e.target.value)} placeholder={t('Nama lengkap sesuai akta', 'Full legal name per deed of establishment')} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>NPWP</label>
            <input type="text" value={npwp} onChange={e => setNpwp(e.target.value)} placeholder="00.000.000.0-000.000" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Email</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="finance@perusahaan.com" style={inputStyle} />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Alamat', 'Address')}</label>
            <input type="text" value={address} onChange={e => setAddress(e.target.value)} placeholder={t('Jl. Nama Jalan No. 1, Kota', 'Street Name No. 1, City')} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Telepon', 'Phone')}</label>
            <input type="text" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+62 21 1234 5678" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Mata Uang', 'Currency')}</label>
            <select value={currency} onChange={e => setCurrency(e.target.value)} style={inputStyle}>
              <option value="IDR">IDR — Rupiah</option>
              <option value="USD">USD — US Dollar</option>
              <option value="SGD">SGD — Singapore Dollar</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>{t('Awal Tahun Fiskal', 'Fiscal Year Start')}</label>
            <select value={fiscalYearStart} onChange={e => setFiscalYearStart(parseInt(e.target.value))} style={inputStyle}>
              {MONTHS.map((m, i) => <option key={i + 1} value={i + 1}>{t(m.id, m.en)}</option>)}
            </select>
          </div>
          <div>
            <label style={labelStyle}>{t('Tarif PPN (%)', 'VAT Rate (%)')}</label>
            <input type="number" min={0} max={100} value={taxRate} onChange={e => setTaxRate(e.target.value)} placeholder="11" style={{ ...inputStyle, textAlign: 'right' }} />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <label style={labelStyle}>{t('Skema PPh Badan', 'Corporate Income Tax Scheme')}</label>
            <select value={pphScheme} onChange={e => setPphScheme(e.target.value as PphScheme | '')} style={inputStyle}>
              <option value="">{t('Belum diatur — tidak tampilkan estimasi PPh di laporan', 'Not set — do not show PPh estimate in reports')}</option>
              {PPH_SCHEMES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <p style={{ margin: '5px 0 0', fontSize: 11, color: 'var(--text-hint)', lineHeight: 1.5 }}>
              {pphScheme
                ? PPH_SCHEMES.find(s => s.value === pphScheme)?.description
                : t('Menentukan estimasi PPh Badan yang ditampilkan pada Laporan Laba Rugi. Ini perkiraan sederhana untuk pelaporan internal — bukan pengganti perhitungan SPT Tahunan.', 'Determines the estimated corporate income tax shown on the Profit & Loss Report. This is a simple estimate for internal reporting — not a substitute for the annual tax return calculation.')}
            </p>
          </div>
        </div>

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
            {t('Simpan', 'Save')}
          </button>
        </div>
      </div>
    </div>
  )
}
