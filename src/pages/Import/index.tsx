import { useState, useRef, useCallback } from 'react'
import { Upload, FileSpreadsheet, X, ChevronRight, CheckCircle2, AlertCircle, BookMarked, Trash2, Plus, Loader2 } from 'lucide-react'
import * as XLSX from 'xlsx'
import { ColumnMapper } from './ColumnMapper'
import { ImportPreview } from './ImportPreview'
import { detectMapping, extractRows } from './heuristics'
import type { DetectionResult } from './heuristics'
import { mapRawRowsToMappedRows } from './mapRows'
import { fingerprint, getProfile, saveProfile, listProfiles, deleteProfile } from './mappingProfiles'
import type { MappingProfile } from './mappingProfiles'
import type { JournalField } from './ColumnMapper'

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

const STEP_LABELS: { key: Step; label: string }[] = [
  { key: 'upload',  label: '1. Upload File'    },
  { key: 'map',     label: '2. Petakan Kolom'  },
  { key: 'preview', label: '3. Preview & Import' },
]

function readFile(file: File): Promise<BatchFile> {
  const id = crypto.randomUUID()
  return new Promise(resolve => {
    const reader = new FileReader()
    reader.onload = e => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer)
        const wb   = XLSX.read(data, { type: 'array' })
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
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Import Excel</h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
            Upload satu atau beberapa file Excel/CSV sekaligus, petakan kolom, lalu import data jurnal ke Ledgr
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
            {savedProfiles.length} Profil Tersimpan
          </button>
        )}
      </div>

      {/* Saved profiles panel */}
      {showProfiles && step === 'upload' && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 16, marginBottom: 4 }}>
          <p style={{ margin: '0 0 12px', fontSize: 12, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Profil Pemetaan Tersimpan
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {savedProfiles.map(p => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--page-bg)' }}>
                <BookMarked size={13} color="var(--brand)" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</p>
                  <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--text-hint)' }}>
                    {p.headers.length} kolom · dipakai {p.useCount}× · terakhir {new Date(p.usedAt).toLocaleDateString('id-ID')}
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
                  title="Hapus profil"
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
                {s.label}
              </div>
              {i < STEP_LABELS.length - 1 && (
                <ChevronRight size={14} color="var(--text-hint)" style={{ margin: '0 4px' }} />
              )}
            </div>
          )
        })}
      </div>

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
              {m === 'journal' ? 'Jurnal / Transaksi' : 'Daftar Akun (CoA)'}
            </button>
          ))}
        </div>
      )}

      {/* Upload drop zone */}
      {step === 'upload' && (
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
              Drag & drop file di sini, atau klik untuk memilih
            </p>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-hint)' }}>
              Mendukung .xlsx, .xls, .csv — bisa pilih beberapa file sekaligus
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
        </div>
      )}

      {/* Batch file list (upload step, once files are chosen) */}
      {step === 'upload' && (files.length > 0 || loadingFiles) && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--border)', background: 'var(--page-bg)' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
              File Dipilih ({files.length})
            </span>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              <Plus size={12} /> Tambah File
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
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--expense)' }}>⚠ {f.error}</span>
                ) : f.matchedProfile ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)', borderRadius: 6, padding: '2px 8px' }}>
                    <BookMarked size={11} /> {f.matchedProfile.name}
                  </span>
                ) : (
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)', borderRadius: 6, padding: '2px 8px' }}>
                    Perlu pemetaan
                  </span>
                )}
                {f.status === 'ready' && (
                  <span style={{ fontSize: 11, color: 'var(--text-hint)', whiteSpace: 'nowrap' }}>{f.rawRows.length} baris</span>
                )}
                <button
                  type="button"
                  onClick={() => removeFile(f.id)}
                  title="Hapus dari daftar"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 4, flexShrink: 0 }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {loadingFiles && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', color: 'var(--text-hint)', fontSize: 12 }}>
                <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Memproses file…
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: 'var(--page-bg)' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {readyFiles.length} siap
              {autoCount > 0 && <> · <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{autoCount} otomatis terpetakan</span></>}
              {needsMapCount > 0 && <> · <span style={{ color: 'var(--pending)', fontWeight: 600 }}>{needsMapCount} perlu pemetaan</span></>}
              {errorFiles.length > 0 && <> · <span style={{ color: 'var(--expense)', fontWeight: 600 }}>{errorFiles.length} gagal dibaca</span></>}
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
              Lanjutkan →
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
                  + {currentGroup.files.length - 1} file lain dengan struktur sama
                </span>
              )}
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--brand)', background: 'var(--brand-light)', borderRadius: 6, padding: '2px 8px' }}>
              Kelompok {unmappedPos} / {unmappedGroups.length}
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
                Pemetaan yang Anda konfirmasi di sini akan otomatis diterapkan ke semua {currentGroup.files.length} file dengan susunan kolom yang sama.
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
              {totalFilesCount} file · {combinedRows.length} baris total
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
  const cols = mode === 'journal'
    ? 'Tanggal | No. Jurnal | Keterangan | Kode Akun | Nama Akun | Debit | Kredit | Referensi'
    : 'Kode | Nama Akun | Tipe | Normal Balance | Aktif'
  return (
    <div style={{ marginTop: 8, padding: '10px 16px', background: 'var(--page-bg)', borderRadius: 8, border: '1px solid var(--border)', maxWidth: 600 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <AlertCircle size={13} color="var(--pending)" style={{ marginTop: 1, flexShrink: 0 }} />
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>Format kolom yang disarankan:</p>
          <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{cols}</p>
        </div>
      </div>
    </div>
  )
}
