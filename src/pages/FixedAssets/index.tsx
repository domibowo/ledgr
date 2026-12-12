import { useEffect, useState } from 'react'
import { PlusCircle, Trash2, X, Zap, Power, PackageMinus, Undo2 } from 'lucide-react'
import { useCompanyStore } from '../../store/company.store'
import { fixedAssetDb, type FixedAsset, type FixedAssetInput } from '../../lib/db'
import { accountDb } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'
import type { Account } from '../../types/account.types'
import { InfoTip } from '../../components/InfoTip'
import { NoCompanyNotice } from '../../components/NoCompanyNotice'
import { DisposeModal } from './DisposeModal'

const MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

export function FixedAssets() {
  const { t } = useTranslation()
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const company = activeCompany()
  const [assets, setAssets] = useState<FixedAsset[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [disposing, setDisposing] = useState<FixedAsset | null>(null)

  const now = new Date()
  const [depMonth, setDepMonth] = useState(now.getMonth() + 1)
  const [depYear, setDepYear] = useState(now.getFullYear())
  const [generating, setGenerating] = useState(false)
  const [genResult, setGenResult] = useState<{ generated: string[]; skipped: string[] } | null>(null)

  function load() {
    if (!isElectron || !activeCompanyId) { setLoading(false); return }
    setLoading(true)
    Promise.all([fixedAssetDb.list(activeCompanyId), accountDb.list(activeCompanyId)]).then(([a, acc]) => {
      setAssets(a); setAccounts(acc); setLoading(false)
    })
  }

  useEffect(load, [activeCompanyId])

  async function handleToggle(id: string, isActive: number) {
    setBusyId(id)
    await fixedAssetDb.toggleActive(id, isActive === 0)
    load()
    setBusyId(null)
  }

  async function handleDelete(id: string) {
    if (!confirm(t('Hapus aset ini?', 'Delete this asset?'))) return
    setBusyId(id)
    try {
      await fixedAssetDb.delete(id)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleCancelDisposal(a: FixedAsset) {
    if (!confirm(t(`Batalkan pelepasan "${a.name}"? Jurnal pelepasannya dihapus dan aset kembali aktif.`, `Cancel the disposal of "${a.name}"? Its disposal journal is deleted and the asset is active again.`))) return
    setBusyId(a.id)
    try {
      await fixedAssetDb.cancelDisposal(a.id)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleGenerate() {
    if (!activeCompanyId) return
    setGenerating(true)
    setGenResult(null)
    try {
      const res = await fixedAssetDb.generateDepreciation(activeCompanyId, depMonth, depYear)
      setGenResult({ generated: res.generated, skipped: res.skipped })
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setGenerating(false)
    }
  }

  const thStyle: React.CSSProperties = {
    padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
    textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)',
  }
  const tdStyle: React.CSSProperties = { padding: '12px 14px', fontSize: 13, color: 'var(--text-primary)', verticalAlign: 'middle' }
  const iconBtnStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28,
    border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-secondary)', cursor: 'pointer',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Aset Tetap', 'Fixed Assets')}<InfoTip id="page.fixed-assets" /></h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px 0' }}>
        {t('Daftar aset dan penyusutan garis lurus otomatis', 'Asset list with automatic straight-line depreciation')}{company ? ` — ${company.name}` : ''}
      </p>

      {!activeCompanyId ? (
        <NoCompanyNotice />
      ) : (
        <>
          {/* Depreciation generator bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 14, marginBottom: 16, flexWrap: 'wrap' }}>
            <Zap size={16} color="var(--brand)" />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Buat Jurnal Penyusutan:', 'Generate Depreciation Journal:')}</span>
            <select value={depMonth} onChange={e => setDepMonth(parseInt(e.target.value))} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
              {MONTHS.map((m, i) => <option key={i + 1} value={i + 1}>{m}</option>)}
            </select>
            <select value={depYear} onChange={e => setDepYear(parseInt(e.target.value))} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}>
              {Array.from({ length: now.getFullYear() + 1 - 2023 + 1 }, (_, i) => 2023 + i).map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating || assets.length === 0}
              style={{ padding: '7px 16px', borderRadius: 8, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', opacity: generating ? 0.7 : 1 }}
            >
              {generating ? t('Membuat…', 'Generating…') : t('Buat Jurnal', 'Generate Journal')}
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: 'transparent', border: '1px solid var(--brand)', color: 'var(--brand)', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <PlusCircle size={15} /> {t('Tambah Aset', 'Add Asset')}
            </button>
          </div>

          {genResult && (
            <div style={{ background: 'var(--income-bg)', border: '1px solid var(--income)', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 12 }}>
              {genResult.generated.length > 0 && <div style={{ color: 'var(--income)', fontWeight: 600 }}>✓ {t(`${genResult.generated.length} jurnal dibuat`, `${genResult.generated.length} journal(s) generated`)}: {genResult.generated.join(', ')}</div>}
              {genResult.skipped.length > 0 && <div style={{ color: 'var(--text-hint)', marginTop: 4 }}>{t('Dilewati', 'Skipped')}: {genResult.skipped.join(', ')}</div>}
              {genResult.generated.length === 0 && genResult.skipped.length === 0 && <div style={{ color: 'var(--text-hint)' }}>{t('Tidak ada aset aktif untuk diproses.', 'No active assets to process.')}</div>}
            </div>
          )}

          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>{t('Nama Aset', 'Asset Name')}</th>
                  <th style={thStyle}>{t('Tgl Perolehan', 'Acquisition Date')}</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>{t('Harga Perolehan', 'Acquisition Cost')}</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>{t('Akum. Penyusutan', 'Accum. Depreciation')}</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>{t('Nilai Buku', 'Book Value')}</th>
                  <th style={thStyle}>{t('Status', 'Status')}</th>
                  <th style={{ ...thStyle, textAlign: 'center' }}>{t('Aksi', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Memuat…', 'Loading…')}</td></tr>
                ) : assets.length === 0 ? (
                  <tr><td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>{t('Belum ada aset terdaftar.', 'No assets registered yet.')}</td></tr>
                ) : (
                  assets.map(a => (
                    <tr key={a.id} style={{ borderBottom: '1px solid var(--border)', opacity: a.is_active ? 1 : 0.5 }}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>
                        {a.name}
                        {a.category && <div style={{ fontSize: 11, color: 'var(--text-hint)', fontWeight: 400 }}>{a.category}</div>}
                      </td>
                      <td style={tdStyle}>{formatDate(a.acquisition_date)}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(a.acquisition_cost)}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{formatIDR(a.accumulatedDepreciation)}</td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600 }}>{formatIDR(a.bookValue)}</td>
                      <td style={tdStyle}>
                        {a.disposed ? (
                          <>
                            <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--border)', color: 'var(--text-secondary)' }}>{t('Dilepas', 'Disposed')} {a.disposed_date ? formatDate(a.disposed_date) : ''}</span>
                            <div style={{ fontSize: 11, marginTop: 3, color: (a.disposalGainLoss ?? 0) > 0 ? 'var(--income)' : (a.disposalGainLoss ?? 0) < 0 ? 'var(--expense)' : 'var(--text-hint)' }}>
                              {(a.disposalGainLoss ?? 0) > 0 ? t('Laba', 'Gain') : (a.disposalGainLoss ?? 0) < 0 ? t('Rugi', 'Loss') : t('Tanpa laba/rugi', 'No gain/loss')}
                              {(a.disposalGainLoss ?? 0) !== 0 && ` ${formatIDR(Math.abs(a.disposalGainLoss ?? 0))}`}
                              {` · ${t('hasil', 'proceeds')} ${formatIDR(a.disposalProceeds ?? 0)}`}
                            </div>
                          </>
                        ) : a.fullyDepreciated ? (
                          <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--border)', color: 'var(--text-secondary)' }}>{t('Lunas Susut', 'Fully Depreciated')}</span>
                        ) : a.is_active ? (
                          <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--income-bg)', color: 'var(--income)' }}>{t('Aktif', 'Active')}</span>
                        ) : (
                          <span style={{ padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: 'var(--pending-bg)', color: 'var(--pending)' }}>{t('Nonaktif', 'Inactive')}</span>
                        )}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          {a.disposed ? (
                            <button type="button" onClick={() => handleCancelDisposal(a)} disabled={busyId === a.id} title={t('Batalkan pelepasan', 'Cancel disposal')} style={iconBtnStyle}>
                              <Undo2 size={13} />
                            </button>
                          ) : (
                            <>
                              <button type="button" onClick={() => setDisposing(a)} disabled={busyId === a.id} title={t('Lepas aset (jual / hapuskan)', 'Dispose of asset (sell / write off)')} style={iconBtnStyle}>
                                <PackageMinus size={13} />
                              </button>
                              <button type="button" onClick={() => handleToggle(a.id, a.is_active)} disabled={busyId === a.id} title={a.is_active ? t('Nonaktifkan', 'Deactivate') : t('Aktifkan', 'Activate')} style={iconBtnStyle}>
                                <Power size={13} />
                              </button>
                            </>
                          )}
                          <button type="button" onClick={() => handleDelete(a.id)} disabled={busyId === a.id} title={t('Hapus', 'Delete')} style={iconBtnStyle}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {disposing && (
        <DisposeModal
          asset={disposing}
          accounts={accounts}
          onClose={() => setDisposing(null)}
          onDone={() => { setDisposing(null); load() }}
        />
      )}

      {formOpen && activeCompanyId && (
        <AssetFormModal
          companyId={activeCompanyId}
          accounts={accounts}
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); load() }}
        />
      )}
    </div>
  )
}

function AssetFormModal({ companyId, accounts, onClose, onSaved }: {
  companyId: string; accounts: Account[]; onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [assetAccountId, setAssetAccountId] = useState('')
  const [deprAccountId, setDeprAccountId] = useState('')
  const [accumAccountId, setAccumAccountId] = useState('')
  const [acquisitionDate, setAcquisitionDate] = useState('')
  const [cost, setCost] = useState('')
  const [salvage, setSalvage] = useState('0')
  const [usefulLife, setUsefulLife] = useState('36')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const assetAccounts = accounts.filter(a => a.type === 'ASSET')
  const expenseAccounts = accounts.filter(a => a.type === 'EXPENSE')

  const canSave = name.trim() && assetAccountId && deprAccountId && accumAccountId && acquisitionDate && cost && usefulLife

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    setError(null)
    const input: FixedAssetInput = {
      company_id: companyId, name: name.trim(), category: category.trim() || undefined,
      asset_account_id: assetAccountId, depreciation_account_id: deprAccountId, accum_depr_account_id: accumAccountId,
      acquisition_date: acquisitionDate, acquisition_cost: parseFloat(cost), salvage_value: parseFloat(salvage) || 0,
      useful_life_months: parseInt(usefulLife),
    }
    try {
      await fixedAssetDb.create(input)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
    color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box',
  }
  const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 480, maxHeight: '85vh', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Tambah Aset Tetap', 'Add Fixed Asset')}</h2>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <div>
          <label style={labelStyle}>{t('Nama Aset *', 'Asset Name *')}</label>
          <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('Mobil Operasional', 'Operational Vehicle')} style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>{t('Kategori', 'Category')}</label>
          <input type="text" value={category} onChange={e => setCategory(e.target.value)} placeholder={t('Kendaraan (opsional)', 'Vehicle (optional)')} style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>{t('Akun Aset *', 'Asset Account *')}</label>
          <select value={assetAccountId} onChange={e => setAssetAccountId(e.target.value)} style={inputStyle}>
            <option value="">{t('Pilih akun...', 'Select account...')}</option>
            {assetAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Akun Beban Penyusutan *', 'Depreciation Expense Account *')}</label>
            <select value={deprAccountId} onChange={e => setDeprAccountId(e.target.value)} style={inputStyle}>
              <option value="">{t('Pilih akun...', 'Select account...')}</option>
              {expenseAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
          </div>
          <div>
            <label style={labelStyle}>{t('Akun Akum. Penyusutan *', 'Accum. Depreciation Account *')}</label>
            <select value={accumAccountId} onChange={e => setAccumAccountId(e.target.value)} style={inputStyle}>
              <option value="">{t('Pilih akun...', 'Select account...')}</option>
              {assetAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Tanggal Perolehan *', 'Acquisition Date *')}</label>
            <input type="date" value={acquisitionDate} onChange={e => setAcquisitionDate(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Umur Ekonomis (bulan) *', 'Useful Life (months) *')}</label>
            <input type="number" value={usefulLife} onChange={e => setUsefulLife(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Harga Perolehan (Rp) *', 'Acquisition Cost (Rp) *')}</label>
            <input type="number" value={cost} onChange={e => setCost(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Nilai Residu (Rp)', 'Salvage Value (Rp)')}</label>
            <input type="number" value={salvage} onChange={e => setSalvage(e.target.value)} style={inputStyle} />
          </div>
        </div>

        {error && <div style={{ fontSize: 12, color: 'var(--expense)', padding: '8px 10px', background: 'var(--expense-bg)', borderRadius: 6 }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={handleSave} disabled={!canSave || saving} style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: canSave ? 'var(--brand)' : 'var(--border)', color: canSave ? '#fff' : 'var(--text-hint)', fontSize: 13, fontWeight: 600, cursor: canSave ? 'pointer' : 'not-allowed' }}>
            {saving ? t('Menyimpan…', 'Saving…') : t('Simpan', 'Save')}
          </button>
        </div>
      </div>
    </div>
  )
}
