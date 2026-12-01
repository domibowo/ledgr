import { describe, expect, it } from 'vitest'
import { agingDoc, balanceSheetDoc, cashFlowDoc, combine, equityChangesDoc, escapeHtml, idr, ppnDoc, profitLossDoc, renderReportHtml, trialBalanceDoc } from './reportPdf'

describe('idr', () => {
  it('uses dot thousands, brackets for negatives, and a dash for zero', () => {
    expect(idr(1234567)).toBe('1.234.567')
    expect(idr(999)).toBe('999')
    expect(idr(-1500000)).toBe('(1.500.000)')
    expect(idr(0)).toBe('-')
    expect(idr(0.4)).toBe('-')
    expect(idr(1234567.6)).toBe('1.234.568')
    expect(idr(null)).toBe('')
  })
})

describe('escaping', () => {
  it('everything from the books is escaped, including names in lines, tables and the title', () => {
    const doc = trialBalanceDoc('PT <b>Evil</b> & Co', 'Jan "26"', [{ code: '1-1000', name: '<script>alert(1)</script>', debit: 5, credit: 0 }])
    const html = renderReportHtml(doc)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>Evil</b>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('PT &lt;b&gt;Evil&lt;/b&gt; &amp; Co')
    expect(html).toContain("default-src 'none'")
    expect(escapeHtml('a&b<c>"d"')).toBe('a&amp;b&lt;c&gt;&quot;d&quot;')
  })
})

describe('reports', () => {
  const row = (code: string, name: string, amount: number) => ({ code, name, amount })

  it('profit & loss shows every figure, the estimated tax and the net result, and warns when no scheme is set', () => {
    const d = { income: [row('4-1000', 'Pendapatan Jasa', 2_000_000)], totalIncome: 2_000_000, expenses: [row('5-1000', 'Beban Gaji', 1_500_000)], totalExpenses: 1_500_000, netIncome: 500_000 }
    const html = renderReportHtml(profitLossDoc('PT A', 'Januari 2026', { ...d, pph: { amount: 55_000, label: 'PPh Badan dgn fasilitas Ps. 31E UU PPh (11%)', notes: ['Catatan uji'] } }))
    for (const s of ['LAPORAN LABA RUGI', 'Periode: Januari 2026', 'Pendapatan Jasa', '2.000.000', '1.500.000', '500.000', '55.000', '445.000', 'Catatan uji', '(Dalam Rupiah)']) expect(html).toContain(s)
    const none = renderReportHtml(profitLossDoc('PT A', 'Jan', { ...d, pph: { amount: 0, label: null, notes: [] } }))
    expect(none).toContain('Skema PPh Badan belum diatur')
  })

  it('balance sheet: contra assets in brackets, totals, and the PPh netting note', () => {
    const html = renderReportHtml(balanceSheetDoc('PT A', '30 November 2026', {
      currentAssets: [row('1-1200', 'Bank', 500_000)], totalCurrentAssets: 500_000,
      nonCurrentAssets: [row('1-2100', 'Peralatan', 1_000_000), row('1-2900', 'Akumulasi Penyusutan', -200_000)], totalNonCurrentAssets: 800_000, totalAssets: 1_300_000,
      currentLiabilities: [row('', 'Utang PPh Badan (estimasi, setelah kredit pajak)', 100_000)], totalCurrentLiabilities: 100_000, nonCurrentLiabilities: [], totalNonCurrentLiabilities: 0, totalLiabilities: 100_000,
      equity: [{ code: '3-1000', name: 'Modal', amount: 1_200_000 }], totalEquity: 1_200_000, totalLiabilitiesEquity: 1_300_000,
      pph: { estimate: 150_000, creditsApplied: 50_000, payable: 100_000, label: 'x', notes: ['Peringatan 31E'] },
    }))
    for (const s of ['Per Tanggal: 30 November 2026', '(200.000)', 'TOTAL ASET', '1.300.000', 'TOTAL LIABILITAS DAN EKUITAS', 'Rp150.000 dikurangi kredit pajak', 'Rp50.000', 'Peringatan 31E']) expect(html).toContain(s)
  })

  it('trial balance groups by account type and totals; ledger summary reuses it under its own title', () => {
    const data = [{ code: '1-1000', name: 'Kas', debit: 700, credit: 0 }, { code: '2-1000', name: 'Utang', debit: 0, credit: 300 }, { code: '3-1000', name: 'Modal', debit: 0, credit: 400 }]
    const html = renderReportHtml(trialBalanceDoc('PT A', 'Jan', data))
    for (const s of ['ASET', 'KEWAJIBAN', 'EKUITAS', 'NERACA SALDO (TRIAL BALANCE)', 'Total Debit']) expect(html).toContain(s)
    expect(renderReportHtml(trialBalanceDoc('PT A', 'Jan', data, 'RINGKASAN BUKU BESAR'))).toContain('RINGKASAN BUKU BESAR')
  })

  it('cash flow, PPN and equity changes carry their figures and notes', () => {
    const cf = renderReportHtml(cashFlowDoc('PT A', 'Jan', { hasCashAccounts: false, netIncome: 10, otherActivities: -4, netChange: 6, openingBalance: 100, closingBalance: 106 }))
    expect(cf).toContain('SALDO KAS AKHIR PERIODE'); expect(cf).toContain('Belum ada akun yang ditandai sebagai Kas/Bank')
    const ppn = renderReportHtml(ppnDoc('PT A', 'Jan', { keluaran: [row('2-2000', 'PPN Keluaran', 1_100)], totalKeluaran: 1_100, masukan: [row('1-1500', 'PPN Masukan', 1_400)], totalMasukan: 1_400, kurangLebih: -300, hasAccountsTagged: true }))
    expect(ppn).toContain('PPN LEBIH BAYAR'); expect(ppn).toContain('300')
    const eq = renderReportHtml(equityChangesDoc('PT A', 'Jan', { openingRetained: 100, netIncome: 50, dividends: 0, closingRetained: 150, totalEquity: 400 }))
    expect(eq).toContain('Modal Disetor'); expect(eq).toContain('250')
  })

  it('aging is landscape, lists each document with its bucket, totals and the ledger tie-out', () => {
    const doc = agingDoc('PT A', '2026-11-30', {
      kind: 'AR', ledgerBalance: 700, difference: 0,
      rows: [{ kind: 'invoice', party: 'PT Sinar', entryNumber: 'JE-1', reference: 'INV-1', date: '2026-10-01', dueDate: '2026-10-31', daysPastDue: 30, amount: 700, open: 700, buckets: { current: 0, d1_30: 700, d31_60: 0, d61_90: 0, d90plus: 0 }, unapplied: 0 }],
      totals: { total: 700, current: 0, d1_30: 700, d31_60: 0, d61_90: 0, d90plus: 0, unapplied: 0 },
    })
    expect(doc.landscape).toBe(true)
    const html = renderReportHtml(doc)
    expect(html).toContain('size: A4 landscape')
    expect(renderReportHtml(trialBalanceDoc('PT A', 'Jan', []))).toContain('size: A4 portrait')
    for (const s of ['LAPORAN AGING PIUTANG USAHA', 'PT Sinar', 'INV-1', '1-30', 'Total Piutang Usaha', 'Saldo akun kontrol']) expect(html).toContain(s)
    expect(html).not.toContain('Sub-ledger tidak sama')
    expect(renderReportHtml(agingDoc('PT A', 'x', { kind: 'AP', rows: [], totals: { total: 0, current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, unapplied: 0 }, ledgerBalance: 5, difference: 5 }))).toContain('Sub-ledger tidak sama')
  })

  it('combine puts each extra statement on its own page', () => {
    const a = trialBalanceDoc('PT A', 'Jan', [], 'A'), b = equityChangesDoc('PT A', 'Jan', { openingRetained: 0, netIncome: 0, dividends: 0, closingRetained: 0, totalEquity: 0 })
    const html = renderReportHtml(combine([a, b]))
    expect(html).toContain('class="pagebreak"')
    expect(html).toContain('LAPORAN PERUBAHAN EKUITAS (MODAL) — Periode: Jan')
  })
})
