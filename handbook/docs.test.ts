import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const DOCS = join(__dirname, 'docs')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(f => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.mdx?$/.test(f) ? [p] : []
  })
}
const DOC_FILES = files(DOCS)

// The first slice of the handbook; later chapters add their own files, these must exist.
const REQUIRED = [
  'mulai/dari-excel-ke-ledgr', 'mulai/data-dan-backup',
  'menyiapkan/perusahaan', 'menyiapkan/bagan-akun', 'menyiapkan/saldo-awal',
  'memindahkan-data/import-excel',
  'harian/jurnal', 'harian/jurnal-berulang', 'harian/piutang-utang', 'harian/rekonsiliasi-bank', 'harian/persediaan', 'harian/penjualan',
  'pajak/gambaran', 'pajak/pph-dipotong', 'pajak/spt-dan-coretax', 'pajak/penggajian-pph21',
  'akhir-periode/aset-tetap', 'akhir-periode/anggaran', 'akhir-periode/tutup-buku', 'akhir-periode/laporan', 'akhir-periode/kirim-laporan-email',
  'referensi/pengaturan', 'referensi/pertanyaan-umum', 'referensi/kamus-istilah',
]

describe('handbook docs', () => {
  it('file names are plain (no number prefixes), so a chapter\'s URL is its file path', () => {
    for (const f of DOC_FILES) expect(relative(DOCS, f), f).toMatch(/^([a-z0-9-]+\/)*[a-z0-9-]+\.mdx?$/)
  })

  it('every page has a title and a sidebar position', () => {
    for (const f of DOC_FILES) {
      const head = readFileSync(f, 'utf8').split(/^---\s*$/m)[1] ?? ''
      expect(head, relative(DOCS, f)).toMatch(/^title:\s*\S/m)
      expect(head, relative(DOCS, f)).toMatch(/^sidebar_position:\s*\d+/m)
    }
  })

  it('the first-slice chapters exist', () => {
    for (const r of REQUIRED) expect(existsSync(join(DOCS, `${r}.md`)) || existsSync(join(DOCS, `${r}.mdx`)), r).toBe(true)
  })

  it('every <Shot> names a screenshot that exists', () => {
    for (const f of DOC_FILES) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<Shot\s+name="([^"]+)"/g)) {
        expect(existsSync(join(__dirname, 'static/shots', `${m[1]}.png`)), `${relative(DOCS, f)}: ${m[1]}`).toBe(true)
        expect(existsSync(join(__dirname, 'static/shots', `${m[1]}.json`)), `${relative(DOCS, f)}: ${m[1]}.json`).toBe(true)
      }
    }
  })

  it('every relative markdown link points at a file that exists (chapters are .mdx or .md)', () => {
    for (const f of DOC_FILES) {
      for (const m of readFileSync(f, 'utf8').matchAll(/\]\((\.{1,2}\/[^)#\s]+\.mdx?)(?:#[^)]*)?\)/g)) {
        expect(existsSync(resolve(dirname(f), m[1])), `${relative(DOCS, f)}: ${m[1]}`).toBe(true)
      }
    }
  })

  it('every tax and payroll chapter carries the beta caution', () => {
    const taxDocs = DOC_FILES.filter(f => relative(DOCS, f).startsWith('pajak/'))
    expect(taxDocs.length).toBeGreaterThan(0)
    for (const f of taxDocs) {
      expect(readFileSync(f, 'utf8'), relative(DOCS, f)).toMatch(/:::caution[^\n]*\n[\s\S]*?beta[\s\S]*?:::/i)
    }
  })
})
