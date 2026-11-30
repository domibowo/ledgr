export interface Company {
  id: string
  name: string
  legal_name?: string
  npwp?: string
  address?: string
  phone?: string
  email?: string
  logo_path?: string
  currency: string
  fiscal_year_start: number
  tax_rate: number
  /** PPh Badan scheme used to estimate income tax on reports — see PPH_SCHEMES in company.types.ts. Null = not configured, no tax line shown. */
  pph_scheme?: PphScheme | null
  created_at: string
  updated_at: string
  is_active: number
}

export type PphScheme = 'NONE' | 'UMKM_FINAL_0_5' | 'NORMAL_11' | 'NORMAL_22'

export const PPH_SCHEMES: { value: PphScheme; label: string; description: string }[] = [
  {
    value: 'NONE',
    label: 'Bukan Objek PPh Badan',
    description: 'Usaha perseorangan/UD — pajak dikenakan sebagai penghasilan pribadi pemilik, bukan PPh Badan.',
  },
  {
    value: 'UMKM_FINAL_0_5',
    label: 'PPh Final UMKM 0,5%',
    description: 'Dari omzet/peredaran bruto, untuk omzet ≤ Rp4,8 miliar/tahun (PP 55/2022 jo. PP 20/2026).',
  },
  {
    value: 'NORMAL_11',
    label: 'PPh Badan dengan fasilitas Ps. 31E (11%)',
    description: '11% atas laba untuk omzet ≤ Rp4,8 miliar; omzet Rp4,8–50 miliar hanya sebagian laba (Rp4,8 miliar ÷ omzet) yang 11%, sisanya 22%. Di atas Rp50 miliar tidak berlaku.',
  },
  {
    value: 'NORMAL_22',
    label: 'PPh Badan tarif umum (22%)',
    description: 'Dari laba kena pajak — Pasal 17(1)(b) UU PPh, untuk badan usaha tanpa fasilitas.',
  },
]
