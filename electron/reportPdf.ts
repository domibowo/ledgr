// The financial reports as printable HTML (turned into a PDF by ./pdf.ts). Pure: data in, HTML out.
//
// The figures come from the same queries as the Excel export, so the two files always agree. Everything that
// comes from the books (company and account names …) is escaped.

export type Cell = string | number | null | undefined

export type Block =
  | { t: 'section'; text: string }
  | { t: 'sub'; text: string }
  | { t: 'line'; label: string; code?: string; amount?: number | null; indent?: 0 | 1 | 2; style?: 'plain' | 'subtotal' | 'grand' }
  | { t: 'table'; head: string[]; align: ('l' | 'r' | 'c')[]; rows: Cell[][]; foot?: Cell[] }
  | { t: 'note'; text: string }
  | { t: 'pagebreak' }

export type ReportDoc = {
  company: string
  title: string
  /** e.g. "Periode: Januari 2026" or "Per Tanggal: 31 Januari 2026". */
  period: string
  unit?: string
  landscape?: boolean
  blocks: Block[]
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 1234567 -> "1.234.567"; negative amounts in parentheses, zero as "-". */
export function idr(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return ''
  const r = Math.round(n)
  if (r === 0) return '-'
  const body = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return r < 0 ? `(${body})` : body
}

const cell = (c: Cell): string => (typeof c === 'number' ? idr(c) : escapeHtml(c === null || c === undefined ? '' : String(c)))

const css = (landscape: boolean) => `
  @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #1f2933; font-size: 10.5pt; margin: 0; }
  .head { border-bottom: 2px solid #1f4e79; padding-bottom: 8px; margin-bottom: 14px; }
  .company { font-size: 14pt; font-weight: 700; color: #1f4e79; }
  .title { font-size: 12pt; font-weight: 700; letter-spacing: .03em; margin-top: 2px; }
  .period { color: #52606d; margin-top: 2px; }
  .unit { color: #7b8794; font-size: 9pt; font-style: italic; }
  .section { background: #e8f0f8; color: #1f4e79; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; font-size: 9pt; padding: 5px 8px; margin-top: 10px; break-after: avoid; }
  .sub { font-weight: 700; color: #52606d; font-size: 9pt; text-transform: uppercase; padding: 6px 8px 2px; break-after: avoid; }
  .line { display: flex; justify-content: space-between; gap: 16px; padding: 3px 8px; border-bottom: 1px solid #eef1f4; break-inside: avoid; }
  .line .label { flex: 1; } .line .code { color: #7b8794; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 9pt; margin-right: 8px; }
  .line .amt { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; min-width: 110px; }
  .i1 { padding-left: 22px; } .i2 { padding-left: 38px; }
  .subtotal { font-weight: 700; background: #f5f7fa; border-bottom: 1px solid #cbd2d9; }
  .grand { font-weight: 700; color: #1f4e79; border-top: 2px solid #1f4e79; border-bottom: 2px solid #1f4e79; padding: 6px 8px; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 9.5pt; }
  th { text-align: left; background: #e8f0f8; color: #1f4e79; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .03em; padding: 5px 6px; border-bottom: 1px solid #9fb3c8; }
  td { padding: 3px 6px; border-bottom: 1px solid #eef1f4; vertical-align: top; }
  tr { break-inside: avoid; }
  .r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .c { text-align: center; }
  tfoot td { font-weight: 700; background: #f5f7fa; border-top: 1px solid #9fb3c8; }
  .note { margin: 8px 8px 0; font-size: 9pt; color: #7a5c00; background: #fff8e1; border-left: 3px solid #f0b429; padding: 5px 8px; }
  .pagebreak { break-after: page; }
`

function renderBlock(b: Block): string {
  switch (b.t) {
    case 'section': return `<div class="section">${escapeHtml(b.text)}</div>`
    case 'sub': return `<div class="sub">${escapeHtml(b.text)}</div>`
    case 'note': return `<div class="note">${escapeHtml(b.text)}</div>`
    case 'pagebreak': return '<div class="pagebreak"></div>'
    case 'line': {
      const cls = ['line', b.indent ? `i${b.indent}` : '', b.style && b.style !== 'plain' ? b.style : ''].filter(Boolean).join(' ')
      const code = b.code ? `<span class="code">${escapeHtml(b.code)}</span>` : ''
      const amt = b.amount === undefined ? '' : cell(b.amount)
      return `<div class="${cls}"><span class="label">${code}${escapeHtml(b.label)}</span><span class="amt">${amt}</span></div>`
    }
    case 'table': {
      const cls = (i: number) => (b.align[i] === 'r' ? ' class="r"' : b.align[i] === 'c' ? ' class="c"' : '')
      const head = `<tr>${b.head.map((h, i) => `<th${cls(i)}>${escapeHtml(h)}</th>`).join('')}</tr>`
      const rows = b.rows.map(r => `<tr>${r.map((c, i) => `<td${cls(i)}>${cell(c)}</td>`).join('')}</tr>`).join('')
      const foot = b.foot ? `<tfoot><tr>${b.foot.map((c, i) => `<td${cls(i)}>${cell(c)}</td>`).join('')}</tr></tfoot>` : ''
      return `<table><thead>${head}</thead><tbody>${rows}</tbody>${foot}</table>`
    }
  }
}

export function renderReportHtml(doc: ReportDoc): string {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(doc.title)} — ${escapeHtml(doc.company)}</title><style>${css(!!doc.landscape)}</style></head><body>
<div class="head"><div class="company">${escapeHtml(doc.company)}</div><div class="title">${escapeHtml(doc.title)}</div>
<div class="period">${escapeHtml(doc.period)}</div><div class="unit">${escapeHtml(doc.unit ?? '(Dalam Rupiah)')}</div></div>
${doc.blocks.map(renderBlock).join('\n')}
</body></html>`
}

// ── The reports ───────────────────────────────────────────────────────────────

type Row = { code: string; name: string; amount: number }

const rows = (items: Row[], indent: 1 | 2 = 1): Block[] => items.map(i => ({ t: 'line', label: i.name, code: i.code || undefined, amount: i.amount, indent }))

export function profitLossDoc(company: string, period: string, d: {
  income: Row[]; totalIncome: number; expenses: Row[]; totalExpenses: number; netIncome: number
  pph: { amount: number; label: string | null; notes: string[] }
}): ReportDoc {
  const blocks: Block[] = [
    { t: 'section', text: 'Pendapatan' }, ...rows(d.income), { t: 'line', label: 'Total Pendapatan', amount: d.totalIncome, style: 'subtotal' },
    { t: 'section', text: 'Beban Usaha' }, ...rows(d.expenses), { t: 'line', label: 'Total Beban Usaha', amount: d.totalExpenses, style: 'subtotal' },
    { t: 'line', label: 'Laba (Rugi) Sebelum Pajak', amount: d.netIncome, style: 'subtotal' },
  ]
  if (d.pph.label) blocks.push({ t: 'line', label: `Estimasi Pajak Penghasilan Badan — ${d.pph.label}`, amount: d.pph.amount, indent: 1 })
  else blocks.push({ t: 'note', text: 'Skema PPh Badan belum diatur — atur di menu Perusahaan agar estimasi pajak tampil.' })
  for (const n of d.pph.notes) blocks.push({ t: 'note', text: n })
  blocks.push({ t: 'line', label: 'Laba (Rugi) Bersih', amount: d.netIncome - d.pph.amount, style: 'grand' })
  blocks.push({ t: 'note', text: 'Catatan: estimasi pajak adalah perhitungan internal berdasarkan skema yang dipilih, belum memperhitungkan koreksi fiskal — bukan pengganti perhitungan SPT Tahunan PPh Badan resmi.' })
  return { company, title: 'LAPORAN LABA RUGI', period: `Periode: ${period}`, blocks }
}

export function balanceSheetDoc(company: string, period: string, d: {
  currentAssets: Row[]; totalCurrentAssets: number; nonCurrentAssets: Row[]; totalNonCurrentAssets: number; totalAssets: number
  currentLiabilities: Row[]; totalCurrentLiabilities: number; nonCurrentLiabilities: Row[]; totalNonCurrentLiabilities: number; totalLiabilities: number
  equity: { code?: string; name: string; amount: number }[]; totalEquity: number; totalLiabilitiesEquity: number
  pph: { estimate: number; creditsApplied: number; payable: number; label: string | null; notes: string[] }
}): ReportDoc {
  const eq = d.equity.map((e): Block => ({ t: 'line', label: e.name, code: e.code || undefined, amount: e.amount, indent: 1 }))
  const blocks: Block[] = [
    { t: 'section', text: 'Aset' },
    { t: 'sub', text: 'Aset Lancar' }, ...rows(d.currentAssets), { t: 'line', label: 'Jumlah Aset Lancar', amount: d.totalCurrentAssets, style: 'subtotal' },
    { t: 'sub', text: 'Aset Tidak Lancar' }, ...rows(d.nonCurrentAssets), { t: 'line', label: 'Jumlah Aset Tidak Lancar', amount: d.totalNonCurrentAssets, style: 'subtotal' },
    { t: 'line', label: 'TOTAL ASET', amount: d.totalAssets, style: 'grand' },
    { t: 'section', text: 'Liabilitas dan Ekuitas' },
    { t: 'sub', text: 'Liabilitas Jangka Pendek' }, ...rows(d.currentLiabilities), { t: 'line', label: 'Jumlah Liabilitas Jangka Pendek', amount: d.totalCurrentLiabilities, style: 'subtotal' },
    { t: 'sub', text: 'Liabilitas Jangka Panjang' }, ...rows(d.nonCurrentLiabilities), { t: 'line', label: 'Jumlah Liabilitas Jangka Panjang', amount: d.totalNonCurrentLiabilities, style: 'subtotal' },
    { t: 'line', label: 'TOTAL LIABILITAS', amount: d.totalLiabilities, style: 'subtotal' },
    { t: 'sub', text: 'Ekuitas' }, ...eq, { t: 'line', label: 'TOTAL EKUITAS', amount: d.totalEquity, style: 'subtotal' },
    { t: 'line', label: 'TOTAL LIABILITAS DAN EKUITAS', amount: d.totalLiabilitiesEquity, style: 'grand' },
  ]
  if (d.pph.creditsApplied > 0) {
    blocks.push({ t: 'note', text: `Estimasi PPh Badan Rp${idr(d.pph.estimate)} dikurangi kredit pajak (PPh dibayar dimuka) Rp${idr(d.pph.creditsApplied)}; yang masih harus dibayar Rp${idr(d.pph.payable)}.` })
  }
  for (const n of d.pph.notes) blocks.push({ t: 'note', text: n })
  return { company, title: 'LAPORAN NERACA (POSISI KEUANGAN)', period: `Per Tanggal: ${period}`, blocks }
}

/** Statement of changes in equity, printed after the profit & loss and the balance sheet like the Excel "Perubahan Modal" sheet. */
export function equityChangesDoc(company: string, period: string, d: { openingRetained: number; netIncome: number; dividends: number; closingRetained: number; totalEquity: number }): ReportDoc {
  return {
    company, title: 'LAPORAN PERUBAHAN EKUITAS (MODAL)', period: `Periode: ${period}`,
    blocks: [
      { t: 'line', label: 'Saldo Laba Ditahan Awal Periode', amount: d.openingRetained, indent: 1 },
      { t: 'line', label: 'Laba (Rugi) Bersih Periode Berjalan', amount: d.netIncome, indent: 1 },
      { t: 'line', label: 'Dividen yang Diumumkan', amount: d.dividends < 0 ? d.dividends : -d.dividends, indent: 1 },
      { t: 'line', label: 'Saldo Laba Ditahan Akhir Periode', amount: d.closingRetained, style: 'subtotal' },
      { t: 'line', label: 'Modal Disetor', amount: d.totalEquity - d.closingRetained, indent: 1 },
      { t: 'line', label: 'TOTAL EKUITAS', amount: d.totalEquity, style: 'grand' },
    ],
  }
}

/** Joins documents into one printable file (each starts on its own page). */
export function combine(docs: ReportDoc[]): ReportDoc {
  const [first, ...rest] = docs
  return { ...first, blocks: [...first.blocks, ...rest.flatMap(d => [{ t: 'pagebreak' } as Block, { t: 'section', text: `${d.title} — ${d.period}` } as Block, ...d.blocks])] }
}

export function cashFlowDoc(company: string, period: string, d: { hasCashAccounts: boolean; netIncome: number; otherActivities: number; netChange: number; openingBalance: number; closingBalance: number }): ReportDoc {
  const blocks: Block[] = [
    { t: 'section', text: 'Aktivitas Operasional' }, { t: 'line', label: 'Laba Bersih Periode Berjalan', amount: d.netIncome, indent: 1 },
    { t: 'line', label: 'Kas Bersih dari Aktivitas Operasional', amount: d.netIncome, style: 'subtotal' },
    { t: 'section', text: 'Aktivitas Non-Operasional (Investasi & Pendanaan, gabungan)' }, { t: 'line', label: 'Aktivitas non-operasional lainnya', amount: d.otherActivities, indent: 1 },
    { t: 'line', label: 'Kas Bersih dari Aktivitas Non-Operasional', amount: d.otherActivities, style: 'subtotal' },
    { t: 'line', label: 'Kenaikan (Penurunan) Kas Bersih', amount: d.netChange, style: 'subtotal' },
    { t: 'line', label: 'Saldo Kas Awal Periode', amount: d.openingBalance, indent: 1 },
    { t: 'line', label: 'SALDO KAS AKHIR PERIODE', amount: d.closingBalance, style: 'grand' },
  ]
  if (!d.hasCashAccounts) blocks.push({ t: 'note', text: 'Belum ada akun yang ditandai sebagai Kas/Bank di Daftar Akun, sehingga saldo kas tidak bisa dihitung.' })
  blocks.push({ t: 'note', text: 'Metode tidak langsung, disederhanakan: pengelompokan investasi dan pendanaan digabung karena akun belum diklasifikasikan.' })
  return { company, title: 'LAPORAN ARUS KAS', period: `Periode: ${period}`, blocks }
}

const TYPE_LABEL: Record<string, string> = { '1': 'ASET', '2': 'KEWAJIBAN', '3': 'EKUITAS', '4': 'PENDAPATAN', '5': 'BEBAN' }

export function trialBalanceDoc(company: string, period: string, data: { code: string; name: string; debit: number; credit: number }[], title = 'NERACA SALDO (TRIAL BALANCE)'): ReportDoc {
  const blocks: Block[] = []
  let last = ''
  let group: Cell[][] = []
  const flush = () => { if (group.length) blocks.push({ t: 'table', head: ['Kode', 'Nama Akun', 'Debit', 'Kredit'], align: ['l', 'l', 'r', 'r'], rows: group }); group = [] }
  for (const r of data) {
    const key = TYPE_LABEL[r.code[0]] ?? ''
    if (key !== last) { flush(); blocks.push({ t: 'section', text: key || 'Lainnya' }); last = key }
    group.push([r.code, r.name, r.debit || null, r.credit || null])
  }
  flush()
  const td = data.reduce((s, r) => s + r.debit, 0), tc = data.reduce((s, r) => s + r.credit, 0)
  blocks.push({ t: 'line', label: 'TOTAL', style: 'grand' })
  blocks.push({ t: 'table', head: ['', '', 'Total Debit', 'Total Kredit'], align: ['l', 'l', 'r', 'r'], rows: [['', '', td, tc]] })
  return { company, title, period: `Periode: ${period}`, blocks }
}

export function ppnDoc(company: string, period: string, d: { keluaran: Row[]; totalKeluaran: number; masukan: Row[]; totalMasukan: number; kurangLebih: number; hasAccountsTagged: boolean }): ReportDoc {
  const blocks: Block[] = [
    { t: 'section', text: 'PPN Keluaran' }, ...rows(d.keluaran), { t: 'line', label: 'Total PPN Keluaran', amount: d.totalKeluaran, style: 'subtotal' },
    { t: 'section', text: 'PPN Masukan' }, ...rows(d.masukan), { t: 'line', label: 'Total PPN Masukan', amount: d.totalMasukan, style: 'subtotal' },
    { t: 'line', label: d.kurangLebih >= 0 ? 'PPN KURANG BAYAR' : 'PPN LEBIH BAYAR', amount: Math.abs(d.kurangLebih), style: 'grand' },
  ]
  if (!d.hasAccountsTagged) blocks.push({ t: 'note', text: 'Belum ada akun yang ditandai sebagai PPN Keluaran/Masukan di Daftar Akun.' })
  return { company, title: 'LAPORAN PPN', period: `Periode: ${period}`, blocks }
}

export type AgingRowIn = {
  kind: 'invoice' | 'credit'; party: string | null; entryNumber: string; reference: string | null; date: string; dueDate: string | null
  daysPastDue: number; amount: number; open: number; buckets: { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number }; unapplied: number
}

export function agingDoc(company: string, asOf: string, d: {
  kind: 'AR' | 'AP'; rows: AgingRowIn[]
  totals: { total: number; current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number; unapplied: number }
  ledgerBalance: number; difference: number
}): ReportDoc {
  const ar = d.kind === 'AR'
  const t = d.totals
  const body: Cell[][] = d.rows.map(r => [
    r.party ?? '(Tanpa pihak)', r.reference || r.entryNumber, r.date, r.dueDate ?? '', r.kind === 'invoice' && r.daysPastDue > 0 ? String(r.daysPastDue) : '',
    r.open, r.buckets.current || null, r.buckets.d1_30 || null, r.buckets.d31_60 || null, r.buckets.d61_90 || null, r.buckets.d90plus || null, r.unapplied || null,
  ])
  const blocks: Block[] = [
    { t: 'table', head: [ar ? 'Pelanggan' : 'Pemasok', 'No. Dokumen', 'Tanggal', 'Jatuh Tempo', 'Hari', 'Sisa', 'Belum JT', '1-30', '31-60', '61-90', '>90', 'Belum Dialokasi'],
      align: ['l', 'l', 'l', 'l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'], rows: body, foot: ['TOTAL', '', '', '', '', t.total, t.current, t.d1_30, t.d31_60, t.d61_90, t.d90plus, t.unapplied] },
    { t: 'line', label: ar ? 'Total Piutang Usaha' : 'Total Hutang Usaha', amount: t.total, style: 'grand' },
    { t: 'line', label: 'Saldo akun kontrol di Buku Besar', amount: d.ledgerBalance, indent: 1 },
    { t: 'line', label: 'Selisih dengan sub-ledger', amount: d.difference, indent: 1 },
  ]
  if (d.difference !== 0) blocks.push({ t: 'note', text: 'Sub-ledger tidak sama dengan saldo Buku Besar: ada transaksi pada akun kontrol tanpa rincian pihak.' })
  return { company, title: ar ? 'LAPORAN AGING PIUTANG USAHA' : 'LAPORAN AGING HUTANG USAHA', period: `Per Tanggal: ${asOf}`, landscape: true, blocks }
}
