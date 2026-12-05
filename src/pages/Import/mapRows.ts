import type { RawRow, MappedRow } from './index'
import type { JournalField } from './ColumnMapper'
import { normalizeImportDate } from './importDate'
import { parseAmountToken } from '../../../electron/amount'

/**
 * An amount cell as a number. A real number is used as is; text goes through the same reader as the PDF
 * documents ("Rp 1.250.000,50", "1,250,000.50", "1.250" -> 1250), and an amount in brackets is negative, as
 * accountants write it. Reading "1.500.000" as 1.5 would shrink an import a thousand-fold and still balance.
 */
export function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const text = v.trim()
  const n = parseAmountToken(text)
  if (n === null) return 0
  return /^\(.*\)$/.test(text) ? -Math.abs(n) : n
}

// `raw[header]` is `undefined` (not `null`) whenever a field is left unmapped
// (empty-string mapping key), since that indexes a key the row never had.
export function toStr(v: string | number | null | undefined): string {
  return v === null || v === undefined ? '' : String(v).trim()
}

// Shared by ColumnMapper (single-file confirm) and the batch assembler in
// Import/index.tsx (applying an already-confirmed mapping to every file that
// shares its column structure) — keeping this in one place is what makes a
// saved profile behave identically whether it's applied to the file the user
// just mapped or to five other files with the same headers.
export function mapRawRowsToMappedRows(
  rawRows: RawRow[],
  mapping: Record<JournalField, string>,
  jumlahCol: string,
  sourceFile?: string,
): MappedRow[] {
  return rawRows.map(raw => {
    let debit  = toNum(raw[mapping.debit] as string | number | null)
    let credit = toNum(raw[mapping.credit] as string | number | null)

    // Infer debit/credit from a signed jumlah column when direct columns aren't mapped
    if (jumlahCol && !mapping.debit && !mapping.credit) {
      const signed = toNum(raw[jumlahCol] as string | number | null)
      if (signed > 0)  debit  = signed
      if (signed < 0) credit = Math.abs(signed)
    }

    return {
      date:         normalizeImportDate(raw[mapping.date] as string | number | null),
      entry_number: toStr(raw[mapping.entry_number]),
      description:  toStr(raw[mapping.description]),
      account_code: toStr(raw[mapping.account_code]),
      account_name: toStr(raw[mapping.account_name]),
      debit,
      credit,
      reference:    toStr(raw[mapping.reference]),
      party:        toStr(raw[mapping.party]),
      sourceFile,
    }
  }).filter(r => r.description || r.account_name)
}
