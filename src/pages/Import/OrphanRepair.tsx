import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { importRepairDb, type OrphanStatus } from '../../lib/db'
import { isElectron } from '../../lib/useDb'
import { ipcErrorMessage } from '../../lib/ipcError'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'

// Lines from older Excel imports point at the spreadsheet's raw account text instead of a
// real account, so no report can see them. Nothing changes until the button is pressed.
export function OrphanRepair() {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [status, setStatus] = useState<OrphanStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!isElectron || !activeCompanyId) return
    importRepairDb.status(activeCompanyId).then(setStatus).catch(() => setStatus(null))
  }, [activeCompanyId])
  useEffect(load, [load])

  async function repair() {
    if (!activeCompanyId || !status) return
    // This changes what reports show for the dates involved, so it is never silent.
    if (!confirm(t(
      `Hubungkan ${status.fixable} baris ke akun masing-masing? Baris ini akan mulai muncul di buku besar, neraca saldo, dan laporan lain untuk tanggal jurnalnya, sehingga angka laporan periode lama bisa berubah. Perubahan dicatat di jejak audit.`,
      `Link ${status.fixable} line(s) to their accounts? They will start to appear in the ledger, trial balance and other reports for their dates, so figures of past periods can change. The change is recorded in the audit log.`,
    ))) return
    setBusy(true); setMsg(null)
    try {
      const r = await importRepairDb.repair(activeCompanyId)
      setMsg(
        t(`${r.lines} baris di ${r.entries} jurnal sudah dihubungkan ke akun.`, `${r.lines} line(s) in ${r.entries} entries were linked to their accounts.`) +
        (r.skippedLocked > 0 ? ' ' + t(`${r.skippedLocked} baris dilewati karena periodenya sudah ditutup.`, `${r.skippedLocked} line(s) were skipped because their period is closed.`) : ''),
      )
      load()
    } catch (err) {
      setMsg(ipcErrorMessage(err))
    } finally { setBusy(false) }
  }

  if (!status || (status.total === 0 && !msg)) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 16px', marginBottom: 16, borderRadius: 8, fontSize: 12.5, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)' }}>
      {status.total > 0 && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              {t(
                `${status.total} baris jurnal hasil impor lama belum terhubung ke akun di Bagan Akun, jadi tidak muncul di laporan. ${status.fixable} baris bisa diperbaiki otomatis (kode atau nama akun cocok persis dan tidak ambigu); perubahan dicatat di jejak audit.`,
                `${status.total} journal line(s) from older imports are not linked to an account, so reports do not see them. ${status.fixable} can be fixed automatically (exact, unambiguous code or name match); changes are recorded in the audit log.`,
              )}
            </span>
          </div>
          {status.locked > 0 && (
            <span style={{ paddingLeft: 23 }}>
              {t(`${status.locked} baris lain cocok tetapi berada di periode yang sudah ditutup; buka kembali periodenya di Tutup Buku untuk memperbaikinya.`, `${status.locked} more line(s) match but are in a closed period; reopen the period under Period Close to repair them.`)}
            </span>
          )}
          {status.unresolved.length > 0 && (
            <span style={{ paddingLeft: 23 }}>
              {t('Tidak bisa dicocokkan: ', 'Cannot be matched: ')}{status.unresolved.map(u => `"${u.ref}" (${u.lines})`).join(', ')}
            </span>
          )}
          {status.fixable > 0 && (
            <div style={{ paddingLeft: 23 }}>
              <button type="button" onClick={repair} disabled={busy} style={{ padding: '6px 14px', borderRadius: 6, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: busy ? 'wait' : 'pointer' }}>
                {busy ? t('Memperbaiki…', 'Repairing…') : t(`Perbaiki ${status.fixable} baris`, `Repair ${status.fixable} line(s)`)}
              </button>
            </div>
          )}
        </>
      )}
      {msg && <span role="status" style={{ paddingLeft: 23, color: 'var(--text-primary)' }}>{msg}</span>}
    </div>
  )
}
