// PPh 21 withholding slips for permanent employees, filled into DJP's two official converter workbooks:
//  - "BPMP Excel to XML" (Bukti Pemotongan Bulanan Pegawai Tetap): one row per employee for each month paid by
//    the effective rate (TER), i.e. every month except the last. Coretax multiplies gross x rate itself.
//  - "BPA1 Excel to XML" (Bukti Pemotongan A1): one row per employee for the last month of the year (December, or
//    the month the job ends), with the year's income by component. Coretax computes the yearly tax from the
//    components; "PPh Pasal 21 yang telah dipotong" is filled with 0 as DJP's instructions in the workbook say.
//
// Verified against "BPMP Excel to XML v.3" and "BPA1 Excel to XML" from pajak.go.id (page dated 20 Nov 2026).
import { assertTemplate, fillTemplate, type FilledCell, type TemplateLayout } from './excelTemplate'
import { headOfficeTku, toTin16, type Issue } from './coretax'
import { terRate } from './pph21'
import type JSZip from 'jszip'

export const BPMP_HEADERS = [
  'Masa Pajak', 'Tahun Pajak', 'Status Pegawai', 'NPWP/NIK/TIN', 'Nomor Passport', 'Status', 'Posisi', 'Sertifikat/Fasilitas',
  'Kode Objek Pajak', 'Penghasilan Kotor', 'Tarif', 'ID TKU', 'Tgl Pemotongan',
] as const

export const BPA1_HEADERS = [
  'Pemberi Kerja Selanjutnya', 'Masa Pajak Awal', 'Masa Pajak Akhir', 'Tahun Pajak', 'WNI/WNA', 'No. Paspor', 'NPWP', 'Status PTKP', 'Posisi',
  'Kode Objek Pajak', 'Status Bukti Potong', 'Jumlah Bulan Bekerja', 'Gaji', 'Opsi Gross Up', 'Tunjangan PPh', 'Tunjangan Lainnya / Lembur',
  'Honorarium', 'Asuransi', 'Natura', 'Tantiem, Bonus, Gratifikasi, THR', 'Iuran Pensiun atau Biaya THT/JHT', 'Zakat', 'Nomor Bukti Potong Sebelumnya',
  'Fasilitas Pajak', 'PPh Pasal 21*', 'ID TKU Pemotong', 'Tanggal Pemotongan',
] as const

export const BPMP_LAYOUT: TemplateLayout = {
  name: 'BPMP Excel to XML (versi 3)', headers: BPMP_HEADERS, headerRow: 4, firstRow: 5, tinCell: 'B1', tableCols: ['B', 'N'], lastCol: 'V',
  xmlRoot: 'MmPayrollBulk', lastXmlPath: '/MmPayrollBulk/ListOfMmPayroll/MmPayroll/WithholdingDate',
}
export const BPA1_LAYOUT: TemplateLayout = {
  name: 'BPA1 Excel to XML', headers: BPA1_HEADERS, headerRow: 3, firstRow: 4, tinCell: 'C1', tableCols: ['B', 'AB'], lastCol: 'AB',
  xmlRoot: 'A1Bulk', lastXmlPath: '/A1Bulk/ListOfA1/A1/WithholdingDate',
}

/** Tax object code for the income of a permanent employee (REF sheet of both workbooks). */
export const EMPLOYEE_OBJECT_CODE = '21-100-01'

export const assertBpmpTemplate = (zip: JSZip) => assertTemplate(zip, BPMP_LAYOUT)
export const assertBpa1Template = (zip: JSZip) => assertTemplate(zip, BPA1_LAYOUT)

type Person = {
  name: string
  tin: string | null
  foreign: boolean
  passport: string | null
  ptkp: string
  position: string | null
}

const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

/** What both slips need to know about the person, with every reason it cannot be exported. */
function personProblems(p: Person, tinRequired: boolean): string[] {
  const problems: string[] = []
  const tin = toTin16(p.tin)
  if (p.foreign) {
    if (!(p.passport ?? '').trim() && !tin) problems.push('karyawan asing perlu nomor paspor atau NPWP')
  } else if (!tin) problems.push('NPWP/NIK belum diisi atau bukan 15/16 digit (Coretax mewajibkannya valid)')
  if (tinRequired && !tin) problems.push('NPWP/NIK wajib untuk bukti potong A1')
  if (!(p.position ?? '').trim()) problems.push('posisi/jabatan belum diisi')
  return problems
}

// ── BPMP (monthly, TER) ──────────────────────────────────────────────────────

export type BpmpInput = Person & { lineId: string; masa: string; gross: number; rate: number; payDate: string }
export type BpmpRow = {
  month: number; year: number; foreign: boolean; tin: string | null; passport: string | null; ptkp: string; position: string
  gross: number; rate: number; tku: string; date: string
}

export function buildBpmpRows(inputs: BpmpInput[], withholderTin: string): { rows: BpmpRow[]; issues: Issue[] } {
  const rows: BpmpRow[] = []
  const issues: Issue[] = []
  const tku = headOfficeTku(withholderTin)
  for (const i of inputs) {
    const problems = personProblems(i, false)
    if (!(i.gross > 0)) problems.push('penghasilan kotor harus lebih dari 0')
    if (!(i.rate >= 0)) problems.push('tarif tidak valid')
    if (!isIso(i.payDate) || i.payDate.slice(0, 7) < i.masa) problems.push('tanggal pemotongan tidak boleh lebih awal dari masa pajak')
    if (problems.length) { issues.push({ recordId: i.lineId, label: `${i.name} (${i.masa})`, problem: problems.join('; ') }); continue }
    rows.push({
      month: Number(i.masa.slice(5, 7)), year: Number(i.masa.slice(0, 4)), foreign: i.foreign, tin: toTin16(i.tin), passport: (i.passport ?? '').trim() || null,
      ptkp: i.ptkp, position: (i.position ?? '').trim(), gross: i.gross, rate: i.rate, tku, date: i.payDate,
    })
  }
  return { rows, issues }
}

export async function fillBpmpTemplate(template: Buffer, withholderTin: string, rows: BpmpRow[]): Promise<Buffer> {
  const cells = rows.map((x): FilledCell[] => [
    { col: 'B', kind: 'num', value: x.month }, { col: 'C', kind: 'num', value: x.year },
    { col: 'D', kind: 'str', value: x.foreign ? 'Foreign' : 'Resident' },
    x.tin ? { col: 'E', kind: 'str', value: x.tin } : { col: 'E', kind: 'blank' },
    x.passport ? { col: 'F', kind: 'str', value: x.passport } : { col: 'F', kind: 'blank' },
    { col: 'G', kind: 'str', value: x.ptkp }, { col: 'H', kind: 'str', value: x.position }, { col: 'I', kind: 'str', value: 'N/A' },
    { col: 'J', kind: 'str', value: EMPLOYEE_OBJECT_CODE }, { col: 'K', kind: 'num', value: x.gross },
    { col: 'L', kind: 'formula', cached: x.rate },
    { col: 'M', kind: 'str', value: x.tku }, { col: 'N', kind: 'date', value: x.date },
    // DJP's own helper columns (the rate of each category for this gross); the Tarif formula reads them
    { col: 'P', kind: 'formula', cached: terRate('A', x.gross) }, { col: 'Q', kind: 'formula', cached: terRate('B', x.gross) }, { col: 'R', kind: 'formula', cached: terRate('C', x.gross) },
  ])
  return fillTemplate(template, BPMP_LAYOUT, withholderTin, cells)
}

// ── BPA1 (last month of the year) ────────────────────────────────────────────

export type A1Input = Person & {
  employeeId: string
  year: number
  firstMonth: number
  lastMonth: number
  /** Net income annualised and tax prorated (leaver before December, or new resident). */
  annualise: boolean
  salary: number
  otherBenefit: number
  insurance: number
  bonus: number
  pension: number
  zakat: number
  payDate: string
}
export type A1Row = Omit<A1Input, 'employeeId' | 'name'> & { status: 'FullYear' | 'PartialYear' | 'Annualized'; monthsWorked: number; tin16: string | null; tku: string; passportText: string | null }

export function buildA1Rows(inputs: A1Input[], withholderTin: string): { rows: A1Row[]; issues: Issue[] } {
  const rows: A1Row[] = []
  const issues: Issue[] = []
  const tku = headOfficeTku(withholderTin)
  for (const i of inputs) {
    const problems = personProblems(i, true)
    if (!(i.salary + i.otherBenefit + i.insurance + i.bonus > 0)) problems.push('penghasilan setahun harus lebih dari 0')
    if (!(i.firstMonth >= 1 && i.lastMonth <= 12 && i.firstMonth <= i.lastMonth)) problems.push('masa pajak awal/akhir tidak valid')
    if (!isIso(i.payDate) || i.payDate.slice(0, 7) < `${i.year}-${String(i.lastMonth).padStart(2, '0')}`) problems.push('tanggal pemotongan tidak boleh lebih awal dari masa pajak terakhir')
    if (problems.length) { issues.push({ recordId: i.employeeId, label: `${i.name} (A1 ${i.year})`, problem: problems.join('; ') }); continue }
    const months = i.lastMonth - i.firstMonth + 1
    const status = i.annualise ? 'Annualized' : (i.firstMonth === 1 && i.lastMonth === 12 ? 'FullYear' : 'PartialYear')
    const { employeeId: _e, name: _n, ...rest } = i
    void _e; void _n
    rows.push({ ...rest, status, monthsWorked: status === 'Annualized' ? months : 0, tin16: toTin16(i.tin), tku, passportText: (i.passport ?? '').trim() || null })
  }
  return { rows, issues }
}

export async function fillBpa1Template(template: Buffer, withholderTin: string, rows: A1Row[]): Promise<Buffer> {
  const cells = rows.map((x): FilledCell[] => [
    { col: 'B', kind: 'str', value: 'No' }, { col: 'C', kind: 'num', value: x.firstMonth }, { col: 'D', kind: 'num', value: x.lastMonth }, { col: 'E', kind: 'num', value: x.year },
    { col: 'F', kind: 'str', value: x.foreign ? 'Foreign' : 'Resident' },
    x.passportText ? { col: 'G', kind: 'str', value: x.passportText } : { col: 'G', kind: 'blank' },
    { col: 'H', kind: 'str', value: x.tin16 ?? '' }, { col: 'I', kind: 'str', value: x.ptkp }, { col: 'J', kind: 'str', value: (x.position ?? '').trim() },
    { col: 'K', kind: 'str', value: EMPLOYEE_OBJECT_CODE }, { col: 'L', kind: 'str', value: x.status }, { col: 'M', kind: 'num', value: x.monthsWorked },
    { col: 'N', kind: 'num', value: x.salary }, { col: 'O', kind: 'str', value: 'No' }, { col: 'P', kind: 'num', value: 0 },
    { col: 'Q', kind: 'num', value: x.otherBenefit }, { col: 'R', kind: 'num', value: 0 }, { col: 'S', kind: 'num', value: x.insurance }, { col: 'T', kind: 'num', value: 0 },
    { col: 'U', kind: 'num', value: x.bonus }, { col: 'V', kind: 'num', value: x.pension }, { col: 'W', kind: 'num', value: x.zakat },
    { col: 'X', kind: 'blank' }, { col: 'Y', kind: 'str', value: 'N/A' }, { col: 'Z', kind: 'num', value: 0 },
    { col: 'AA', kind: 'str', value: x.tku }, { col: 'AB', kind: 'date', value: x.payDate },
  ])
  return fillTemplate(template, BPA1_LAYOUT, withholderTin, cells)
}
