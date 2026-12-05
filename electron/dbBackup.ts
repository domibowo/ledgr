import fs from 'node:fs'
import path from 'node:path'

/**
 * Copies the database file aside before pending migrations change its structure, so a user who upgrades can always
 * go back. The copies live next to the database (`backups/ledgr-before-<migration>-<time>.db`) and only the newest
 * `keep` are kept. Returns the path of the copy, or null when there was nothing to copy.
 *
 * The caller checkpoints the WAL first so the single file is complete.
 */
export function backupBeforeMigration(dbPath: string, label: string, opts: { keep?: number; now?: Date } = {}): string | null {
  if (!fs.existsSync(dbPath)) return null
  const keep = opts.keep ?? 5
  const dir = path.join(path.dirname(dbPath), 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = (opts.now ?? new Date()).toISOString().replace(/[:.]/g, '-')
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_')
  const target = path.join(dir, `ledgr-before-${safeLabel}-${stamp}.db`)
  fs.copyFileSync(dbPath, target)

  const mine = fs.readdirSync(dir).filter(f => /^ledgr-before-.*\.db$/.test(f)).sort()
  for (const old of mine.slice(0, Math.max(0, mine.length - keep))) fs.unlinkSync(path.join(dir, old))
  return target
}
