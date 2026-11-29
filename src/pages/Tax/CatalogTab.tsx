import { useCallback, useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { withholdingDb } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { useTranslation } from '../../lib/i18n'
import { ARTICLE_LABEL, type WithholdingArticle, type WithholdingType } from '../../types/withholding.types'

export function CatalogTab({ companyId }: { companyId: string }) {
  const { t } = useTranslation()
  const [types, setTypes] = useState<WithholdingType[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<WithholdingType | 'new' | null>(null)

  const load = useCallback(async () => {
    try { setTypes(await withholdingDb.types(companyId)); setError(null) } catch (err) { setError(ipcErrorMessage(err)) } finally { setLoading(false) }
  }, [companyId])
  useEffect(() => { load() }, [load])

  const th: React.CSSProperties = { padding: '9px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '9px 12px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  const link: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: '2px 6px' }
  const missing = types.filter(x => x.is_active === 1 && (x.rate === null || !x.tax_object_code)).length

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try { await action(); await load() } catch (err) { setError(ipcErrorMessage(err)) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 760 }}>
          {t(
            'Jenis pemotongan, tarif, dan kode objek pajak. Tarif dan kode mengikuti peraturan yang berlaku dan bisa berubah, jadi daftar ini bisa kamu ubah. Nilai awal hanya yang terkonfirmasi dari sumber DJP; tarif yang belum pasti dikosongkan, dan kode objek pajak selalu kamu isi sendiri dari daftar resmi DJP.',
            'Withholding types, rates and tax object codes. Rates and codes follow the regulations in force and can change, so you can edit this list. The starting values are only those confirmed from DJP sources; uncertain rates are left empty, and tax object codes are always entered by you from DJP’s official list.',
          )}
        </p>
        <button type="button" onClick={() => setEditing('new')} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', border: 'none', borderRadius: 7, background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <Plus size={15} /> {t('Tambah jenis', 'Add type')}
        </button>
      </div>

      {error && <div role="alert" style={{ padding: '9px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}
      {missing > 0 && (
        <div style={{ padding: '9px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)' }}>
          {t(`${missing} jenis aktif belum lengkap (tarif atau kode objek pajak kosong). Lengkapi sebelum dipakai untuk pelaporan.`, `${missing} active type(s) are incomplete (rate or tax object code empty). Complete them before using them for reporting.`)}
        </div>
      )}

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        {loading ? <p style={{ padding: 20, margin: 0, color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{t('Jenis', 'Type')}</th><th style={th}>{t('Pasal', 'Article')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Tarif', 'Rate')}</th>
                <th style={{ ...th, textAlign: 'right' }}>{t('× tanpa NPWP', '× no NPWP')}</th><th style={th}>{t('Kode objek pajak', 'Tax object code')}</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {types.map(x => (
                  <tr key={x.id} style={{ opacity: x.is_active === 1 ? 1 : 0.55 }}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{x.name}{x.is_active === 0 && <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--text-hint)' }}>({t('nonaktif', 'inactive')})</span>}</div>
                      {x.note && <div style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>{x.note}</div>}
                    </td>
                    <td style={td}>{ARTICLE_LABEL[x.article]}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{x.rate === null ? <span style={{ color: 'var(--pending)' }}>{t('belum diisi', 'not set')}</span> : `${x.rate}%`}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{x.non_npwp_multiplier > 1 ? `×${x.non_npwp_multiplier}` : '—'}</td>
                    <td style={td}>{x.tax_object_code ?? <span style={{ color: 'var(--text-hint)' }}>—</span>}</td>
                    <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" style={link} onClick={() => setEditing(x)}>{t('Edit', 'Edit')}</button>
                      <button type="button" style={link} onClick={() => run(() => withholdingDb.upsertType({ ...x, is_active: x.is_active === 1 ? 0 : 1 }))}>{x.is_active === 1 ? t('Nonaktifkan', 'Deactivate') : t('Aktifkan', 'Activate')}</button>
                      <button type="button" style={{ ...link, color: 'var(--expense)' }} onClick={() => { if (confirm(t(`Hapus "${x.name}"?`, `Delete "${x.name}"?`))) run(() => withholdingDb.deleteType(x.id)) }}>{t('Hapus', 'Delete')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && <TypeForm companyId={companyId} type={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

function TypeForm({ companyId, type, onClose, onSaved }: { companyId: string; type: WithholdingType | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const [article, setArticle] = useState<WithholdingArticle>(type?.article ?? 'PPH23')
  const [name, setName] = useState(type?.name ?? '')
  const [rate, setRate] = useState(type?.rate === null || type?.rate === undefined ? '' : String(type.rate))
  const [mult, setMult] = useState(String(type?.non_npwp_multiplier ?? 1))
  const [code, setCode] = useState(type?.tax_object_code ?? '')
  const [note, setNote] = useState(type?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true); setError(null)
    try {
      await withholdingDb.upsertType({ id: type?.id, company_id: companyId, article, name: name.trim(), rate: rate.trim() === '' ? null : Number(rate), non_npwp_multiplier: Number(mult), tax_object_code: code.trim() || null, note: note.trim() || null, is_active: type?.is_active ?? 1 })
      onSaved()
    } catch (err) { setError(ipcErrorMessage(err)); setSaving(false) }
  }

  const input: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box' }
  const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 560, maxWidth: 'calc(100vw - 32px)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{type ? t('Edit Jenis Pemotongan', 'Edit Withholding Type') : t('Tambah Jenis Pemotongan', 'Add Withholding Type')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Tutup', 'Close')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <div style={{ gridColumn: 'span 3' }}>
            <label style={label}>{t('Nama *', 'Name *')}</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} style={input} autoFocus />
          </div>
          <div>
            <label style={label}>{t('Pasal', 'Article')}</label>
            <select value={article} onChange={e => setArticle(e.target.value as WithholdingArticle)} style={input}>
              {(Object.keys(ARTICLE_LABEL) as WithholdingArticle[]).map(a => <option key={a} value={a}>{ARTICLE_LABEL[a]}</option>)}
            </select>
          </div>
          <div>
            <label style={label}>{t('Tarif (%)', 'Rate (%)')}</label>
            <input type="number" min={0} max={100} step="0.01" value={rate} onChange={e => setRate(e.target.value)} placeholder={t('kosong = belum diisi', 'empty = not set')} style={{ ...input, textAlign: 'right' }} />
          </div>
          <div>
            <label style={label}>{t('Kelipatan tanpa NPWP', 'No-NPWP multiplier')}</label>
            <input type="number" min={1} max={10} step="0.1" value={mult} onChange={e => setMult(e.target.value)} style={{ ...input, textAlign: 'right' }} />
          </div>
          <div style={{ gridColumn: 'span 3' }}>
            <label style={label}>{t('Kode objek pajak', 'Tax object code')}</label>
            <input type="text" value={code} onChange={e => setCode(e.target.value)} placeholder={t('dari daftar resmi DJP', 'from DJP’s official list')} style={input} />
          </div>
          <div style={{ gridColumn: 'span 3' }}>
            <label style={label}>{t('Catatan', 'Note')}</label>
            <input type="text" value={note} onChange={e => setNote(e.target.value)} style={input} />
          </div>
        </div>
        {error && <div role="alert" style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={save} disabled={saving || name.trim() === ''} style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: name.trim() === '' ? 'var(--border)' : 'var(--brand)', color: name.trim() === '' ? 'var(--text-hint)' : '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{saving ? t('Menyimpan…', 'Saving…') : t('Simpan', 'Save')}</button>
        </div>
      </div>
    </div>
  )
}
