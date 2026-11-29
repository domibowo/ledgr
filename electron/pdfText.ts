// Extracts the text layer of a PDF as an array of visual lines (top → bottom,
// left → right). Everything runs locally in the main process — nothing is uploaded.
//
// pdfjs gives us individual text fragments with coordinates. Tables and
// label/value pairs only make sense when fragments that share a baseline are
// stitched back into one line, so that is what we do here.

import type { TextItem } from 'pdfjs-dist/types/src/display/api'

export class PdfReadError extends Error {
  constructor(public code: 'password' | 'invalid', message: string) {
    super(message)
  }
}

export interface ExtractedPdf {
  pageCount: number
  pagesRead: number
  lines: string[]
}

interface Frag {
  str: string
  x: number
  y: number
  width: number
  height: number
}

function linesFromFragments(frags: Frag[]): string[] {
  const sorted = [...frags].sort((a, b) => b.y - a.y || a.x - b.x)
  const rows: Frag[][] = []
  for (const f of sorted) {
    const row = rows[rows.length - 1]
    const tolerance = Math.max(2, f.height * 0.4)
    if (row && Math.abs(row[0].y - f.y) <= tolerance) row.push(f)
    else rows.push([f])
  }

  return rows.map(row => {
    row.sort((a, b) => a.x - b.x)
    let line = ''
    let prevEnd: number | null = null
    for (const f of row) {
      if (prevEnd !== null) {
        const gap = f.x - prevEnd
        if (gap > 6) line += '   '
        else if (gap > 0.5 && !line.endsWith(' ') && !f.str.startsWith(' ')) line += ' '
      }
      line += f.str
      prevEnd = f.x + f.width
    }
    return line.replace(/\s+$/, '')
  })
}

const MAX_PAGES = 20

export async function extractPdfText(data: Uint8Array): Promise<ExtractedPdf> {
  // Loaded lazily (and kept external to the bundle): ~MBs of parser code that most
  // sessions never touch.
  const mod = await import('pdfjs-dist/legacy/build/pdf.js')
  const pdfjs = (mod as unknown as { default?: typeof mod }).default ?? mod

  let doc
  try {
    doc = await pdfjs.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    }).promise
  } catch (err) {
    const name = (err as { name?: string })?.name
    if (name === 'PasswordException') throw new PdfReadError('password', 'PDF dilindungi password.')
    throw new PdfReadError('invalid', 'File PDF tidak dapat dibaca.')
  }

  const pageCount = doc.numPages // read before destroy() clears the document
  const pagesRead = Math.min(pageCount, MAX_PAGES)
  const lines: string[] = []
  try {
    for (let p = 1; p <= pagesRead; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      const frags: Frag[] = []
      for (const item of content.items) {
        const it = item as TextItem
        if (typeof it.str !== 'string' || it.str.trim() === '') continue
        frags.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width,
          height: it.height,
        })
      }
      lines.push(...linesFromFragments(frags))
    }
  } finally {
    await doc.destroy()
  }

  return { pageCount, pagesRead, lines }
}
