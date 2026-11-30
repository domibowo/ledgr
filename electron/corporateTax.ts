// Estimated corporate income tax (PPh Badan) for management reporting. Pure functions — no database.
//
// This is a simplified estimate: it works from the commercial profit, without fiscal reconciliation
// (koreksi fiskal), so it is not a substitute for the SPT Tahunan calculation.

/** Pasal 17(1)(b) UU PPh — general corporate rate. */
export const GENERAL_RATE = 0.22
/** Pasal 31E(1): the 50% rate reduction applies to the part of taxable income that comes from gross turnover up to this amount. */
export const FACILITY_TURNOVER_CAP = 4_800_000_000
/** Pasal 31E(1): the facility needs gross turnover of at most this amount per year. */
export const FACILITY_TURNOVER_CEILING = 50_000_000_000
export const FINAL_UMKM_RATE = 0.005

export const PPH_SCHEME_LABEL: Record<string, string> = {
  UMKM_FINAL_0_5: 'PPh Final UMKM 0,5% dari omzet (PP 55/2022 jo. PP 20/2026)',
  NORMAL_11: 'PPh Badan dgn fasilitas Ps. 31E UU PPh (11%)',
  NORMAL_22: 'PPh Badan tarif umum Ps. 17(1)(b) UU PPh (22%)',
}

export type CorporateTaxInput = {
  /** Gross turnover of the period being reported (used by the final UMKM scheme). */
  periodTurnover: number
  /** Gross turnover of the fiscal year up to the report date — decides how much of the profit gets the Pasal 31E rate. */
  annualTurnover: number
  /** Commercial profit before tax of the period being reported. */
  pretax: number
}

export type CorporateTax = {
  amount: number
  label: string | null
  /** Short caveats to show next to the figure (empty when there is nothing to flag). */
  notes: string[]
  /** Whether PPh 22/23/25 already paid or withheld can be credited against this tax (not so for a final tax). */
  creditable: boolean
}

const idr = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`

/**
 * Pasal 31E share: the fraction of taxable income that gets the halved rate.
 * Turnover ≤ 4.8 bn → all of it; 4.8–50 bn → 4.8 bn ÷ turnover; above 50 bn → none.
 */
export function facilityShare(annualTurnover: number): number {
  if (annualTurnover <= FACILITY_TURNOVER_CAP) return 1
  if (annualTurnover <= FACILITY_TURNOVER_CEILING) return FACILITY_TURNOVER_CAP / annualTurnover
  return 0
}

export function computeCorporateTax(scheme: string | null | undefined, input: CorporateTaxInput): CorporateTax {
  const { periodTurnover, annualTurnover, pretax } = input
  switch (scheme) {
    case 'UMKM_FINAL_0_5':
      // A final tax is due on gross turnover regardless of whether the period shows a profit or loss,
      // and nothing already withheld is credited against it.
      return {
        amount: periodTurnover > 0 ? Math.round(periodTurnover * FINAL_UMKM_RATE) : 0,
        label: PPH_SCHEME_LABEL.UMKM_FINAL_0_5, notes: [], creditable: false,
      }
    case 'NORMAL_11': {
      const share = facilityShare(annualTurnover)
      const rate = share * (GENERAL_RATE / 2) + (1 - share) * GENERAL_RATE
      const notes: string[] = []
      if (share === 0) {
        notes.push(`Peredaran bruto tahun berjalan ${idr(annualTurnover)} melewati Rp50 miliar: fasilitas Pasal 31E tidak berlaku, seluruh laba dihitung 22%.`)
      } else if (share < 1) {
        notes.push(`Peredaran bruto ${idr(annualTurnover)} di atas Rp4,8 miliar: fasilitas Pasal 31E (11%) hanya untuk ${(share * 100).toFixed(1).replace('.', ',')}% laba kena pajak (Rp4,8 miliar ÷ peredaran bruto); sisanya 22%.`)
      }
      return {
        amount: pretax > 0 ? Math.round(pretax * rate) : 0,
        label: PPH_SCHEME_LABEL.NORMAL_11, notes, creditable: true,
      }
    }
    case 'NORMAL_22': {
      const notes: string[] = []
      if (annualTurnover > 0 && annualTurnover <= FACILITY_TURNOVER_CEILING) {
        notes.push('Peredaran bruto tidak lebih dari Rp50 miliar: menurut DJP, fasilitas Pasal 31E berlaku bagi yang memenuhi syarat dan bukan pilihan. Periksa apakah skema 11% lebih tepat.')
      }
      return {
        amount: pretax > 0 ? Math.round(pretax * GENERAL_RATE) : 0,
        label: PPH_SCHEME_LABEL.NORMAL_22, notes, creditable: true,
      }
    }
    default:
      // 'NONE' (perseorangan/UD — taxed as personal income, out of scope) or unset.
      return { amount: 0, label: null, notes: [], creditable: false }
  }
}

/**
 * How much of the estimated tax is already covered by credits (PPh 23 withheld by customers, PPh 25
 * instalments…) and can be netted against it on the balance sheet. Capped by the tax itself and by what
 * the prepaid-tax accounts still hold, so a credit is never used twice and never creates a negative asset.
 */
export function creditableOffset(estimatedTax: number, creditsThisYear: number, prepaidBalance: number): number {
  if (estimatedTax <= 0 || creditsThisYear <= 0 || prepaidBalance <= 0) return 0
  return Math.min(estimatedTax, creditsThisYear, prepaidBalance)
}
