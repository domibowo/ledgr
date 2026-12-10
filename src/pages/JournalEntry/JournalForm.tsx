import { Link } from 'react-router-dom'
import { useState, useEffect, useRef } from 'react'
import { PlusCircle, FileText } from 'lucide-react'
import { Account } from '../../types/account.types'
import { JournalEntry, EntryType } from '../../types/transaction.types'
import { formatIDR } from '../../utils/currency'
import { JournalRow, FormLine } from './JournalRow'
import { accountForSubType, type JournalPrefill } from './documentDraft'
import { formLinesFromEntry } from './editDraft'
import { accountDb, partyDb, withholdingDb } from '../../lib/db'
import { withholdingDirectionOf, type WithholdingType } from '../../types/withholding.types'
import { controlKindOf, type ControlKind, type Party } from '../../types/party.types'
import { PartyFormModal } from '../Parties/PartyFormModal'
import { addDays } from '../../utils/date'
import { isElectron } from '../../lib/useDb'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'

type Props = {
  onSave: (entry: JournalEntry) => void
  onCancel: () => void
  nextNumber: string
  // Values pre-filled from a document that was read (see DocumentReview).
  prefill?: JournalPrefill
  // A saved draft being edited: the form starts from it and saves over it (same id, number and type).
  entry?: JournalEntry
}

function makeId() {
  return Math.random().toString(36).slice(2)
}

function emptyLine(): FormLine {
  return { id: makeId(), account_id: '', type: 'DEBIT', amount: '', description: '', party_id: '', due_date: '' }
}

const ENTRY_TYPES: { value: EntryType; id: string; en: string }[] = [
  { value: 'MANUAL', id: 'Manual', en: 'Manual' },
  { value: 'IMPORT', id: 'Import', en: 'Import' },
  { value: 'RECURRING', id: 'Berulang', en: 'Recurring' },
  { value: 'ADJUSTMENT', id: 'Penyesuaian', en: 'Adjustment' },
]

export function JournalForm({ onSave, onCancel, nextNumber, prefill, entry: editing }: Props) {
  const { t } = useTranslation()
  const { activeCompanyId } = useCompanyStore()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountsLoaded, setAccountsLoaded] = useState(false)
  const [parties, setParties] = useState<Party[]>([])
  // Loaded lazily: reading the catalog creates it, so only do that once a PPh account is used.
  const [whTypes, setWhTypes] = useState<WithholdingType[] | null>(null)
  // The line a "new customer/vendor" modal was opened from, so the result can be put on it.
  const [creatingParty, setCreatingParty] = useState<{ lineId: string; kind: ControlKind } | null>(null)

  // Lines built from a document, plus which of them have an account we can resolve on
  // our own (VAT) once the chart of accounts is available.
  const [initialLines] = useState(() => {
    const autoSubTypes: Record<string, string> = {}
    const built: FormLine[] = editing
      ? formLinesFromEntry(editing.lines ?? [])
      : prefill
      ? prefill.lines.map(pl => {
          const id = makeId()
          if (pl.autoSubType) autoSubTypes[id] = pl.autoSubType
          return { id, account_id: pl.account_id, type: pl.type, amount: pl.amount, description: pl.description, party_id: pl.party_id ?? '', due_date: pl.due_date ?? '', ...(pl.wh_type_id ? { wh_type_id: pl.wh_type_id, wh_base: pl.wh_base ?? '', wh_party_id: pl.wh_party_id ?? '' } : {}) }
        })
      : [emptyLine(), emptyLine()]
    return { built, autoSubTypes }
  })
  const autoSubTypes = useRef(initialLines.autoSubTypes)

  useEffect(() => {
    if (isElectron && activeCompanyId) {
      accountDb.list(activeCompanyId).then(rows => { setAccounts(rows); setAccountsLoaded(true) })
    }
  }, [activeCompanyId])

  useEffect(() => {
    if (isElectron && activeCompanyId) partyDb.list(activeCompanyId).then(setParties).catch(() => setParties([]))
  }, [activeCompanyId])
  const todayStr = new Date().toISOString().slice(0, 10)

  const [date, setDate] = useState(editing?.date ?? (prefill?.date || todayStr))
  const [entryNumber] = useState(editing?.entry_number ?? nextNumber)
  const [description, setDescription] = useState(editing?.description ?? prefill?.description ?? '')
  const [reference, setReference] = useState(editing?.reference ?? prefill?.reference ?? '')
  const [entryType, setEntryType] = useState<EntryType>(editing?.entry_type ?? 'MANUAL')
  const [lines, setLines] = useState<FormLine[]>(initialLines.built)

  // The PPh catalog is created on first read, so load it only once a PPh account is in use.
  const usesPph = lines.some(l => withholdingDirectionOf(accounts.find(a => a.id === l.account_id)))
  useEffect(() => {
    if (!usesPph || whTypes !== null || !isElectron || !activeCompanyId) return
    withholdingDb.types(activeCompanyId).then(setWhTypes).catch(() => setWhTypes([]))
  }, [usesPph, whTypes, activeCompanyId])
  // The vendor/customer of the entry's payable/receivable line is the natural party for the tax.
  const defaultPartyId = lines.find(l => l.party_id && controlKindOf(accounts.find(a => a.id === l.account_id)))?.party_id ?? ''

  // Fill the VAT account on document-derived lines as soon as accounts are known.
  useEffect(() => {
    const auto = autoSubTypes.current
    if (Object.keys(auto).length === 0) return
    setLines(prev => prev.map(l => {
      const subType = auto[l.id]
      if (!subType || l.account_id) return l
      return { ...l, account_id: accountForSubType(accounts, subType) }
    }))
  }, [accounts])

  const totalDebit = lines.reduce((s, l) => s + (l.type === 'DEBIT' ? parseFloat(l.amount) || 0 : 0), 0)
  const totalCredit = lines.reduce((s, l) => s + (l.type === 'CREDIT' ? parseFloat(l.amount) || 0 : 0), 0)
  const diff = totalDebit - totalCredit
  const balanced = diff === 0 && totalDebit > 0
  // A chosen withholding type needs a base amount to compute and record the tax from.
  const pphIncomplete = lines.some(l => withholdingDirectionOf(accounts.find(a => a.id === l.account_id)) && l.wh_type_id && !(parseFloat(l.wh_base ?? '') > 0))
  const canSave = balanced && description.trim() !== '' && lines.every(l => l.account_id !== '') && !pphIncomplete

  function updateLine(id: string, updated: FormLine) {
    setLines(prev => prev.map(l => (l.id === id ? updated : l)))
  }

  function removeLine(id: string) {
    setLines(prev => prev.filter(l => l.id !== id))
  }

  function addLine() {
    setLines(prev => [...prev, emptyLine()])
  }

  function handleSave() {
    if (!canSave) return
    const now = new Date().toISOString()
    const entry: JournalEntry = {
      id: editing?.id ?? makeId(),
      company_id: 'c-1',
      period_id: null,
      entry_number: entryNumber,
      date,
      description: description.trim(),
      reference: reference.trim() || undefined,
      entry_type: entryType,
      is_posted: 0,
      created_at: editing?.created_at ?? now,
      updated_at: now,
      total_debit: totalDebit,
      total_credit: totalCredit,
      lines: lines.map((l, i) => {
        const acc = accounts.find(a => a.id === l.account_id)
        // Party and due date only apply on receivable/payable control accounts.
        const party = controlKindOf(acc) && l.party_id ? parties.find(p => p.id === l.party_id) : undefined
        const dueDate = controlKindOf(acc)
          ? (l.due_date || (party ? addDays(date, party.payment_terms_days) : undefined))
          : undefined
        return {
          id: l.id,
          entry_id: '',
          account_id: l.account_id,
          account_name: acc?.name,
          account_code: acc?.code,
          type: l.type,
          amount: parseFloat(l.amount) || 0,
          description: l.description || undefined,
          sort_order: i + 1,
          party_id: party?.id ?? null,
          due_date: dueDate ?? null,
          wh: withholdingDirectionOf(acc) && l.wh_type_id && parseFloat(l.wh_base ?? '') > 0
            ? { type_id: l.wh_type_id, base: parseFloat(l.wh_base!), party_id: l.wh_party_id || defaultPartyId || null }
            : null,
        }
      }),
    }
    onSave(entry)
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
            {editing ? t('Ubah Entri Jurnal', 'Edit Journal Entry') : t('Entri Jurnal Baru', 'New Journal Entry')}
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            {entryNumber}
          </p>
        </div>
      </div>

      {(!activeCompanyId || (accountsLoaded && accounts.length === 0)) && (
        <div style={{ padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)' }}>
          {!activeCompanyId
            ? t('Belum ada perusahaan aktif — buat atau pilih perusahaan di menu Perusahaan dulu.', 'No active company — create or select one under Companies first.')
            : <>{t('Perusahaan ini belum punya akun. ', 'This company has no accounts yet. ')}<Link to="/ledger" style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('Buat Daftar Akun dulu', 'Set up the Chart of Accounts first')}</Link></>}
        </div>
      )}

      {prefill && (
        <div
          style={{
            display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 14px', borderRadius: 8,
            fontSize: 12.5, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)',
          }}
        >
          <FileText size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            {t(
              `Terisi otomatis dari dokumen "${prefill.source.fileName}". Pilih akun pada setiap baris yang masih kosong dan periksa angkanya. PDF asli akan dilampirkan sebagai bukti saat disimpan.`,
              `Pre-filled from "${prefill.source.fileName}". Choose an account on each empty line and check the amounts. The original PDF will be attached as evidence when you save.`,
            )}
            {prefill.hints?.map(h => <span key={h} style={{ display: 'block', marginTop: 4 }}>• {h}</span>)}
          </span>
        </div>
      )}

      <div
        style={{
          background: 'var(--card-bg)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: 20,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr 1fr',
          gap: 16,
        }}
      >
        <div>
          <label style={labelStyle}>{t('Tanggal *', 'Date *')}</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>{t('No. Jurnal', 'Entry No.')}</label>
          <input type="text" value={entryNumber} readOnly style={{ ...inputStyle, color: 'var(--text-hint)', cursor: 'default' }} />
        </div>
        <div style={{ gridColumn: 'span 2' }}>
          <label style={labelStyle}>{t('Keterangan *', 'Description *')}</label>
          <input
            type="text"
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder={t('Deskripsi entri jurnal', 'Journal entry description')}
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>{t('Referensi', 'Reference')}</label>
          <input
            type="text"
            value={reference}
            onChange={e => setReference(e.target.value)}
            placeholder={t('No. invoice / PO (opsional)', 'Invoice / PO number (optional)')}
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>{t('Tipe Entri', 'Entry Type')}</label>
          <select value={entryType} onChange={e => setEntryType(e.target.value as EntryType)} style={inputStyle}>
            {ENTRY_TYPES.map(et => (
              <option key={et.value} value={et.value}>{t(et.id, et.en)}</option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Baris Jurnal', 'Journal Lines')}</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '30%' }} />
              <col style={{ width: '130px' }} />
              <col style={{ width: '160px' }} />
              <col style={{ width: 'auto' }} />
              <col style={{ width: '48px' }} />
            </colgroup>
            <thead>
              <tr style={{ background: 'var(--page-bg)', borderBottom: '1px solid var(--border)' }}>
                {([['Akun', 'Account'], ['Tipe', 'Type'], ['Jumlah', 'Amount'], ['Keterangan Baris', 'Line Description'], ['', '']] as [string, string][]).map(([id, en]) => (
                  <th
                    key={id}
                    style={{
                      padding: '8px 10px',
                      textAlign: 'left',
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-hint)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                    }}
                  >
                    {t(id, en)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map(line => (
                <JournalRow
                  key={line.id}
                  line={line}
                  accounts={accounts}
                  onChange={updated => updateLine(line.id, updated)}
                  onRemove={() => removeLine(line.id)}
                  canRemove={lines.length > 2}
                  controlKind={controlKindOf(accounts.find(a => a.id === line.account_id))}
                  parties={parties}
                  entryDate={date}
                  whDirection={withholdingDirectionOf(accounts.find(a => a.id === line.account_id))}
                  whTypes={whTypes ?? []}
                  defaultPartyId={defaultPartyId}
                  onCreateParty={() => {
                    const kind = controlKindOf(accounts.find(a => a.id === line.account_id))
                    if (kind) setCreatingParty({ lineId: line.id, kind })
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ padding: '12px 20px' }}>
          <button
            type="button"
            onClick={addLine}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'none',
              border: '1px dashed var(--brand)',
              borderRadius: 6,
              padding: '6px 14px',
              color: 'var(--brand)',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <PlusCircle size={15} />
            {t('Tambah Baris', 'Add Line')}
          </button>
        </div>
      </div>

      <div
        style={{
          background: 'var(--card-bg)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: '14px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 20,
        }}
      >
        <div style={{ display: 'flex', gap: 32 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
              {t('Total Debit', 'Total Debit')}
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--income)' }}>{formatIDR(totalDebit)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
              {t('Total Kredit', 'Total Credit')}
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--expense)' }}>{formatIDR(totalCredit)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
              {t('Selisih', 'Difference')}
            </div>
            <div
              style={{
                fontSize: 15,
                fontWeight: 700,
                color: balanced ? 'var(--income)' : diff !== 0 ? 'var(--expense)' : 'var(--text-hint)',
              }}
            >
              {balanced ? t('✓ Seimbang', '✓ Balanced') : formatIDR(Math.abs(diff))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              padding: '8px 20px',
              border: '1px solid var(--border)',
              borderRadius: 7,
              background: 'var(--card-bg)',
              color: 'var(--text-secondary)',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t('Batal', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            style={{
              padding: '8px 20px',
              border: 'none',
              borderRadius: 7,
              background: canSave ? 'var(--brand)' : 'var(--border)',
              color: canSave ? '#fff' : 'var(--text-hint)',
              fontSize: 13,
              fontWeight: 600,
              cursor: canSave ? 'pointer' : 'not-allowed',
              transition: 'background 0.15s',
            }}
          >
            {t('Simpan', 'Save')}
          </button>
        </div>
      </div>
      {creatingParty && activeCompanyId && (
        <PartyFormModal
          companyId={activeCompanyId}
          defaultType={creatingParty.kind === 'AR' ? 'CUSTOMER' : 'VENDOR'}
          onClose={() => setCreatingParty(null)}
          onSaved={party => {
            setParties(prev => [...prev.filter(p => p.id !== party.id), party])
            setLines(prev => prev.map(l => (l.id === creatingParty.lineId ? { ...l, party_id: party.id } : l)))
            setCreatingParty(null)
          }}
        />
      )}
    </div>
  )
}
