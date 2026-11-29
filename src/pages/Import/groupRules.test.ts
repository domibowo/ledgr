import { describe, expect, it } from 'vitest'
import { applyGroupRules, entryGroupKey, SIBLING_ISSUE, UNBALANCED_ISSUE } from './groupRules'

type S = 'new' | 'duplicate' | 'near' | 'warn'
const row = (entry_number: string, debit: number, credit: number, extra: Partial<{ sourceFile: string; date: string; description: string }> = {}) =>
  ({ entry_number, date: '2025-02-10', description: 'd', debit, credit, ...extra })
const res = (r: ReturnType<typeof row>, state: S = 'new', issues: string[] = []) => ({ row: r, state, issues })

describe('applyGroupRules', () => {
  it('leaves a clean, balanced entry alone (same objects)', () => {
    const input = [res(row('J1', 100, 0)), res(row('J1', 0, 100))]
    const out = applyGroupRules(input)
    expect(out[0]).toBe(input[0]); expect(out[1]).toBe(input[1])
  })

  it('a bad row takes its whole entry with it, with the reason; other entries continue', () => {
    const out = applyGroupRules([
      res(row('J1', 100, 0), 'warn', ['Akun tidak ditemukan di Bagan Akun']),
      res(row('J1', 0, 100)),
      res(row('J2', 50, 0)), res(row('J2', 0, 50)),
    ])
    expect(out.map(r => r.state)).toEqual(['warn', 'warn', 'new', 'new'])
    expect(out[0].issues).toEqual(['Akun tidak ditemukan di Bagan Akun']) // its own reason is kept
    expect(out[1].issues).toEqual([SIBLING_ISSUE])
  })

  it('flags an entry whose debit and credit do not match', () => {
    const out = applyGroupRules([res(row('J1', 100, 0)), res(row('J1', 0, 90))])
    expect(out.map(r => r.state)).toEqual(['warn', 'warn'])
    expect(out.every(r => r.issues[0] === UNBALANCED_ISSUE)).toBe(true)
  })

  it('tolerates sub-cent rounding', () => {
    expect(applyGroupRules([res(row('J1', 100.004, 0)), res(row('J1', 0, 100))]).every(r => r.state === 'new')).toBe(true)
  })

  it('undoes the skip once the cause is fixed (user edits the cell)', () => {
    const broken = applyGroupRules([res(row('J1', 100, 0), 'warn', ['Akun tidak ditemukan di Bagan Akun']), res(row('J1', 0, 100))])
    // the user fixes row 0: it now has no issues of its own
    broken[0] = { ...broken[0], state: 'new', issues: [] }
    const fixed = applyGroupRules(broken)
    expect(fixed.map(r => r.state)).toEqual(['new', 'new'])
    expect(fixed.map(r => r.issues)).toEqual([[], []])
  })

  it('undoes an UNBALANCED skip once the amounts agree', () => {
    const bad = applyGroupRules([res(row('J1', 100, 0)), res(row('J1', 0, 90))])
    bad[1] = { ...bad[1], row: row('J1', 0, 100) }
    expect(applyGroupRules(bad).map(r => r.state)).toEqual(['new', 'new'])
  })

  it('a warn row with no issues at all is not stuck as a warning', () => {
    expect(applyGroupRules([res(row('J1', 100, 0), 'warn', []), res(row('J1', 0, 100))]).map(r => r.state)).toEqual(['new', 'new'])
  })

  it('rows with the same entry number in different files are different entries', () => {
    const out = applyGroupRules([
      res(row('J1', 100, 0, { sourceFile: 'a.xlsx' }), 'warn', ['x']), res(row('J1', 0, 100, { sourceFile: 'a.xlsx' })),
      res(row('J1', 30, 0, { sourceFile: 'b.xlsx' })), res(row('J1', 0, 30, { sourceFile: 'b.xlsx' })),
    ])
    expect(out.map(r => r.state)).toEqual(['warn', 'warn', 'new', 'new'])
  })

  it('without an entry number, date + description form the entry', () => {
    const a = (d: number, c: number, desc: string) => res(row('', d, c, { description: desc }))
    const out = applyGroupRules([a(10, 0, 'X'), a(0, 10, 'X'), a(5, 0, 'Y'), a(0, 4, 'Y')])
    expect(out.map(r => r.state)).toEqual(['new', 'new', 'warn', 'warn'])
  })

  it('leaves duplicates and near-duplicates as they are', () => {
    const out = applyGroupRules([res(row('J1', 100, 0), 'duplicate'), res(row('J1', 0, 100), 'duplicate'), res(row('J2', 10, 0), 'near')])
    expect(out.map(r => r.state)).toEqual(['duplicate', 'duplicate', 'near'])
  })

  it('skipped rows (near) do not count towards the balance of the rest', () => {
    const out = applyGroupRules([res(row('J1', 100, 0)), res(row('J1', 0, 100), 'near')])
    expect(out[0].state).toBe('warn') // only the debit would be imported → one-sided
    expect(out[0].issues).toEqual([UNBALANCED_ISSUE])
  })

  it('is idempotent', () => {
    const once = applyGroupRules([res(row('J1', 100, 0), 'warn', ['x']), res(row('J1', 0, 100)), res(row('J2', 1, 0)), res(row('J2', 0, 2))])
    expect(applyGroupRules(once)).toEqual(once)
  })

  it('entryGroupKey matches the importer grouping', () => {
    expect(entryGroupKey(row('J1', 0, 0, { sourceFile: 'f' }))).toBe('f||J1')
    expect(entryGroupKey({ entry_number: '', date: '2025-01-01', description: 'abc', debit: 0, credit: 0 })).toBe('||2025-01-01__abc')
  })
})
