import { useState, useRef, useCallback } from 'react'
import { Upload, FileSpreadsheet, X, ChevronRight, CheckCircle2, AlertCircle, BookMarked, Trash2 } from 'lucide-react'
import * as XLSX from 'xlsx'
import { ColumnMapper } from './ColumnMapper'
import { ImportPreview } from './ImportPreview'
import { detectMapping, extractRows } from './heuristics'
import type { DetectionResult } from './heuristics'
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
}

type Step = 'upload' | 'map' | 'preview'

const STEP_LABELS: { key: Step; label: string }[] = [
  { key: 'upload',  label: '1. Upload File'    },
  { key: 'map',     label: '2. Petakan Kolom'  },
  { key: 'preview', label: '3. Preview & Import' },
]

export function Import() {
  const [step, setStep]               = useState<Step>('upload')
  const [mode, setMode]               = useState<ImportMode>('journal')
  const [fileName, setFileName]       = useState('')
  const [detection, setDetection]     = useState<DetectionResult | null>(null)
  const [rawRows, setRawRows]         = useState<RawRow[]>([])
  const [mappedRows, setMappedRows]   = useState<MappedRow[]>([])
  const [dragOver, setDragOver]       = useState(false)
  // Profile state
  const [currentFp, setCurrentFp]     = useState<string | null>(null)
  const [matchedProfile, setMatchedProfile] = useState<MappingProfile | null>(null)
  const [profileApplied, setProfileApplied] = useState(false)
  const [showProfiles, setShowProfiles] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const processFile = useCallback((file: File) => {
    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (e) => {
      const data = new Uint8Array(e.target?.result as ArrayBuffer)
      const wb   = XLSX.read(data, { type: 'array' })
      const ws   = wb.Sheets[wb.SheetNames[0]]

      const result = detectMapping(ws)
      if (result.headers.length === 0) return

      const rows = extractRows(ws, result.dataStartRow, result.headers) as RawRow[]
      if (rows.length === 0) return

      // Check for a saved mapping profile
      const fp      = fingerprint(result.headers)
      const profile = getProfile(fp)
      setCurrentFp(fp)
      setMatchedProfile(profile)
      setProfileApplied(false)

      // If profile found, merge its mapping over the heuristic result
      if (profile) {
        result.mapping    = { ...result.mapping, ...profile.mapping }
        result.confidence = Object.fromEntries(
          Object.keys(result.confidence).map(k => [k, profile.mapping[k as JournalField] ? 'auto' : result.confidence[k as JournalField]])
        ) as DetectionResult['confidence']
      }

      setDetection(result)
      setRawRows(rows)
      setStep('map')
    }
    reader.readAsArrayBuffer(file)
  }, [])

  function onFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) processFile(file)
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file && (file.name.endsWith('.xlsx') || file.name.endsWith('.xls') || file.name.endsWith('.csv'))) {
      processFile(file)
    }
  }

  function handleConfirm(rows: MappedRow[], mapping: Record<JournalField, string>) {
    // Auto-save the mapping as a profile
    if (currentFp && detection) {
      const profileName = matchedProfile?.name ?? fileName.replace(/\.[^.]+$/, '')
      saveProfile(currentFp, detection.headers, mapping, profileName)
      setProfileApplied(true)
    }
    setMappedRows(rows)
    setStep('preview')
  }

  function reset() {
    setStep('upload')
    setFileName('')
    setDetection(null)
    setRawRows([])
    setMappedRows([])
    setCurrentFp(null)
    setMatchedProfile(null)
    setProfileApplied(false)
    if (inputRef.current) inputRef.current.value = ''
  }

  const activeStep = STEP_LABELS.findIndex(s => s.key === step)
  const savedProfiles = listProfiles()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Import Excel</h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
            Upload file Excel atau CSV, petakan kolom, lalu import data jurnal ke Ledgr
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
              Mendukung .xlsx, .xls, .csv
            </p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={onFileInput}
          />
          <TemplateHint mode={mode} />
        </div>
      )}

      {/* Map / Preview steps */}
      {step !== 'upload' && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          {/* File header bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid var(--border)', background: 'var(--page-bg)' }}>
            <FileSpreadsheet size={15} color="var(--income)" />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', flex: 1 }}>{fileName}</span>
            {/* Profile badge */}
            {matchedProfile && (
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: 'var(--brand)', background: 'var(--brand-light)', border: '1px solid var(--brand)', borderRadius: 6, padding: '2px 8px' }}>
                <BookMarked size={11} /> {matchedProfile.name}
              </span>
            )}
            {profileApplied && !matchedProfile && (
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--income)', background: 'var(--income-bg)', border: '1px solid var(--income)', borderRadius: 6, padding: '2px 8px' }}>
                ✓ Profil disimpan
              </span>
            )}
            <span style={{ fontSize: 12, color: 'var(--text-hint)' }}>
              {rawRows.length} baris · header baris {detection?.dataStartRow ?? 1}
            </span>
            <button
              type="button"
              onClick={reset}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-hint)', display: 'flex', alignItems: 'center', padding: 4 }}
            >
              <X size={15} />
            </button>
          </div>

          {/* Profile match banner */}
          {matchedProfile && step === 'map' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'var(--brand-light)', borderBottom: '1px solid var(--brand)' }}>
              <BookMarked size={14} color="var(--brand)" />
              <span style={{ fontSize: 12, color: 'var(--brand)', fontWeight: 600, flex: 1 }}>
                Profil <strong>"{matchedProfile.name}"</strong> ditemukan dan diterapkan otomatis
                <span style={{ fontWeight: 400, marginLeft: 6 }}>— dipakai {matchedProfile.useCount}× sebelumnya</span>
              </span>
            </div>
          )}

          {step === 'map' && detection && (
            <ColumnMapper
              mode={mode}
              headers={detection.headers}
              rawRows={rawRows}
              mapping={detection.mapping}
              confidence={detection.confidence}
              suggestedJumlahCol={detection.suggestedJumlahCol}
              onConfirm={handleConfirm}
            />
          )}
          {step === 'preview' && (
            <ImportPreview
              mode={mode}
              mappedRows={mappedRows}
              onBack={() => setStep('map')}
              onSuccess={reset}
            />
          )}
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
