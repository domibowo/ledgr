import { describe, expect, it } from 'vitest'
import { handbookUrl, isValidHandbookPath } from './handbook'

describe('isValidHandbookPath', () => {
  it('accepts the root, chapter paths and an anchor', () => {
    for (const p of ['/', '/harian/jurnal', '/harian/jurnal#langkah-2', '/a-b/c1']) {
      expect(isValidHandbookPath(p), p).toBe(true)
    }
  })

  it('rejects anything that could leave the handbook or is not a plain path', () => {
    for (const p of ['', 'harian', '//evil.com', '/a//b', '/a/../b', 'https://x.id', '/a b', '\\\\x', '/A', '/a?x=1', 42, null, undefined]) {
      expect(isValidHandbookPath(p), String(p)).toBe(false)
    }
  })
})

describe('handbookUrl', () => {
  const origin = 'https://h.example'

  it('joins origin and path', () => {
    expect(handbookUrl('/harian/jurnal', 'id', origin)).toBe('https://h.example/harian/jurnal')
  })

  it('never produces a double slash, whether or not the origin ends with one', () => {
    expect(handbookUrl('/harian/jurnal', 'id', 'https://h.example/')).toBe('https://h.example/harian/jurnal')
    expect(handbookUrl('/', 'id', 'https://h.example/')).toBe('https://h.example/')
  })

  it('gives the Indonesian edition whatever the language (no English edition yet)', () => {
    expect(handbookUrl('/a', 'en', origin)).toBe(handbookUrl('/a', 'id', origin))
  })

  it('is null while the handbook has no address, and for an invalid path', () => {
    expect(handbookUrl('/a', 'id', '')).toBeNull()
    expect(handbookUrl('//evil.com', 'id', origin)).toBeNull()
    expect(handbookUrl('/a/../b', 'id', origin)).toBeNull()
  })
})
