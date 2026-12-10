import { Fragment, useState, useEffect } from 'react'
import { ChevronDown, ChevronRight, Download, Eye, PlusCircle, Search, Lock, Unlock, History, X, Paperclip, FileText, ScanText, Pencil, Trash2 } from 'lucide-react'
import { JournalEntry, EntryType } from '../../types/transaction.types'
import { formatIDR } from '../../utils/currency'
import { formatDate, formatDateTime } from '../../utils/date'
import { journalDb, attachmentDb, type AuditAction, type AuditLogEntry, type Attachment } from '../../lib/db'
import { isElectron, isWebEdition } from '../../lib/useDb'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'

type Props = {
  entries: JournalEntry[]
  onNew: () => void
  // Reads a PDF locally and drafts a journal entry from it (Electron only).
  onReadDocument?: () => void
  readingDocument?: boolean
  onView: (entry: JournalEntry) => void
  onChanged?: () => void
  /** Open a draft entry for editing. */
  onEdit?: (entry: JournalEntry) => void
  companyId?: string
}

const ACTION_LABEL: Record<AuditAction, { id: string; en: string }> = {
  CREATE: { id: 'Dibuat', en: 'Created' },
  UPDATE: { id: 'Diubah', en: 'Updated' },
  DELETE: { id: 'Dihapus', en: 'Deleted' },
  POST: { id: 'Diposting', en: 'Posted' },
  UNPOST: { id: 'Posting dibatalkan', en: 'Posting undone' },
}

const ACTION_COLOR: Record<AuditAction, string> = {
  CREATE: 'var(--income)', UPDATE: 'var(--brand)', DELETE: 'var(--expense)', POST: 'var(--income)', UNPOST: 'var(--pending)',
}

type EntrySnapshot = { entry: Record<string, unknown>; lines: unknown[] }

function parseSnapshot(json: string | null): EntrySnapshot | null {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}

function describeChange(log: AuditLogEntry, t: (id: string, en: string) => string): string[] {
  if (log.action !== 'UPDATE') return []
  const before = parseSnapshot(log.snapshot_before)?.entry
  const after = parseSnapshot(log.snapshot_after)?.entry
  if (!before || !after) return []
  const notes: string[] = []
  const fields: { key: string; id: string; en: string }[] = [
    { key: 'date', id: 'Tanggal', en: 'Date' },
    { key: 'description', id: 'Keterangan', en: 'Description' },
    { key: 'reference', id: 'Referensi', en: 'Reference' },
  ]
  for (const f of fields) {
    if (before[f.key] !== after[f.key]) {
      notes.push(`${t(f.id, f.en)}: "${before[f.key] ?? '-'}" → "${after[f.key] ?? '-'}"`)
    }
  }
  const beforeLines = parseSnapshot(log.snapshot_before)?.lines?.length ?? 0
  const afterLines = parseSnapshot(log.snapshot_after)?.lines?.length ?? 0
  if (beforeLines !== afterLines) notes.push(`${t('Jumlah baris', 'Line count')}: ${beforeLines} → ${afterLines}`)
  return notes
}

const ENTRY_TYPE_LABEL: Record<EntryType, { id: string; en: string }> = {
  MANUAL: { id: 'Manual', en: 'Manual' },
  IMPORT: { id: 'Import', en: 'Import' },
  RECURRING: { id: 'Berulang', en: 'Recurring' },
  ADJUSTMENT: { id: 'Penyesuaian', en: 'Adjustment' },
}

function EntryTypeBadge({ type }: { type: EntryType }) {
  const { t } = useTranslation()
  const styles: Record<EntryType, React.CSSProperties> = {
    MANUAL: { background: 'var(--brand-light)', color: 'var(--brand)' },
    IMPORT: { background: 'var(--pending-bg)', color: 'var(--pending)' },
    RECURRING: { background: 'var(--income-bg)', color: 'var(--income)' },
    ADJUSTMENT: { background: 'var(--expense-bg)', color: 'var(--expense)' },
  }
  return (
    <span
      style={{
        ...styles[type],
        padding: '2px 8px',
        borderRadius: 12,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '0.03em',
      }}
    >
      {t(ENTRY_TYPE_LABEL[type].id, ENTRY_TYPE_LABEL[type].en)}
    </span>
  )
}

function StatusBadge({ isPosted }: { isPosted: number }) {
  const { t } = useTranslation()
  return (
    <span
      style={{
        padding: '2px 8px',
        borderRadius: 12,
        fontSize: 11,
        fontWeight: 700,
        background: isPosted ? 'var(--income-bg)' : 'var(--border)',
        color: isPosted ? 'var(--income)' : 'var(--text-secondary)',
      }}
    >
      {isPosted ? t('Diposting', 'Posted') : t('Draft', 'Draft')}
    </span>
  )
}

function AttachmentsSection({ entryId, companyId }: { entryId: string; companyId?: string }) {
  const { t } = useTranslation()
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  function load() {
    if (!isElectron || isWebEdition) { setLoading(false); return }
    attachmentDb.list(entryId).then(rows => { setAttachments(rows); setLoading(false) })
  }

  useEffect(load, [entryId])

  async function handleAdd() {
    if (!companyId) return
    setBusy(true)
    try {
      const res = await attachmentDb.add(entryId, companyId)
      if (res.rejected && res.rejected.length > 0) alert(t(`Beberapa file dilewati:\n${res.rejected.join('\n')}`, `Some files were skipped:\n${res.rejected.join('\n')}`))
      if (res.ok) load()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove(id: string) {
    if (!confirm(t('Hapus lampiran ini?', 'Delete this attachment?'))) return
    await attachmentDb.remove(id)
    load()
  }

  if (!isElectron || isWebEdition) return null

  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {t('Lampiran Bukti', 'Supporting Attachments')} {attachments.length > 0 ? `(${attachments.length})` : ''}
        </span>
        <button
          type="button"
          onClick={handleAdd}
          disabled={busy || !companyId}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px',
            border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
            color: 'var(--brand)', fontSize: 11, fontWeight: 600, cursor: busy ? 'wait' : 'pointer',
          }}
        >
          <Paperclip size={11} /> {busy ? t('Menambahkan…', 'Adding…') : t('Tambah Lampiran', 'Add Attachment')}
        </button>
      </div>
      {loading ? (
        <p style={{ fontSize: 11, color: 'var(--text-hint)', margin: 0 }}>{t('Memuat…', 'Loading…')}</p>
      ) : attachments.length === 0 ? (
        <p style={{ fontSize: 11, color: 'var(--text-hint)', margin: 0 }}>{t('Belum ada lampiran (foto struk, faktur, atau PDF).', 'No attachments yet (receipt photo, invoice, or PDF).')}</p>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {attachments.map(a => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)' }}>
              <FileText size={12} color="var(--text-hint)" />
              <button
                type="button"
                onClick={() => attachmentDb.open(a.id)}
                title={t('Buka file', 'Open file')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 600, color: 'var(--brand)', padding: 0 }}
              >
                {a.file_name}
              </button>
              <span style={{ fontSize: 10, color: 'var(--text-hint)' }}>{(a.size_bytes / 1024).toFixed(0)} KB</span>
              <button
                type="button"
                onClick={() => handleRemove(a.id)}
                title={t('Hapus lampiran', 'Remove attachment')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', padding: 0 }}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function JournalList({ entries, onNew, onReadDocument, readingDocument, onView, onChanged, onEdit, companyId }: Props) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [loadedLines, setLoadedLines] = useState<Record<string, JournalEntry>>({})
  const [exporting, setExporting] = useState(false)
  const [postingId, setPostingId] = useState<string | null>(null)
  const [historyEntry, setHistoryEntry] = useState<JournalEntry | null>(null)
  const [historyLog, setHistoryLog] = useState<AuditLogEntry[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  async function handleExport() {
    if (!isElectron || !companyId) return
    setExporting(true)
    try {
      await journalDb.exportExcel(companyId, search ? { search } : undefined)
    } finally {
      setExporting(false)
    }
  }

  async function handlePost(entry: JournalEntry) {
    setPostingId(entry.id)
    try {
      await journalDb.post(entry.id)
      onChanged?.()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setPostingId(null)
    }
  }

  async function handleDelete(entry: JournalEntry) {
    if (!confirm(t(
      `Hapus entri ${entry.entry_number}? Entri draft ini akan dihapus permanen beserta rincian PPh-nya.`,
      `Delete entry ${entry.entry_number}? This draft will be permanently deleted, along with its PPh details.`
    ))) return
    setPostingId(entry.id)
    try {
      await journalDb.delete(entry.id)
      onChanged?.()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setPostingId(null)
    }
  }

  async function handleUnpost(entry: JournalEntry) {
    if (!confirm(t(
      `Batalkan posting entri ${entry.entry_number}? Entri akan kembali berstatus draft dan bisa diubah lagi.`,
      `Unpost entry ${entry.entry_number}? The entry will return to draft status and can be edited again.`
    ))) return
    setPostingId(entry.id)
    try {
      await journalDb.unpost(entry.id)
      onChanged?.()
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setPostingId(null)
    }
  }

  async function openHistory(entry: JournalEntry) {
    setHistoryEntry(entry)
    setHistoryLoading(true)
    try {
      const log = await journalDb.auditLog(entry.id)
      setHistoryLog(log)
    } finally {
      setHistoryLoading(false)
    }
  }

  const filtered = entries.filter(e => {
    const q = search.toLowerCase()
    return (
      e.description.toLowerCase().includes(q) ||
      e.entry_number.toLowerCase().includes(q) ||
      (e.reference ?? '').toLowerCase().includes(q)
    )
  })

  async function toggleExpand(id: string) {
    if (expandedId === id) { setExpandedId(null); return }
    setExpandedId(id)
    if (!loadedLines[id] && isElectron) {
      const full = await journalDb.get(id)
      if (full) setLoadedLines(prev => ({ ...prev, [id]: full }))
    }
  }

  const iconBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 26,
    height: 26,
    border: '1px solid var(--border)',
    borderRadius: 6,
    background: 'var(--card-bg)',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
  }

  const thStyle: React.CSSProperties = {
    padding: '10px 14px',
    textAlign: 'left',
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--text-hint)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    background: 'var(--page-bg)',
    borderBottom: '1px solid var(--border)',
    whiteSpace: 'nowrap',
  }

  const tdStyle: React.CSSProperties = {
    padding: '12px 14px',
    fontSize: 13,
    color: 'var(--text-primary)',
    verticalAlign: 'middle',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('Entri Jurnal', 'Journal Entries')}
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            {entries.length} {t('entri ditemukan', 'entries found')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {isElectron && !isWebEdition && companyId && onReadDocument && (
            <>
            <button
              type="button"
              data-guide="journal-read-document"
              onClick={onReadDocument}
              disabled={readingDocument}
              title={t('Baca faktur/invoice/struk berformat PDF dan buat draf jurnal — diproses di komputer ini', 'Read a PDF invoice/receipt and draft a journal entry — processed on this computer')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 16px',
                background: 'var(--card-bg)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: readingDocument ? 'wait' : 'pointer',
              }}
            >
              <ScanText size={15} />
              {readingDocument ? t('Membaca…', 'Reading…') : t('Baca Dokumen', 'Read Document')}
            </button>
            <InfoTip id="journal.read-document" />
            </>
          )}
          {isElectron && companyId && (
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 16px',
                background: 'var(--card-bg)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: exporting ? 'wait' : 'pointer',
              }}
            >
              <Download size={15} />
              {exporting ? t('Mengekspor…', 'Exporting…') : t('Ekspor Excel', 'Export Excel')}
            </button>
          )}
          <button
            type="button"
            data-guide="journal-new"
            onClick={onNew}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 16px',
              background: 'var(--brand)',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <PlusCircle size={15} />
            {t('Jurnal Baru', 'New Journal Entry')}
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: 'var(--card-bg)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: '8px 12px',
        }}
      >
        <Search size={15} color="var(--text-hint)" />
        <input
          data-guide="journal-search"
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('Cari berdasarkan keterangan, no. jurnal, atau referensi…', 'Search by description, entry no., or reference…')}
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            fontSize: 13,
            color: 'var(--text-primary)',
          }}
        />
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, width: 32 }} />
                <th style={thStyle}>{t('No. Jurnal', 'Entry No.')}</th>
                <th style={thStyle}>{t('Tanggal', 'Date')}</th>
                <th style={thStyle}>{t('Keterangan', 'Description')}</th>
                <th style={thStyle}>{t('Tipe', 'Type')}</th>
                <th style={thStyle}>{t('Status', 'Status')}<InfoTip id="journal.posting" size={13} /></th>
                <th style={{ ...thStyle, textAlign: 'right' }}>{t('Total Debit', 'Total Debit')}</th>
                <th style={{ ...thStyle, textAlign: 'center' }}>{t('Aksi', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-hint)', padding: 40 }}>
                    {t('Tidak ada entri ditemukan', 'No entries found')}
                  </td>
                </tr>
              )}
              {filtered.map(entry => (
                <Fragment key={entry.id}>
                  <tr
                    key={entry.id}
                    onClick={() => toggleExpand(entry.id)}
                    style={{
                      borderBottom: expandedId === entry.id ? 'none' : '1px solid var(--border)',
                      cursor: 'pointer',
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--page-bg)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ ...tdStyle, color: 'var(--text-hint)', paddingRight: 0 }}>
                      {expandedId === entry.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--brand)', fontFamily: 'monospace' }}>
                      {entry.entry_number}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                      {formatDate(entry.date)}
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 500 }}>{entry.description}</div>
                      {entry.reference && (
                        <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 2 }}>{entry.reference}</div>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <EntryTypeBadge type={entry.entry_type} />
                    </td>
                    <td style={tdStyle}>
                      <StatusBadge isPosted={entry.is_posted} />
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                      {formatIDR(entry.total_debit ?? 0)}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); toggleExpand(entry.id); onView(entry) }}
                          title={t('Lihat detail', 'View details')}
                          style={iconBtnStyle}
                        >
                          <Eye size={13} />
                        </button>
                        {entry.is_posted ? (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); handleUnpost(entry) }}
                            disabled={postingId === entry.id}
                            title={t('Batalkan posting agar bisa diubah', 'Unpost to allow editing')}
                            style={{ ...iconBtnStyle, color: 'var(--pending)', borderColor: 'var(--pending)' }}
                          >
                            <Unlock size={13} />
                          </button>
                        ) : (
                          <>
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); onEdit?.(entry) }}
                            disabled={postingId === entry.id}
                            title={t('Ubah entri draft', 'Edit draft entry')}
                            style={iconBtnStyle}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); handleDelete(entry) }}
                            disabled={postingId === entry.id}
                            title={t('Hapus entri draft', 'Delete draft entry')}
                            style={{ ...iconBtnStyle, color: 'var(--expense)', borderColor: 'var(--expense)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); handlePost(entry) }}
                            disabled={postingId === entry.id}
                            title={t('Posting — kunci entri agar tidak bisa diubah/dihapus', 'Post — lock the entry so it cannot be edited/deleted')}
                            style={{ ...iconBtnStyle, color: 'var(--income)', borderColor: 'var(--income)' }}
                          >
                            <Lock size={13} />
                          </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); openHistory(entry) }}
                          title={t('Riwayat perubahan', 'Change history')}
                          style={iconBtnStyle}
                        >
                          <History size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {expandedId === entry.id && (
                    <tr key={`${entry.id}-expand`} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td colSpan={8} style={{ padding: 0 }}>
                        <div style={{ background: 'var(--page-bg)', borderTop: '1px solid var(--border)', padding: '12px 20px 16px 48px' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                              <tr>
                                {([['Akun', 'Account'], ['Debit', 'Debit'], ['Kredit', 'Credit']] as [string, string][]).map(([id, en]) => (
                                  <th
                                    key={id}
                                    style={{
                                      padding: '6px 10px',
                                      textAlign: id !== 'Akun' ? 'right' : 'left',
                                      fontSize: 11,
                                      fontWeight: 700,
                                      color: 'var(--text-hint)',
                                      textTransform: 'uppercase',
                                      letterSpacing: '0.04em',
                                      borderBottom: '1px solid var(--border)',
                                    }}
                                  >
                                    {t(id, en)}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {((loadedLines[entry.id] ?? entry).lines ?? []).map(line => (
                                <tr key={line.id}>
                                  <td style={{ padding: '6px 10px', fontSize: 12, color: 'var(--text-primary)' }}>
                                    <span style={{ fontFamily: 'monospace', color: 'var(--text-hint)', marginRight: 8 }}>
                                      {line.account_code}
                                    </span>
                                    {line.account_name}
                                    {line.description && (
                                      <span style={{ color: 'var(--text-hint)', marginLeft: 8 }}>— {line.description}</span>
                                    )}
                                  </td>
                                  <td style={{ padding: '6px 10px', fontSize: 12, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: line.type === 'DEBIT' ? 'var(--income)' : 'var(--text-hint)' }}>
                                    {line.type === 'DEBIT' ? formatIDR(line.amount) : '—'}
                                  </td>
                                  <td style={{ padding: '6px 10px', fontSize: 12, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: line.type === 'CREDIT' ? 'var(--expense)' : 'var(--text-hint)' }}>
                                    {line.type === 'CREDIT' ? formatIDR(line.amount) : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr style={{ borderTop: '1px solid var(--border)' }}>
                                <td style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase' }}>
                                  {t('Total', 'Total')}
                                </td>
                                <td style={{ padding: '6px 10px', fontSize: 12, fontWeight: 700, textAlign: 'right', color: 'var(--income)' }}>
                                  {formatIDR(entry.total_debit ?? 0)}
                                </td>
                                <td style={{ padding: '6px 10px', fontSize: 12, fontWeight: 700, textAlign: 'right', color: 'var(--expense)' }}>
                                  {formatIDR(entry.total_credit ?? 0)}
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                          <AttachmentsSection entryId={entry.id} companyId={companyId} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {historyEntry && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
          onClick={() => setHistoryEntry(null)}
        >
          <div
            style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, padding: 24, maxWidth: 460, width: '90%', maxHeight: '70vh', display: 'flex', flexDirection: 'column' }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Riwayat Perubahan', 'Change History')}</h2>
              <button type="button" onClick={() => setHistoryEntry(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', padding: 4 }}>
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--text-hint)', fontFamily: 'monospace' }}>
              {historyEntry.entry_number}
            </p>

            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {historyLoading ? (
                <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>{t('Memuat…', 'Loading…')}</p>
              ) : historyLog.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-hint)' }}>{t('Belum ada riwayat.', 'No history yet.')}</p>
              ) : (
                historyLog.map(log => {
                  const notes = describeChange(log, t)
                  return (
                    <div key={log.id} style={{ borderLeft: `3px solid ${ACTION_COLOR[log.action]}`, paddingLeft: 12, paddingBottom: 2 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: ACTION_COLOR[log.action] }}>
                          {t(ACTION_LABEL[log.action].id, ACTION_LABEL[log.action].en)}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-hint)', whiteSpace: 'nowrap' }}>
                          {formatDateTime(log.created_at)}
                        </span>
                      </div>
                      {notes.length > 0 && (
                        <ul style={{ margin: '4px 0 0', paddingLeft: 16, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          {notes.map((n, i) => <li key={i}>{n}</li>)}
                        </ul>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
