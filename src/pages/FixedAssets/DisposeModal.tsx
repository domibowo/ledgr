import { useMemo, useState } from 'react'
import { X, AlertTriangle } from 'lucide-react'
import { fixedAssetDb, type FixedAsset } from '../../lib/db'
import { useTranslation } from '../../lib/i18n'
import { formatIDR } from '../../utils/currency'
import { localToday } from '../../utils/date'
import { computeDisposal } from '../../../electron/assetDisposal'
import { depreciationGap } from './disposalHint'
import type { Account } from '../../types/account.types'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const monthLabel = (m: { year: number; month: number }) => `${MONTH_NAMES[m.month - 1]} ${m.year}`

export function DisposeModal({ asset, accounts, onClose, onDone }: {
  asset: FixedAsset; accounts: Account[]; onClose: () => void; onDone: () => void
}) {
  const { t } = useTranslation()
  const received = accounts.filter(a => a.type === 'ASSET' && !a.is_header && a.is_active === 1 && a.id !== asset.asset_account_id && a.id !== asset.accum_depr_account_id)
  const gainLoss = accounts.filter(a => (a.type === 'INCOME' || a.type === 'EXPENSE') && !a.is_header && a.is_active === 1)
  const [date, setDate] = useState(localToday())
  const [proceeds, setProceeds] = useState('0')
  const [proceedsAccountId, setProceedsAccountId] = useState(received.find(a => a.sub_type === 'CASH_BANK')?.id ?? '')
  const [gainLossAccountId, setGainLossAccountId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amount = parseFloat(proceeds) || 0
  const calc = useMemo(() => {
    try { return computeDisposal({ cost: asset.acquisition_cost, accumulated: asset.accumulatedDepreciation, proceeds: amount }) } catch { return null }
  }, [asset, amount])
  const gap = depreciationGap(asset, date)
  const needsGainLoss = !!calc && calc.gainLoss !== 0
  const needsProceedsAccount = amount > 0
  const canSave = !!calc && /^\d{4}-\d{2}-\d{2}$/.test(date) && (!needsProceedsAccount || !!proceedsAccountId) && (!needsGainLoss || !!gainLossAccountId)

  async function handleSave() {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      await fixedAssetDb.dispose(asset.id, {
        date, proceeds: amount,
        proceeds_account_id: needsProceedsAccount ? proceedsAccountId : null,
        gain_loss_account_id: needsGainLoss ? gainLossAccountId : null,
      })
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally { setSaving(false) }
  }

  const inputStyle: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box' }
  const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }
  const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--text-secondary)' }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={t('Lepas Aset', 'Dispose of Asset')} style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width: 500, maxHeight: '88vh', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Lepas Aset', 'Dispose of Asset')}: {asset.name}</h2>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>{t('Tanggal Pelepasan *', 'Disposal Date *')}</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('Hasil Pelepasan (Rp)', 'Proceeds (Rp)')}</label>
            <input type="number" min="0" value={proceeds} onChange={e => setProceeds(e.target.value)} style={inputStyle} />
          </div>
        </div>
        <p style={{ margin: '-6px 0 0', fontSize: 11, color: 'var(--text-hint)' }}>{t('Isi 0 jika aset dibuang atau dihapuskan tanpa hasil.', 'Enter 0 if the asset is scrapped or written off for nothing.')}</p>

        {needsProceedsAccount && (
          <div>
            <label style={labelStyle}>{t('Diterima di akun *', 'Received in account *')}</label>
            <select value={proceedsAccountId} onChange={e => setProceedsAccountId(e.target.value)} style={inputStyle}>
              <option value="">{t('Pilih akun (kas, bank, atau piutang)...', 'Select account (cash, bank or receivable)...')}</option>
              {received.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
          </div>
        )}

        {needsGainLoss && calc && (
          <div>
            <label style={labelStyle}>{calc.gainLoss > 0 ? t('Akun laba pelepasan *', 'Gain account *') : t('Akun rugi pelepasan *', 'Loss account *')}</label>
            <select value={gainLossAccountId} onChange={e => setGainLossAccountId(e.target.value)} style={inputStyle}>
              <option value="">{t('Pilih akun pendapatan atau beban...', 'Select an income or expense account...')}</option>
              {gainLoss.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
            {gainLoss.length === 0 && <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--pending)' }}>{t('Belum ada akun pendapatan atau beban. Tambahkan dulu di Buku Besar (mis. "Laba/Rugi Pelepasan Aset").', 'No income or expense accounts yet. Add one in the Ledger first (e.g. "Gain/Loss on Asset Disposal").')}</p>}
          </div>
        )}

        {gap && (
          <div role="alert" style={{ display: 'flex', gap: 8, padding: '9px 12px', borderRadius: 8, background: 'var(--pending-bg)', border: '1px solid var(--pending)', color: 'var(--pending)', fontSize: 12 }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              {gap.last
                ? t(`Penyusutan terakhir yang tercatat: ${monthLabel(gap.last)}.`, `Last depreciation recorded: ${monthLabel(gap.last)}.`)
                : t('Belum ada penyusutan yang tercatat untuk aset ini.', 'No depreciation has been recorded for this asset yet.')}{' '}
              {t(`Buat jurnal penyusutan sampai ${monthLabel(gap.need)} lebih dulu supaya nilai buku dan laba/rugi tepat. Kalau penyusutan memang tidak dicatat di Ledgr, lanjutkan saja: nilai buku dihitung dari yang tercatat.`, `Generate depreciation up to ${monthLabel(gap.need)} first so the book value and gain/loss are right. If depreciation is not kept in Ledgr, carry on: book value is taken from what is recorded.`)}
            </span>
          </div>
        )}

        <div style={{ background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={row}><span>{t('Harga perolehan', 'Acquisition cost')}</span><span>{formatIDR(asset.acquisition_cost)}</span></div>
          <div style={row}><span>{t('Akumulasi penyusutan (tercatat)', 'Accumulated depreciation (recorded)')}</span><span>− {formatIDR(asset.accumulatedDepreciation)}</span></div>
          <div style={{ ...row, fontWeight: 700, color: 'var(--text-primary)', borderTop: '1px solid var(--border)', paddingTop: 5 }}><span>{t('Nilai buku', 'Book value')}</span><span>{formatIDR(calc?.bookValue ?? asset.bookValue)}</span></div>
          <div style={row}><span>{t('Hasil pelepasan', 'Proceeds')}</span><span>{formatIDR(amount)}</span></div>
          <div style={{ ...row, fontWeight: 700, color: !calc || calc.gainLoss === 0 ? 'var(--text-primary)' : calc.gainLoss > 0 ? 'var(--income)' : 'var(--expense)' }}>
            <span>{!calc || calc.gainLoss === 0 ? t('Laba/rugi pelepasan', 'Gain/loss on disposal') : calc.gainLoss > 0 ? t('Laba pelepasan', 'Gain on disposal') : t('Rugi pelepasan', 'Loss on disposal')}</span>
            <span>{formatIDR(Math.abs(calc?.gainLoss ?? 0))}</span>
          </div>
        </div>

        {error && <div style={{ fontSize: 12, color: 'var(--expense)', padding: '8px 10px', background: 'var(--expense-bg)', borderRadius: 6 }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t('Batal', 'Cancel')}</button>
          <button type="button" onClick={handleSave} disabled={!canSave || saving} style={{ padding: '8px 20px', border: 'none', borderRadius: 7, background: canSave ? 'var(--brand)' : 'var(--border)', color: canSave ? '#fff' : 'var(--text-hint)', fontSize: 13, fontWeight: 600, cursor: canSave ? 'pointer' : 'not-allowed' }}>
            {saving ? t('Menyimpan…', 'Saving…') : t('Lepas & Buat Jurnal', 'Dispose & Post Journal')}
          </button>
        </div>
      </div>
    </div>
  )
}
