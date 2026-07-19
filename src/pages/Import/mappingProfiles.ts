import type { JournalField } from './ColumnMapper'

export type MappingProfile = {
  id:        string                        // fingerprint — stable key
  name:      string                        // user-editable label
  headers:   string[]                      // original headers for display
  mapping:   Record<JournalField, string>
  jumlahCol: string                        // signed amount column (± = debit/kredit), '' if unused
  savedAt:   string                        // ISO
  usedAt:    string                        // ISO — for sorting "most recent"
  useCount:  number
}

const STORAGE_KEY = 'ledgr:import:mapping-profiles'

// djb2 hash — fast, good enough for structural fingerprinting
function hash(str: string): string {
  let h = 5381
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h) ^ str.charCodeAt(i)
    h >>>= 0  // keep unsigned 32-bit
  }
  return h.toString(36)
}

// Fingerprint is order-independent: sort headers so column reordering doesn't break it.
export function fingerprint(headers: string[]): string {
  const sorted = [...headers].map(h => h.toLowerCase().trim()).sort()
  return hash(sorted.join('|'))
}

function load(): MappingProfile[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as MappingProfile[]
  } catch {
    return []
  }
}

function save(profiles: MappingProfile[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles))
}

export function listProfiles(): MappingProfile[] {
  return load().sort((a, b) => b.usedAt.localeCompare(a.usedAt))
}

export function getProfile(fp: string): MappingProfile | null {
  return load().find(p => p.id === fp) ?? null
}

export function saveProfile(
  fp: string,
  headers: string[],
  mapping: Record<JournalField, string>,
  name: string,
  jumlahCol = '',
): MappingProfile {
  const profiles = load()
  const existing = profiles.findIndex(p => p.id === fp)
  const now      = new Date().toISOString()

  const profile: MappingProfile = {
    id:       fp,
    name,
    headers,
    mapping,
    jumlahCol,
    savedAt:  existing >= 0 ? profiles[existing].savedAt : now,
    usedAt:   now,
    useCount: existing >= 0 ? profiles[existing].useCount + 1 : 1,
  }

  if (existing >= 0) profiles[existing] = profile
  else               profiles.push(profile)

  save(profiles)
  return profile
}

export function renameProfile(fp: string, name: string): void {
  const profiles = load()
  const idx = profiles.findIndex(p => p.id === fp)
  if (idx >= 0) { profiles[idx].name = name; save(profiles) }
}

export function deleteProfile(fp: string): void {
  save(load().filter(p => p.id !== fp))
}

export function touchProfile(fp: string): void {
  const profiles = load()
  const idx = profiles.findIndex(p => p.id === fp)
  if (idx >= 0) {
    profiles[idx].usedAt  = new Date().toISOString()
    profiles[idx].useCount += 1
    save(profiles)
  }
}
