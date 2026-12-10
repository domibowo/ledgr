import { useState, useRef, useCallback } from 'react'
import { Upload, FileSpreadsheet, X, ChevronRight, CheckCircle2, AlertCircle, BookMarked, Trash2, Plus, Loader2 } from 'lucide-react'
import * as XLSX from 'xlsx'
import { ColumnMapper } from './ColumnMapper'
import { OrphanRepair } from './OrphanRepair'
import { ImportPreview } from './ImportPreview'
import { AccountImport } from './AccountImportPanel'
import { TemplateDownload } from './TemplateDownload'
import { detectMapping, extractRows } from './heuristics'
import type { DetectionResult } from './heuristics'
import { mapRawRowsToMappedRows } from './mapRows'
import { fingerprint, getProfile, saveProfile, listProfiles, deleteProfile } from './mappingProfiles'
import type { MappingProfile } from './mappingProfiles'
import type { JournalField } from './ColumnMapper'
import { useTranslation } from '../../lib/i18n'
import { InfoTip } from '../../components/InfoTip'

export type ImportMode = 'journal' | 'accounts'

export type RawRow = Record<string, string | number | null>

export type MappedRow = {
  date:         string
  entry_number: string
  description:  string
  account_code: string
  account_name: string
  debit:        number
  credit:       number
  reference:    string
  party:        string   // customer/vendor name; only used on receivable/payable lines
  sourceFile?:  string   // which uploaded file this row came from (batch import)
}

type Step = 'upload' | 'map' | 'preview'

type BatchFileStatus = 'ready' | 'error'

type BatchFile = {
  id:             string
  name:           string
  status:         BatchFileStatus
  error?:         string
  headers:        string[]
  rawRows:        RawRow[]
  detection:      DetectionResult | null
  fp:             string | null
  matchedProfile: MappingProfile | null
}

type FileGroup = {
  fp:        string
  headers:   string[]
  detection: DetectionResult
  files:     BatchFile[]
  profile:   MappingProfile | null
  mapping:   Record<JournalField, string> | null
  jumlahCol: string
}

const STEP_LABELS: { key: Step; id: string; en: string }[] = [
  { key: 'upload',  id: '1. Upload File',       en: '1. Upload File' },
  { key: 'map',     id: '2. Petakan Kolom',     en: '2. Map Columns' },
  { key: 'preview', id: '3. Preview & Import',  en: '3. Preview & Import' },
]

// BatchFile.error stores the Indonesian message as a stable id; ERROR_MESSAGES supplies
// the English translation for it at render time (readFile below is a plain async
// helper, not a component, so it cannot call useTranslation() itself).
const ERROR_MESSAGES: Record<string, string> = {
  'Header kolom tidak terdeteksi': 'Column headers not detected',
  'Tidak ada baris data': 'No data rows found',
  'Gagal membaca file': 'Failed to read file',
}

function readFile(file: File): Promise<BatchFile> {
  const id = crypto.randomUUID()
  return new Promise(resolve => {
    const reader = new FileReader()
    reader.onload = e => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer)
        // CSV is plain text: without `raw`, the library "helpfully" turns date-looking text into
        // serial numbers — reading 11/02/2025 as 2 Nov (US order) while leaving 13/02/2025
        // alone — and drops the dots of "1.500". Keep CSV cells exactly as written; real
        // Excel date cells (.xlsx/.xls) still arrive as serials and are converted later.
        const wb   = XLSX.read(data, { type: 'array', raw: /\.csv$/i.test(file.name) })
        const ws   = wb.Sheets[wb.SheetNames[0]]
        const result = detectMapping(ws)
        if (result.headers.length === 0) {
          resolve({ id, name: file.name, status: 'error', error: 'Header kolom tidak terdeteksi', headers: [], rawRows: [], detection: null, fp: null, matchedProfile: null })
          return
        }
        const rows = extractRows(ws, result.dataStartRow, result.headers) as RawRow[]
        if (rows.length === 0) {
          resolve({ id, name: file.name, status: 'error', error: 'Tidak ada baris data', headers: result.headers, rawRows: [], detection: result, fp: null, matchedProfile: null })
          return
        }
        const fp      = fingerprint(result.headers)
        const profile = getProfile(fp)
        resolve({ id, name: file.name, status: 'ready', headers: result.headers, rawRows: rows, detection: result, fp, matchedProfile: profile })
      } catch {
        resolve({ id, name: file.name, status: 'error', error: 'Gagal membaca file', headers: [], rawRows: [], detection: null, fp: null, matchedProfile: null })
      }
    }
    reader.onerror = () => resolve({ id, name: file.name, status: 'error', error: 'Gagal membaca file', headers: [], rawRows: [], detection: null, fp: null, matchedProfile: null })
    reader.readAsArrayBuffer(file)
  })
}

function buildGroups(readyFiles: BatchFile[]): FileGroup[] {
  const byFp = new Map<string, BatchFile[]>()
  for (const f of readyFiles) {
    if (!f.fp) continue
    if (!byFp.has(f.fp)) byFp.set(f.fp, [])
    byFp.get(f.fp)!.push(f)
  }
  return [...byFp.entries()].map(([fp, groupFiles]) => {
    const rep     = groupFiles[0]
    const profile = rep.matchedProfile
    return {
      fp,
      headers:   rep.headers,
      detection: rep.detection!,
      files:     groupFiles,
      profile,
      mapping:   profile ? profile.mapping : null,
      jumlahCol: profile ? profile.jumlahCol : '',
    }
  })
}

export function Import() {
  const { t } = useTranslation()
  const [step, setStep]         = useState<Step>('upload')
  const [mode, setMode]         = useState<ImportMode>('journal')
  const [dragOver, setDragOver] = useState(false)
  const [loadingFiles, setLoadingFiles] = useState(false)

  const [files, setFiles]                     = useState<BatchFile[]>([])
  const [groups, setGroups]                   = useState<FileGroup[]>([])
  const [currentGroupIdx, setCurrentGroupIdx] = useState(0)
  const [combinedRows, setCombinedRows]       = useState<MappedRow[]>([])

  const [showProfiles, setShowProfiles] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const addFiles = useCallback(async (fileList: File[]) => {
    const valid = fileList.filter(f => /\.(xlsx|xls|csv)$/i.test(f.name))
    if (valid.length === 0) return
    setLoadingFiles(true)
    const parsed = await Promise.all(valid.map(readFile))
    setFiles(prev => [...prev, ...parsed])
    setLoadingFiles(false)
  }, [])

  function onFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const list = Array.from(e.target.files ?? [])
    if (list.length) addFiles(list)
    e.target.value = ''
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    const list = Array.from(e.dataTransfer.files ?? [])
    if (list.length) addFiles(list)
  }

  function removeFile(id: string) {
    setFiles(prev => prev.filter(f => f.id !== id))
  }

  function finalizeGroups(finalGroups: FileGroup[]) {
    const rows: MappedRow[] = []
    for (const g of finalGroups) {
      if (!g.mapping) continue
      for (const f of g.files) {
        rows.push(...mapRawRowsToMappedRows(f.rawRows, g.mapping, g.jumlahCol, f.name))
      }
    }
    setCombinedRows(rows)
    setStep('preview')
  }

  function proceedFromUpload() {
    const readyFiles = files.filter(f => f.status === 'ready')
    if (readyFiles.length === 0) return
    const built = buildGroups(readyFiles)
    setGroups(built)
    const firstUnmapped = built.findIndex(g => !g.mapping)
    if (firstUnmapped === -1) finalizeGroups(built)
    else { setCurrentGroupIdx(firstUnmapped); setStep('map') }
  }

  function handleGroupConfirm(_rows: MappedRow[], mapping: Record<JournalField, string>, jumlahCol: string) {
    const group = groups[currentGroupIdx]
    const profileName = group.profile?.name ?? group.files[0].name.replace(/\.[^.]+$/, '')
    saveProfile(group.fp, group.headers, mapping, profileName, jumlahCol)

    const updated = [...groups]
    updated[currentGroupIdx] = { ...group, mapping, jumlahCol }
    setGroups(updated)

    const next = updated.findIndex((g, i) => i > currentGroupIdx && !g.mapping)
    if (next === -1) finalizeGroups(updated)
    else setCurrentGroupIdx(next)
  }

  function reset() {
    setStep('upload')
    setFiles([])
    setGroups([])
    setCurrentGroupIdx(0)
    setCombinedRows([])
    if (inputRef.current) inputRef.current.value = ''
  }

  const activeStep    = STEP_LABELS.findIndex(s => s.key === step)
  const savedProfiles = listProfiles()

  const readyFiles   = files.filter(f => f.status === 'ready')
  const errorFiles    = files.filter(f => f.status === 'error')
  const autoCount     = readyFiles.filter(f => f.matchedProfile).length
  const needsMapCount = readyFiles.length - autoCount

  const currentGroup    = step === 'map' ? groups[currentGroupIdx] : null
  const unmappedGroups  = groups.filter(g => !g.mapping)
  const unmappedPos     = currentGroup ? unmappedGroups.findIndex(g => g === currentGroup) + 1 : 0
  const totalFilesCount = groups.reduce((s, g) => s + g.files.length, 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>{t('Import Excel', 'Import Excel')}<InfoTip id="page.import" /></h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
            {t('Upload satu atau beberapa file Excel/CSV sekaligus, petakan kolom, lalu import data jurnal ke Ledgr', 'Upload one or more Excel/CSV files at once, map the columns, then import journal data into Ledgr')}
          </p>
        </div>
        {savedProfiles.length > 0 && step === 'upload' && (
          <button
            type="button"
            onClick={() => setShowProfiles(v => !v)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '7px 14px', borderRadius: 8,
              border: '1px solid var(--border)', background: 'var(--card-bg)',
              color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer',
            }}
          >
            <BookMarked size={13} />
            {t(`${savedProfiles.length} Profil Tersimpan`, `${savedProfiles.length} Saved Profiles`)}
          </button>
        )}
      </div>

      {/* Saved profiles panel */}
      {showProfiles && step === 'upload' && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 16, marginBottom: 4 }}>
          <p style={{ margin: '0 0 12px', fontSize: 12, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('Profil Pemetaan Tersimpan', 'Saved Mapping Profiles')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {savedProfiles.map(p => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--page-bg)' }}>
                <BookMarked size={13} color="var(--brand)" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</p>
                  <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--text-hint)' }}>
                    {t(`${p.headers.length} kolom · dipakai ${p.useCount}× · terakhir ${new Date(p.usedAt).toLocaleDateString('id-ID')}`, `${p.headers.length} columns · used ${p.useCount}× · last used ${new Date(p.usedAt).toLocaleDateString('en-US')}`)}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' }}>
                  {Object.entries(p.mapping).filter(([, v]) => v).map(([k, v]) => (
                    <span key={k} style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: 'var(--border)', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                      {v}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => { deleteProfile(p.id); setShowProfiles(false); setTimeout(() => setShowProfiles(true), 0) }}
                  title={t('Hapus profil', 'Delete profile')}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 4, flexShrink: 0 }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step indicator */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 20, marginTop: 16 }}>
        {STEP_LABELS.map((s, i) => {
          const done    = i < activeStep
          const current = i === activeStep
          return (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center' }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 7,
                padding: '6px 14px', borderRadius: 20,
                background: current ? 'var(--brand)' : done ? 'var(--income-bg)' : 'var(--card-bg)',
                border: `1px solid ${current ? 'var(--brand)' : done ? 'var(--income)' : 'var(--border)'}`,
                fontSize: 12, fontWeight: 700,
                color: current ? '#fff' : done ? 'var(--income)' : 'var(--text-hint)',
                transition: 'all 0.2s',
              }}>
                {done && <CheckCircle2 size={13} />}
                {t(s.id, s.en)}
              </div>
              {i < STEP_LABELS.length - 1 && (
                <ChevronRight size={14} color="var(--text-hint)" style={{ margin: '0 4px' }} />
              )}
            </div>
          )
        })}
      </div>

      {step === 'upload' && <OrphanRepair />}

      {/* Mode selector (upload step only) */}
      {step === 'upload' && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          {(['journal', 'accounts'] as ImportMode[]).map(m => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              style={{
                padding: '6px 18px', borderRadius: 8, border: '1px solid',
                borderColor: mode === m ? 'var(--brand)' : 'var(--border)',
                background: mode === m ? 'var(--brand-light)' : 'var(--card-bg)',
                color: mode === m ? 'var(--brand)' : 'var(--text-secondary)',
                fontSize: 13, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {m === 'journal' ? t('Jurnal / Transaksi', 'Journal / Transactions') : t('Daftar Akun (CoA)', 'Chart of Accounts (CoA)')}
            </button>
          ))}
        </div>
      )}

      {/* Chart of accounts has its own flow: it creates accounts, not journal lines */}
      {step === 'upload' && mode === 'accounts' && <AccountImport />}

      {/* Upload drop zone */}
      {step === 'upload' && mode === 'journal' && (
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          style={{
            background: dragOver ? 'var(--brand-light)' : 'var(--card-bg)',
            border: `2px dashed ${dragOver ? 'var(--brand)' : 'var(--border)'}`,
            borderRadius: 12,
            padding: '64px 32px',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14,
            cursor: 'pointer',
            transition: 'all 0.15s',
          }}
        >
          <Upload size={44} color={dragOver ? 'var(--brand)' : 'var(--text-hint)'} />
          <div style={{ textAlign: 'center' }}>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('Drag & drop file di sini, atau klik untuk memilih', 'Drag & drop files here, or click to select')}
            </p>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-hint)' }}>
              {t('Mendukung .xlsx, .xls, .csv — bisa pilih beberapa file sekaligus', 'Supports .xlsx, .xls, .csv — you can select multiple files at once')}
            </p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            style={{ display: 'none' }}
            onChange={onFileInput}
          />
          <TemplateHint mode={mode} />
          <TemplateDownload mode={mode} />
        </div>
      )}

      {/* Batch file list (upload step, once files are chosen) */}
      {step === 'upload' && mode === 'journal' && (files.length > 0 || loadingFiles) && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--border)', background: 'var(--page-bg)' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
              {t(`File Dipilih (${files.length})`, `Files Selected (${files.length})`)}
            </span>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              <Plus size={12} /> {t('Tambah File', 'Add File')}
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {files.map(f => (
              <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid var(--border)' }}>
                <FileSpreadsheet size={15} color={f.status === 'error' ? 'var(--expense)' : 'var(--income)'} style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: 'var(--text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {f.name}
                </span>
                {f.status === 'error' ? (
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--expense)' }}>⚠ {f.error ? t(f.error, ERROR_MESSAGES[f.error] ?? f.error) : ''}</span>
                ) : f.matchedProfile ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)', borderRadius: 6, padding: '2px 8px' }}>
                    <BookMarked size={11} /> {f.matchedProfile.name}
                  </span>
                ) : (
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)', borderRadius: 6, padding: '2px 8px' }}>
                    {t('Perlu pemetaan', 'Needs mapping')}
                  </span>
                )}
                {f.status === 'ready' && (
                  <span style={{ fontSize: 11, color: 'var(--text-hint)', whiteSpace: 'nowrap' }}>{t(`${f.rawRows.length} baris`, `${f.rawRows.length} rows`)}</span>
                )}
                <button
                  type="button"
                  onClick={() => removeFile(f.id)}
                  title={t('Hapus dari daftar', 'Remove from list')}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 4, flexShrink: 0 }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {loadingFiles && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', color: 'var(--text-hint)', fontSize: 12 }}>
                <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> {t('Memproses file…', 'Processing files…')}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: 'var(--page-bg)' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {t(`${readyFiles.length} siap`, `${readyFiles.length} ready`)}
              {autoCount > 0 && <> · <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{t(`${autoCount} otomatis terpetakan`, `${autoCount} auto-mapped`)}</span></>}
              {needsMapCount > 0 && <> · <span style={{ color: 'var(--pending)', fontWeight: 600 }}>{t(`${needsMapCount} perlu pemetaan`, `${needsMapCount} need mapping`)}</span></>}
              {errorFiles.length > 0 && <> · <span style={{ color: 'var(--expense)', fontWeight: 600 }}>{t(`${errorFiles.length} gagal dibaca`, `${errorFiles.length} failed to read`)}</span></>}
            </span>
            <button
              type="button"
              onClick={proceedFromUpload}
              disabled={readyFiles.length === 0 || loadingFiles}
              style={{
                padding: '8px 20px', borderRadius: 8, border: 'none',
                background: readyFiles.length === 0 ? 'var(--border)' : 'var(--brand)',
                color: readyFiles.length === 0 ? 'var(--text-hint)' : '#fff',
                fontSize: 13, fontWeight: 700,
                cursor: readyFiles.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              {t('Lanjutkan →', 'Continue →')}
            </button>
          </div>
        </div>
      )}

      {/* Map step — one ColumnMapper per distinct file structure that isn't already a known profile */}
      {step === 'map' && currentGroup && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid var(--border)', background: 'var(--page-bg)' }}>
            <FileSpreadsheet size={15} color="var(--income)" />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', flex: 1 }}>
              {currentGroup.files[0].name}
              {currentGroup.files.length > 1 && (
                <span style={{ fontWeight: 400, color: 'var(--text-hint)', marginLeft: 6 }}>
                  {t(`+ ${currentGroup.files.length - 1} file lain dengan struktur sama`, `+ ${currentGroup.files.length - 1} other file(s) with the same structure`)}
                </span>
              )}
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--brand)', background: 'var(--brand-light)', borderRadius: 6, padding: '2px 8px' }}>
              {t(`Kelompok ${unmappedPos} / ${unmappedGroups.length}`, `Group ${unmappedPos} / ${unmappedGroups.length}`)}
            </span>
            <button
              type="button"
              onClick={reset}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 4 }}
            >
              <X size={15} />
            </button>
          </div>

          {currentGroup.files.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'var(--brand-light)', borderBottom: '1px solid var(--brand)' }}>
              <BookMarked size={14} color="var(--brand)" />
              <span style={{ fontSize: 12, color: 'var(--brand)', fontWeight: 600 }}>
                {t(`Pemetaan yang Anda konfirmasi di sini akan otomatis diterapkan ke semua ${currentGroup.files.length} file dengan susunan kolom yang sama.`, `The mapping you confirm here will automatically apply to all ${currentGroup.files.length} files with the same column structure.`)}
              </span>
            </div>
          )}

          <ColumnMapper
            key={currentGroup.fp}
            mode={mode}
            headers={currentGroup.headers}
            rawRows={currentGroup.files[0].rawRows}
            mapping={currentGroup.detection.mapping}
            confidence={currentGroup.detection.confidence}
            suggestedJumlahCol={currentGroup.detection.suggestedJumlahCol}
            onConfirm={handleGroupConfirm}
          />
        </div>
      )}

      {/* Preview step — combined rows from every file in the batch */}
      {step === 'preview' && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid var(--border)', background: 'var(--page-bg)' }}>
            <FileSpreadsheet size={15} color="var(--income)" />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', flex: 1 }}>
              {t(`${totalFilesCount} file · ${combinedRows.length} baris total`, `${totalFilesCount} file(s) · ${combinedRows.length} total rows`)}
            </span>
            <button
              type="button"
              onClick={reset}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 4 }}
            >
              <X size={15} />
            </button>
          </div>
          <ImportPreview
            mode={mode}
            mappedRows={combinedRows}
            onBack={() => setStep('upload')}
            onSuccess={reset}
          />
        </div>
      )}
    </div>
  )
}

function TemplateHint({ mode }: { mode: ImportMode }) {
  const { t } = useTranslation()
  const cols = mode === 'journal'
    ? t('Tanggal | No. Jurnal | Keterangan | Kode Akun | Nama Akun | Debit | Kredit | Referensi', 'Date | Entry No. | Description | Account Code | Account Name | Debit | Credit | Reference')
    : t('Kode | Nama Akun | Tipe | Normal Balance | Aktif', 'Code | Account Name | Type | Normal Balance | Active')
  return (
    <div style={{ marginTop: 8, padding: '10px 16px', background: 'var(--page-bg)', borderRadius: 8, border: '1px solid var(--border)', maxWidth: 600 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <AlertCircle size={13} color="var(--pending)" style={{ marginTop: 1, flexShrink: 0 }} />
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('Format kolom yang disarankan:', 'Suggested column format:')}</p>
          <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{cols}</p>
        </div>
      </div>
    </div>
  )
}
