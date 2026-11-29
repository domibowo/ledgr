import { useMemo, useState } from 'react'
import { UserCheck } from 'lucide-react'
import { partyFitsKind, type ControlKind, type Party } from '../../types/party.types'
import { partyDb, type UnassignedLine } from '../../lib/db'
import { ipcErrorMessage } from '../../lib/ipcError'
import { formatIDR } from '../../utils/currency'
import { formatDate } from '../../utils/date'
import { useTranslation } from '../../lib/i18n'

type Props = {
  lines: UnassignedLine[]
  parties: Party[]
  onAssigned: () => void
}

export function UnassignedLines({ lines, parties, onAssigned }: Props) {
  const { t } = useTranslation()
  const kinds = useMemo(() => (['AR', 'AP'] as ControlKind[]).filter(k => lines.some(l => l.kind === k)), [lines])
  const [kind, setKind] = useState<ControlKind>(kinds[0] ?? 'AR')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [partyId, setPartyId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (lines.length === 0) return null

  // Keep the tab valid when one kind has been fully assigned.
  const activeKind = kinds.includes(kind) ? kind : kinds[0]
  const shown = lines.filter(l => l.kind === activeKind)
  const options = parties.filter(p => p.is_active === 1 && partyFitsKind(p, activeKind))
  const chosen = shown.filter(l => selected.has(l.id))
  const allSelected = shown.length > 0 && chosen.length === shown.length

  function switchKind(k: ControlKind) {
    setKind(k)
    setSelected(new Set())
    setPartyId('')
  }

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  async function assign() {
    if (!partyId || chosen.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await partyDb.assign(chosen.map(l => l.id), partyId, dueDate || null)
      setSelected(new Set())
      setDueDate('')
      onAssigned()
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const th: React.CSSProperties = { padding: '8px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)' }
  const td: React.CSSProperties = { padding: '8px 10px', fontSize: 13, borderTop: '1px solid var(--border)', verticalAlign: 'middle' }
  const input: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 12.5, outline: 'none' }

  return (
    <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t(`${lines.length} baris piutang/utang belum memiliki pihak`, `${lines.length} receivable/payable line(s) have no customer/vendor yet`)}
        </span>
        <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          {t(
            'Jurnal lama dan hasil impor Excel belum tahu milik siapa. Pilih barisnya, tentukan pihaknya, lalu tetapkan. Nominal dan akun tidak berubah; perubahan dicatat di jejak audit.',
            'Older entries and Excel imports do not know whose they are. Select lines, choose the party, then assign. Amounts and accounts do not change; the change is recorded in the audit log.',
          )}
        </span>
      </div>

      <div style={{ padding: '0 20px 12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        {kinds.length > 1 && (
          <div style={{ display: 'inline-flex', gap: 4, background: 'var(--page-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
            {kinds.map(k => (
              <button
                key={k}
                type="button"
                onClick={() => switchKind(k)}
                style={{ padding: '4px 14px', borderRadius: 6, border: 'none', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', background: activeKind === k ? 'var(--brand)' : 'transparent', color: activeKind === k ? '#fff' : 'var(--text-secondary)' }}
              >
                {k === 'AR' ? t('Piutang', 'Receivables') : t('Utang', 'Payables')}
              </button>
            ))}
          </div>
        )}
        <select value={partyId} onChange={e => setPartyId(e.target.value)} aria-label={activeKind === 'AR' ? t('Pelanggan', 'Customer') : t('Pemasok', 'Vendor')} style={{ ...input, minWidth: 220 }}>
          <option value="">{activeKind === 'AR' ? t('— Pilih pelanggan —', '— Select customer —') : t('— Pilih pemasok —', '— Select vendor —')}</option>
          {options.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          {t('Jatuh tempo', 'Due date')}
          <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} style={input} />
        </label>
        <span style={{ fontSize: 11.5, color: 'var(--text-hint)' }}>
          {t('Kosong = tanggal jurnal + termin pihak', 'Empty = entry date + the party’s terms')}
        </span>
        <button
          type="button"
          onClick={assign}
          disabled={busy || !partyId || chosen.length === 0}
          style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '7px 16px', border: 'none', borderRadius: 7, fontSize: 13, fontWeight: 600, background: partyId && chosen.length > 0 ? 'var(--brand)' : 'var(--border)', color: partyId && chosen.length > 0 ? '#fff' : 'var(--text-hint)', cursor: partyId && chosen.length > 0 && !busy ? 'pointer' : 'not-allowed' }}
        >
          <UserCheck size={14} />
          {t(`Tetapkan (${chosen.length})`, `Assign (${chosen.length})`)}
        </button>
      </div>

      {error && (
        <div role="alert" style={{ margin: '0 20px 12px', padding: '8px 12px', borderRadius: 6, fontSize: 12.5, color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)' }}>
          {error}
        </div>
      )}

      <div style={{ maxHeight: 320, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 36 }}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(shown.map(l => l.id)))}
                  aria-label={t('Pilih semua', 'Select all')}
                  style={{ accentColor: 'var(--brand)' }}
                />
              </th>
              <th style={th}>{t('Tanggal', 'Date')}</th>
              <th style={th}>{t('No. Jurnal', 'Entry No.')}</th>
              <th style={th}>{t('Keterangan', 'Description')}</th>
              <th style={th}>{t('Referensi', 'Reference')}</th>
              <th style={{ ...th, textAlign: 'right' }}>{t('Debit', 'Debit')}</th>
              <th style={{ ...th, textAlign: 'right' }}>{t('Kredit', 'Credit')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(l => (
              <tr key={l.id}>
                <td style={td}>
                  <input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l.id)} aria-label={l.entry_number} style={{ accentColor: 'var(--brand)' }} />
                </td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatDate(l.date)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{l.entry_number}</td>
                <td style={td}>{l.entry_desc}</td>
                <td style={td}>{l.reference ?? '—'}</td>
                <td style={{ ...td, textAlign: 'right' }}>{l.type === 'DEBIT' ? formatIDR(l.amount) : ''}</td>
                <td style={{ ...td, textAlign: 'right' }}>{l.type === 'CREDIT' ? formatIDR(l.amount) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
