import { describe, expect, it } from 'vitest'
import { invoiceHtml, type InvoiceDoc } from './invoiceHtml'

const sample = (): InvoiceDoc => ({
  company: { name: 'PT Contoh Maju', legal_name: 'PT Contoh Maju Tbk', npwp: '01.234.567.8-901.000', address: 'Jl. Merdeka 1, Jakarta', phone: '021-555', email: 'ar@contoh.id' },
  customer: { name: 'CV Pelanggan Setia', npwp: null, address: 'Jl. Pelanggan 2' },
  number: 'FP-2027-0001', date: '2027-07-01', due_date: '2027-07-15', notes: 'Transfer ke BCA 123',
  lines: [{ description: 'Jasa konsultasi', quantity: 10, unit_price: 100_000, subtotal: 1_000_000, taxable: true }],
  subtotal: 1_000_000, tax_rate: 0.11, tax_amount: 110_000, total: 1_110_000, settled: 0, outstanding: 1_110_000,
})

describe('invoiceHtml', () => {
  it('is a complete A4 document with the number, parties, lines and the formatted total', () => {
    const html = invoiceHtml(sample())
    expect(html).toContain('<html')
    expect(html).toMatch(/@page\s*{[^}]*A4/)
    for (const t of ['FP-2027-0001', 'PT Contoh Maju', 'CV Pelanggan Setia', 'Jasa konsultasi', '1.110.000', 'Transfer ke BCA 123']) expect(html).toContain(t)
    expect(html).toContain('PPN 11%')
  })

  it('escapes every text value', () => {
    const d = sample()
    d.company.name = 'A & B <script>alert(1)</script>'
    d.company.legal_name = null // the letterhead prefers the legal name when there is one
    d.customer.name = '<b>x</b>'
    d.lines[0].description = '<img src=x onerror=1>'
    d.notes = '"quoted" & <i>'
    const html = invoiceHtml(d)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>x</b>')
    expect(html).toContain('A &amp; B &lt;script&gt;')
  })

  it('omits the PPN row when there is no tax, and shows the remaining amount only while something is owed', () => {
    const none = sample(); none.tax_rate = 0; none.tax_amount = 0; none.total = 1_000_000; none.outstanding = 1_000_000
    expect(invoiceHtml(none)).not.toContain('PPN')
    expect(invoiceHtml(sample())).toContain('Sisa tagihan')
    const paid = sample(); paid.settled = 1_110_000; paid.outstanding = 0
    const html = invoiceHtml(paid)
    expect(html).not.toContain('Sisa tagihan')
    expect(html).toContain('Sudah dibayar')
  })

  it('leaves the page margin to the PDF engine instead of printing edge to edge', () => {
    expect(invoiceHtml(sample())).not.toMatch(/@page[^}]*margin\s*:\s*0/)
  })
})
