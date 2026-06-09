// Correction memory: stores per-field raw→corrected value mappings in localStorage.
// Key format: `${field}:${rawValue}` (lowercased raw for case-insensitive matching)
// Used by ImportPreview to auto-apply past manual corrections on future imports.

import type { MappedRow } from './index'

export type StringField = 'date' | 'entry_number' | 'description' | 'account_code' | 'account_name' | 'reference'

const STORAGE_KEY = 'ledgr:import:corrections'

type Store = Record<string, string>  // `${field}:${rawLower}` → correctedValue

function load(): Store {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Store
  } catch {
    return {}
  }
}

function persist(store: Store): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
}

function storeKey(field: StringField, rawValue: string): string {
  return `${field}:${rawValue.trim().toLowerCase()}`
}

export function getCorrection(field: StringField, rawValue: string): string | null {
  if (!rawValue.trim()) return null
  return load()[storeKey(field, rawValue)] ?? null
}

export function saveCorrection(field: StringField, rawValue: string, correctedValue: string): void {
  if (!rawValue.trim()) return
  // If corrected value equals raw, delete any existing correction (user reverted)
  const store = load()
  const key   = storeKey(field, rawValue)
  if (correctedValue.trim().toLowerCase() === rawValue.trim().toLowerCase()) {
    delete store[key]
  } else {
    store[key] = correctedValue
  }
  persist(store)
}

export function deleteCorrection(field: StringField, rawValue: string): void {
  const store = load()
  delete store[storeKey(field, rawValue)]
  persist(store)
}

export function listCorrections(): { field: StringField; rawValue: string; correctedValue: string }[] {
  const store = load()
  return Object.entries(store).map(([key, correctedValue]) => {
    const colonIdx = key.indexOf(':')
    return {
      field:          key.slice(0, colonIdx) as StringField,
      rawValue:       key.slice(colonIdx + 1),
      correctedValue,
    }
  })
}

export function clearAllCorrections(): void {
  localStorage.removeItem(STORAGE_KEY)
}

// Apply all stored corrections to a single MappedRow's string fields.
// Returns a new row object with corrected values and a map of which fields were changed.
export function applyCorrections(row: MappedRow): {
  corrected: MappedRow
  changed:   Partial<Record<StringField, string>>  // field → original raw value
} {
  const store = load()
  const changed: Partial<Record<StringField, string>> = {}

  const fields: StringField[] = ['date', 'entry_number', 'description', 'account_code', 'account_name', 'reference']
  const corrected: MappedRow = { ...row }

  for (const field of fields) {
    const raw = row[field] as string
    if (!raw.trim()) continue
    const key = storeKey(field, raw)
    if (store[key] !== undefined && store[key] !== raw) {
      (corrected as Record<string, unknown>)[field] = store[key]
      changed[field] = raw  // remember the original
    }
  }

  return { corrected, changed }
}
