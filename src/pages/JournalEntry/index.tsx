import { useEffect, useState } from 'react'
import type { JournalEntry } from '../../types/transaction.types'
import { MOCK_ENTRIES } from './data/mockEntries'
import { JournalList } from './JournalList'
import { JournalForm } from './JournalForm'
import { DocumentReview } from './DocumentReview'
import { RecurringBanner } from '../Recurring/RecurringBanner'
import type { JournalPrefill } from './documentDraft'
import { journalDb, documentDb, type DocumentReadError, type DocumentReadResult } from '../../lib/db'
import { isElectron, isPackagedBuild } from '../../lib/useDb'
import { useCompanyStore } from '../../store/company.store'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'

type View = 'list' | 'form' | 'review'

type ReadDoc = Extract<DocumentReadResult, { ok: true }>

const READ_ERROR_TEXT: Record<DocumentReadError, { id: (f: string) => string; en: (f: string) => string }> = {
  no_text: {
    id: f => `PDF "${f}" tidak berisi teks (kemungkinan hasil scan atau foto). Pembacaan gambar (OCR) belum didukung — Anda tetap bisa membuat jurnal manual dan melampirkan file ini sebagai bukti.`,
    en: f => `PDF "${f}" contains no text (it is probably a scan or a photo). Image reading (OCR) is not supported yet — you can still create the journal manually and attach this file as evidence.`,
  },
  too_large: {
    id: f => `File "${f}" lebih dari 10MB.`,
    en: f => `File "${f}" is larger than 10MB.`,
  },
  password: {
    id: f => `PDF "${f}" dilindungi password. Buka dan simpan ulang tanpa password terlebih dahulu.`,
    en: f => `PDF "${f}" is password-protected. Open it and save a copy without the password first.`,
  },
  invalid: {
    id: f => `File "${f}" tidak dapat dibaca sebagai PDF.`,
    en: f => `File "${f}" could not be read as a PDF.`,
  },
}

function buildNextNumber(entries: JournalEntry[]): string {
  const year = new Date().getFullYear()
  const max = entries
    .map(e => {
      const match = e.entry_number.match(/JE-\d{4}-(\d+)/)
      return match ? parseInt(match[1], 10) : 0
    })
    .reduce((a, b) => Math.max(a, b), 0)
  return `JE-${year}-${String(max + 1).padStart(3, '0')}`
}

export function JournalEntry() {
  const { t } = useTranslation()
  const { activeCompanyId, activeCompany } = useCompanyStore()
  const [view,    setView]    = useState<View>('list')
  const [doc,     setDoc]     = useState<ReadDoc | null>(null)
  const [prefill, setPrefill] = useState<JournalPrefill | null>(null)
  const [readingDoc, setReadingDoc] = useState(false)
  const [docError, setDocError] = useState<string | null>(null)
  const [entries, setEntries] = useState<JournalEntry[]>([])
  const [loading, setLoading] = useState(true)

  function loadEntries() {
    if (!isElectron || !activeCompanyId) {
      setEntries(MOCK_ENTRIES)
      setLoading(false)
      return
    }
    journalDb.list(activeCompanyId).then(async rows => {
      if (rows.length > 0) {
        setEntries(rows)
      } else if (await isPackagedBuild()) {
        setEntries([])
      } else {
        // seed mock entries on first run — dev builds only, never a real install
        const entriesToSeed = MOCK_ENTRIES.map(e => ({ ...e, company_id: activeCompanyId }))
        const linesToSeed = MOCK_ENTRIES.flatMap(e => (e.lines ?? []).map(l => ({
          id: l.id, entry_id: e.id, account_id: l.account_id,
          type: l.type, amount: l.amount, description: l.description ?? undefined, sort_order: l.sort_order,
        })))
        journalDb.bulk(entriesToSeed, linesToSeed).then(() =>
          journalDb.list(activeCompanyId).then(setEntries)
        ).catch(() => setEntries([])) // the sample accounts may not exist in this company: then there is nothing to seed
      }
      setLoading(false)
    })
  }

  useEffect(loadEntries, [activeCompanyId])

  async function handleReadDocument() {
    setDocError(null)
    setReadingDoc(true)
    try {
      const res = await documentDb.read()
      if (res.ok) {
        setDoc(res)
        setView('review')
      } else if (!res.canceled) {
        const text = READ_ERROR_TEXT[res.error ?? 'invalid']
        const file = res.fileName ?? ''
        setDocError(t(text.id(file), text.en(file)))
      }
    } catch (err) {
      console.error('Failed to read document:', err)
      setDocError(t('Dokumen gagal dibaca.', 'The document could not be read.'))
    } finally {
      setReadingDoc(false)
    }
  }

  function backToList() {
    setPrefill(null)
    setDoc(null)
    setView('list')
  }

  async function handleSave(entry: JournalEntry) {
    try {
      if (isElectron && activeCompanyId) {
        const entryRow = { ...entry, company_id: activeCompanyId }
        const lines = (entry.lines ?? []).map(l => ({
          id: l.id, entry_id: entry.id, account_id: l.account_id,
          type: l.type, amount: l.amount, description: l.description ?? undefined, sort_order: l.sort_order,
          party_id: l.party_id ?? null, due_date: l.due_date ?? null, wh: l.wh ?? null,
        }))
        await journalDb.upsert(entryRow, lines)
        // The journal is saved at this point; failing to attach the PDF must not undo
        // or hide that, so it is reported separately.
        if (prefill) {
          try {
            const res = await documentDb.attach(prefill.source.token, entry.id, activeCompanyId)
            if (!res.ok) throw new Error('attach failed')
          } catch {
            alert(t(
              'Jurnal tersimpan, tetapi PDF asli gagal dilampirkan. Anda bisa melampirkannya manual dari daftar jurnal.',
              'The journal entry was saved, but the original PDF could not be attached. You can attach it manually from the journal list.',
            ))
          }
        }
        const fresh = await journalDb.list(activeCompanyId)
        setEntries(fresh)
      } else {
        setEntries(prev => [entry, ...prev])
      }
      setPrefill(null)
      setDoc(null)
      setView('list')
    } catch (err) {
      console.error('Failed to save journal entry:', err)
      alert(t(
        `Gagal menyimpan entri jurnal: ${err instanceof Error ? err.message : String(err)}`,
        `Failed to save journal entry: ${err instanceof Error ? err.message : String(err)}`
      ))
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 20px 0' }}>
        {t('Jurnal Umum', 'General Journal')}
      <InfoTip id="page.journal" /></h1>
      {loading ? (
        <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Memuat data…', 'Loading data…')}</p>
      ) : view === 'list' ? (
        <>
          <RecurringBanner onGenerated={loadEntries} />
          {docError && (
            <div
              role="alert"
              style={{
                display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
                padding: '10px 14px', marginBottom: 12, borderRadius: 8, fontSize: 12.5,
                color: 'var(--expense)', background: 'var(--expense-bg)', border: '1px solid var(--expense)',
              }}
            >
              <span>{docError}</span>
              <button
                type="button"
                onClick={() => setDocError(null)}
                aria-label={t('Tutup', 'Dismiss')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}
              >
                ×
              </button>
            </div>
          )}
          <JournalList
            entries={entries}
            onNew={() => { setPrefill(null); setView('form') }}
            onReadDocument={handleReadDocument}
            readingDocument={readingDoc}
            onView={() => {}}
            onChanged={loadEntries}
            companyId={activeCompanyId ?? undefined}
          />
        </>
      ) : view === 'review' && doc ? (
        <DocumentReview
          doc={doc}
          company={activeCompany()}
          entries={entries}
          onCancel={backToList}
          onContinue={p => { setPrefill(p); setView('form') }}
        />
      ) : (
        <JournalForm
          key={prefill?.source.token ?? 'blank'}
          nextNumber={buildNextNumber(entries)}
          prefill={prefill ?? undefined}
          onSave={handleSave}
          onCancel={backToList}
        />
      )}
    </div>
  )
}
