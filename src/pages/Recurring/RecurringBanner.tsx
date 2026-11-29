import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Repeat } from 'lucide-react'
import { recurringDb, type RecurringGenerateResult } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { ipcErrorMessage } from '../../lib/ipcError'
import { localToday } from '../../utils/date'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'
import { GenerateResult } from './GenerateResult'

// Shown on the Journal page: recurring journals that have fallen due, with a one-click way to
// create them. Renders nothing when there is nothing to do.
export function RecurringBanner({ onGenerated }: { onGenerated: () => void }) {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [summary, setSummary] = useState<{ ready: number; blocked: number } | null>(null)
  const [result, setResult] = useState<RecurringGenerateResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!isElectron || !activeCompanyId) return
    recurringDb.summary(activeCompanyId, localToday()).then(setSummary).catch(() => setSummary(null))
  }, [activeCompanyId])
  useEffect(load, [load])

  async function generate() {
    if (!activeCompanyId) return
    setBusy(true); setError(null)
    try { setResult(await recurringDb.generate(activeCompanyId, localToday())); load(); onGenerated() } catch (err) { setError(ipcErrorMessage(err)) } finally { setBusy(false) }
  }

  const due = summary && summary.ready > 0
  if (!due && !result && !error) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
      {due && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)' }}>
          <Repeat size={15} />
          <span style={{ flex: 1, minWidth: 200 }}>
            <b>{t(`${summary!.ready} jurnal berulang jatuh tempo.`, `${summary!.ready} recurring journal(s) are due.`)}</b>{' '}
            <Link to="/recurring" style={{ color: 'var(--brand)' }}>{t('Kelola', 'Manage')}</Link>
          </span>
          <button type="button" onClick={generate} disabled={busy} style={{ padding: '6px 14px', border: 'none', borderRadius: 6, background: 'var(--brand)', color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: busy ? 'wait' : 'pointer' }}>
            {busy ? t('Membuat…', 'Creating…') : t('Buat sekarang', 'Create now')}
          </button>
        </div>
      )}
      {error && <div role="alert" style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>{error}</div>}
      {result && <GenerateResult result={result} onDismiss={() => setResult(null)} />}
    </div>
  )
}
