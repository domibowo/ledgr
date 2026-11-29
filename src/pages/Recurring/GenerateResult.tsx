import { CheckCircle2, AlertTriangle } from 'lucide-react'
import type { RecurringGenerateResult } from '../../lib/db'
import { formatDate } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'

// What a "create now" run did — including what it could NOT do and why.
export function GenerateResult({ result, onDismiss }: { result: RecurringGenerateResult; onDismiss: () => void }) {
  const { t } = useTranslation()
  const { created, blocked, failed, truncated } = result
  const box = (color: string, bg: string): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color, background: bg, border: `1px solid ${color}`, display: 'flex', flexDirection: 'column', gap: 4 })
  const posted = created.filter(c => c.posted).length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} role="status">
      {created.length > 0 && (
        <div style={box('var(--income)', 'var(--income-bg)')}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <CheckCircle2 size={15} />
            {t(`${created.length} jurnal dibuat`, `${created.length} journal(s) created`)}
            {posted > 0 && <span style={{ fontWeight: 400 }}>· {t(`${posted} diposting otomatis, ${created.length - posted} draf`, `${posted} posted automatically, ${created.length - posted} draft`)}</span>}
            <button type="button" onClick={onDismiss} aria-label={t('Tutup', 'Dismiss')} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}>×</button>
          </div>
          <ul style={{ margin: 0, paddingLeft: 38, color: 'var(--text-secondary)' }}>
            {created.slice(0, 8).map(c => <li key={c.entryNumber}>{c.template} — {formatDate(c.date)} <span style={{ fontFamily: 'monospace', fontSize: 11.5 }}>{c.entryNumber}</span></li>)}
            {created.length > 8 && <li>{t(`…dan ${created.length - 8} lainnya`, `…and ${created.length - 8} more`)}</li>}
          </ul>
        </div>
      )}
      {created.length === 0 && blocked.length === 0 && failed.length === 0 && (
        <div style={box('var(--text-secondary)', 'var(--page-bg)')}>{t('Tidak ada jurnal yang jatuh tempo.', 'No journals are due.')}</div>
      )}
      {truncated && (
        <div style={box('var(--pending)', 'var(--pending-bg)')}>
          {t('Ada lebih banyak jurnal tertunda daripada batas per template (36). Jalankan lagi untuk sisanya.', 'More journals were pending than the per-template limit (36). Run again for the rest.')}
        </div>
      )}
      {blocked.length > 0 && (
        <div style={box('var(--pending)', 'var(--pending-bg)')}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}><AlertTriangle size={15} /> {t(`${blocked.length} jurnal tidak dibuat karena periodenya sudah ditutup`, `${blocked.length} journal(s) not created because their period is closed`)}</div>
          <div style={{ paddingLeft: 23 }}>{blocked.slice(0, 5).map(b => `${b.template} (${formatDate(b.date)}, ${b.period})`).join('; ')}{t('. Buka kembali periodenya di Tutup Buku; jurnalnya tetap menunggu.', '. Reopen the period under Period Close; the journals stay pending.')}</div>
        </div>
      )}
      {failed.length > 0 && (
        <div style={box('var(--expense)', 'var(--expense-bg)')}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}><AlertTriangle size={15} /> {t(`${failed.length} jurnal gagal dibuat`, `${failed.length} journal(s) could not be created`)}</div>
          <ul style={{ margin: 0, paddingLeft: 38 }}>{failed.slice(0, 5).map((f, i) => <li key={i}>{f.template} ({formatDate(f.date)}): {f.reason}</li>)}</ul>
        </div>
      )}
    </div>
  )
}
