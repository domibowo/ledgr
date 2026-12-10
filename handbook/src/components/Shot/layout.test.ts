import { describe, expect, it } from 'vitest'
import { placeMarks, type Box } from './layout'

const boxes: Record<string, Box> = {
  baru: { x: 80, y: 5, w: 10, h: 4 },
  cari: { x: 10, y: 5, w: 30, h: 4 },
  lain: { x: 0, y: 50, w: 5, h: 5 },
}

describe('placeMarks', () => {
  it('numbers the marks in the order of the labels, not of the boxes', () => {
    const marks = placeMarks(boxes, { cari: 'Cari entri', baru: 'Buat jurnal baru' })
    expect(marks.map(m => [m.n, m.key, m.label])).toEqual([
      [1, 'cari', 'Cari entri'],
      [2, 'baru', 'Buat jurnal baru'],
    ])
    expect(marks[0].box).toEqual(boxes.cari)
  })

  it('ignores a measured box that has no label', () => {
    expect(placeMarks(boxes, { baru: 'Buat jurnal baru' }).map(m => m.key)).toEqual(['baru'])
  })

  it('fails, naming the key, when a label has no measured box', () => {
    expect(() => placeMarks(boxes, { baru: 'a', hilang: 'b' })).toThrow(/hilang/)
  })

  it('gives nothing for no labels', () => {
    expect(placeMarks(boxes, {})).toEqual([])
  })
})
