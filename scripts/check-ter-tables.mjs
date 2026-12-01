// Cross-checks the TER tables in electron/pph21.ts against the formulas inside DJP's own "BPMP Excel to XML"
// workbook, which encode all three categories (A, B, C). The tables in the app were read from the scanned
// PP 58/2023; this proves they agree with the workbook DJP publishes for filing, at every band edge.
//
//   BPMP_TEMPLATE="/path/BPMP Excel to XML v.3.xlsx" yarn verify:ter
import fs from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'
import JSZip from 'jszip'

const file = process.env.BPMP_TEMPLATE ?? process.argv[2]
if (!file) { console.error('Set BPMP_TEMPLATE (or pass the path) to DJP\'s "BPMP Excel to XML" workbook.'); process.exit(2) }

const bundled = await build({ entryPoints: [path.resolve('electron/pph21.ts')], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error' })
const { terRate } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

const zip = await JSZip.loadAsync(fs.readFileSync(file))
const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
const formulaOf = (col) => {
  const cell = sheet.match(new RegExp(`<c r="${col}5"[^>]*>(.*?)</c>`, 's'))
  const f = cell?.[1].match(/<f[^>]*>(.*?)<\/f>/s)
  if (!f) throw new Error(`Formula of ${col}5 not found: this is not the BPMP workbook this check was written for.`)
  return f[1].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
}

let failed = 0
for (const [col, cat] of [['P', 'A'], ['Q', 'B'], ['R', 'C']]) {
  const f = formulaOf(col)
  const first = f.match(/^IF\(K5<=(\d+),([\d.]+),/)
  const bands = [[Number(first[1]), Number(first[2])]]
  for (const m of f.matchAll(/IF\(AND\(K5>\d+,K5<=(\d+)\),([\d.]+),/g)) bands.push([Number(m[1]), Number(m[2])])
  bands.push([Infinity, Number(f.match(/,([\d.]+)\)+\s*$/)[1])])
  const bad = []
  let prev = 0
  for (const [upTo, rate] of bands) {
    const points = upTo === Infinity ? [prev + 1, prev + 1e9] : [prev + 1, Math.floor((prev + upTo) / 2), upTo]
    for (const g of points) if (terRate(cat, g) !== rate) bad.push({ gross: g, djp: rate, app: terRate(cat, g) })
    if (upTo !== Infinity) prev = upTo
  }
  console.log(`${bad.length === 0 ? 'PASS' : 'FAIL'}  category ${cat}: ${bands.length} bands in DJP's workbook, ${bad.length} differ from electron/pph21.ts`, bad.slice(0, 3))
  failed += bad.length ? 1 : 0
}
process.exit(failed ? 1 : 0)
