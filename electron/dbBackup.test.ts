import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { backupBeforeMigration } from './dbBackup'

let dir: string
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgr-dbbackup-')) })
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

describe('backupBeforeMigration', () => {
  it('copies the database byte for byte into a backups folder, named after the migration and the time', () => {
    const db = path.join(dir, 'ledgr.db')
    fs.writeFileSync(db, 'SQLite format 3\u0000 pretend database')
    const out = backupBeforeMigration(db, '022_something new', { now: new Date('2026-12-05T10:20:30.123Z') })!
    expect(out).toBe(path.join(dir, 'backups', 'ledgr-before-022_something_new-2026-12-05T10-20-30-123Z.db'))
    expect(fs.readFileSync(out, 'utf8')).toBe(fs.readFileSync(db, 'utf8'))
  })

  it('keeps only the newest copies', () => {
    const db = path.join(dir, 'ledgr.db')
    fs.writeFileSync(db, 'x')
    for (let i = 1; i <= 7; i++) backupBeforeMigration(db, `m${i}`, { keep: 3, now: new Date(`2026-12-0${i}T00:00:00Z`) })
    const left = fs.readdirSync(path.join(dir, 'backups')).sort()
    expect(left).toHaveLength(3)
    expect(left[0]).toContain('2026-12-05')
    expect(left[2]).toContain('2026-12-07')
  })

  it('does nothing when there is no database yet, and never touches other files in the folder', () => {
    expect(backupBeforeMigration(path.join(dir, 'missing.db'), 'm1')).toBeNull()
    expect(fs.existsSync(path.join(dir, 'backups'))).toBe(false)
    const db = path.join(dir, 'ledgr.db'); fs.writeFileSync(db, 'x')
    fs.mkdirSync(path.join(dir, 'backups')); fs.writeFileSync(path.join(dir, 'backups', 'ledgr-backup-manual.db'), 'mine')
    backupBeforeMigration(db, 'm1', { keep: 1 })
    expect(fs.existsSync(path.join(dir, 'backups', 'ledgr-backup-manual.db'))).toBe(true)
  })
})
