// The printable sales invoice as one self-contained HTML document (A4, inline CSS, no scripts). Pure, so it can be tested
// without Electron; electron/pdf.ts turns it into a PDF and the web edition shows it in the browser's print view.

export type InvoiceDoc = {
  company: { name: string; legal_name?: string | null; npwp?: string | null; address?: string | null; phone?: string | null; email?: string | null }
  customer: { name: string; npwp?: string | null; address?: string | null }
  number: string; date: string; due_date: string; notes?: string | null
  lines: { description: string; quantity: number; unit_price: number; subtotal: number; taxable: boolean }[]
  subtotal: number; tax_rate: number; tax_amount: number; total: number; settled: number; outstanding: number
}

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const money = (n: number) => 'Rp ' + n.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const qty = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 4 })
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return m >= 1 && m <= 12 ? `${d} ${MONTHS[m - 1]} ${y}` : iso
}

export function invoiceHtml(d: InvoiceDoc): string {
  const c = d.company
  const contact = [c.address, c.phone, c.email].filter(Boolean).map(esc).join(' · ')
  const rows = d.lines.map((l, i) => `
      <tr>
        <td class="n">${i + 1}</td>
        <td>${esc(l.description)}${l.taxable ? '' : ' <span class="muted">(tanpa PPN)</span>'}</td>
        <td class="r">${qty(l.quantity)}</td>
        <td class="r">${money(l.unit_price)}</td>
        <td class="r">${money(l.subtotal)}</td>
      </tr>`).join('')
  const ppnPct = Math.round(d.tax_rate * 10000) / 100
  const totals = [
    `<tr><td>Subtotal</td><td class="r">${money(d.subtotal)}</td></tr>`,
    d.tax_amount > 0 ? `<tr><td>PPN ${esc(ppnPct)}%</td><td class="r">${money(d.tax_amount)}</td></tr>` : '',
    `<tr class="total"><td>Total</td><td class="r">${money(d.total)}</td></tr>`,
    d.settled > 0 ? `<tr><td>Sudah dibayar</td><td class="r">${money(d.settled)}</td></tr>` : '',
    d.outstanding > 0.005 ? `<tr class="due"><td>Sisa tagihan</td><td class="r">${money(d.outstanding)}</td></tr>` : '',
  ].join('')
  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><title>Faktur ${esc(d.number)}</title>
<style>
  @page { size: A4 } /* margins come from the PDF engine (or the browser's print dialog) */
  * { box-sizing: border-box }
  body { font-family: Helvetica, Arial, sans-serif; color: #1f2933; font-size: 11px; margin: 0; padding: 0 }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1f2933; padding-bottom: 12px }
  h1 { font-size: 22px; letter-spacing: 2px; margin: 0 0 4px }
  .co { font-size: 14px; font-weight: 700 }
  .muted { color: #7b8794 }
  .meta { margin: 16px 0; display: flex; justify-content: space-between; gap: 24px }
  .meta table { border-collapse: collapse }
  .meta td { padding: 2px 10px 2px 0; vertical-align: top }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 8px }
  table.lines th { text-align: left; background: #f0f2f5; padding: 6px 8px; border-bottom: 1px solid #cbd2d9 }
  table.lines td { padding: 6px 8px; border-bottom: 1px solid #e4e7eb }
  .r { text-align: right } th.r { text-align: right } .n { width: 28px }
  .totals { margin-left: auto; margin-top: 12px; width: 300px; border-collapse: collapse }
  .totals td { padding: 4px 8px }
  .totals .total td { font-weight: 700; border-top: 1px solid #1f2933; font-size: 13px }
  .totals .due td { font-weight: 700; color: #b42318 }
  .notes { margin-top: 20px; padding: 10px; background: #f8f9fb; border-left: 3px solid #cbd2d9; white-space: pre-wrap }
</style></head>
<body>
  <div class="head">
    <div>
      <div class="co">${esc(c.legal_name || c.name)}</div>
      ${c.npwp ? `<div class="muted">NPWP ${esc(c.npwp)}</div>` : ''}
      ${contact ? `<div class="muted">${contact}</div>` : ''}
    </div>
    <div style="text-align:right"><h1>FAKTUR</h1><div>${esc(d.number)}</div></div>
  </div>
  <div class="meta">
    <div>
      <div class="muted">Kepada</div>
      <div class="co">${esc(d.customer.name)}</div>
      ${d.customer.npwp ? `<div>NPWP ${esc(d.customer.npwp)}</div>` : ''}
      ${d.customer.address ? `<div>${esc(d.customer.address)}</div>` : ''}
    </div>
    <table>
      <tr><td class="muted">Tanggal</td><td>${esc(day(d.date))}</td></tr>
      <tr><td class="muted">Jatuh Tempo</td><td>${esc(day(d.due_date))}</td></tr>
    </table>
  </div>
  <table class="lines">
    <thead><tr><th class="n">No</th><th>Uraian</th><th class="r">Jumlah</th><th class="r">Harga</th><th class="r">Subtotal</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <table class="totals"><tbody>${totals}</tbody></table>
  ${d.notes ? `<div class="notes"><div class="muted">Catatan</div>${esc(d.notes)}</div>` : ''}
</body></html>`
}
