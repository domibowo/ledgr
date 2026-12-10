import { describe, expect, it } from 'vitest'
import { assertAllFound, toPercentBox } from './boxes'

describe('toPercentBox', () => {
  it('turns a pixel rectangle into percent of the viewport', () => {
    expect(toPercentBox({ x: 144, y: 90, width: 288, height: 45 }, { width: 1440, height: 900 })).toEqual({ x: 10, y: 10, w: 20, h: 5 })
  })

  it('rounds to two decimals', () => {
    expect(toPercentBox({ x: 1, y: 1, width: 1, height: 1 }, { width: 3, height: 3 })).toEqual({ x: 33.33, y: 33.33, w: 33.33, h: 33.33 })
  })
})

describe('assertAllFound', () => {
  it('names the spec and the missing key', () => {
    expect(() => assertAllFound('jurnal-daftar', { a: {}, b: null })).toThrow(/jurnal-daftar.*\bb\b/)
  })

  it('names every missing key', () => {
    expect(() => assertAllFound('x', { a: null, b: null, c: {} })).toThrow(/a, b/)
  })

  it('passes when everything was found', () => {
    expect(() => assertAllFound('x', { a: {}, b: { w: 1 } })).not.toThrow()
  })
})
