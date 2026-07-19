import { ipcMain } from 'electron'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'

type Db = ReturnType<typeof getDb>

// Locks are date-range based rather than tied to journal_entries.period_id —
// entries never actually got a period_id assigned anywhere in the app, so
// checking "does this entry's date fall inside a closed period" is both
// simpler and matches how period closing works in practice.
export function findLockingPeriod(db: Db, companyId: string, date: string): { id: string; name: string } | null {
  return db.prepare(`
    SELECT id, name FROM periods
    WHERE company_id = ? AND is_closed = 1 AND ? BETWEEN start_date AND end_date
    LIMIT 1
  `).get(companyId, date) as { id: string; name: string } | null
}

export function assertNotLocked(db: Db, companyId: string, date: string, label: string) {
  const locked = findLockingPeriod(db, companyId, date)
  if (locked) {
    throw new Error(`${label} berada di periode "${locked.name}" yang sudah ditutup. Buka kembali periode tersebut jika perlu koreksi.`)
  }
}

export function registerPeriodHandlers() {
  const db = () => getDb()

  ipcMain.handle('periods:list', (_e, companyId: string) => {
    return db().prepare('SELECT * FROM periods WHERE company_id = ? ORDER BY start_date DESC').all(companyId)
  })

  ipcMain.handle('periods:create', (_e, period: { company_id: string; name: string; start_date: string; end_date: string }) => {
    if (period.end_date < period.start_date) {
      throw new Error('Tanggal akhir tidak boleh sebelum tanggal mulai.')
    }
    const overlap = db().prepare(`
      SELECT id FROM periods
      WHERE company_id = ? AND NOT (end_date < ? OR start_date > ?)
    `).get(period.company_id, period.start_date, period.end_date)
    if (overlap) {
      throw new Error('Rentang tanggal periode ini tumpang tindih dengan periode yang sudah ada.')
    }

    const id = randomUUID()
    db().prepare(`
      INSERT INTO periods (id, company_id, name, start_date, end_date, is_closed)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(id, period.company_id, period.name, period.start_date, period.end_date)
    return { ok: true, id }
  })

  ipcMain.handle('periods:delete', (_e, id: string) => {
    const period = db().prepare('SELECT * FROM periods WHERE id = ?').get(id) as { is_closed: number } | undefined
    if (!period) return { ok: true }
    if (period.is_closed) throw new Error('Periode yang sudah ditutup tidak bisa dihapus. Buka kembali terlebih dahulu.')
    db().prepare('DELETE FROM periods WHERE id = ?').run(id)
    return { ok: true }
  })

  ipcMain.handle('periods:close', (_e, id: string) => {
    const period = db().prepare('SELECT * FROM periods WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!period) throw new Error('Periode tidak ditemukan.')
    if (period.is_closed) throw new Error('Periode sudah ditutup.')

    const now = new Date().toISOString()
    db().prepare('UPDATE periods SET is_closed = 1, closed_at = ? WHERE id = ?').run(now, id)
    db().prepare(`
      INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
      VALUES (?, ?, 'period', ?, ?, 'POST', ?, ?)
    `).run(
      randomUUID(), String(period.company_id), id, String(period.name),
      JSON.stringify({ ...period, is_closed: 0 }), JSON.stringify({ ...period, is_closed: 1, closed_at: now }),
    )
    return { ok: true }
  })

  ipcMain.handle('periods:reopen', (_e, id: string) => {
    const period = db().prepare('SELECT * FROM periods WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!period) throw new Error('Periode tidak ditemukan.')
    if (!period.is_closed) throw new Error('Periode belum ditutup.')

    db().prepare('UPDATE periods SET is_closed = 0, closed_at = NULL WHERE id = ?').run(id)
    db().prepare(`
      INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
      VALUES (?, ?, 'period', ?, ?, 'UNPOST', ?, ?)
    `).run(
      randomUUID(), String(period.company_id), id, String(period.name),
      JSON.stringify(period), JSON.stringify({ ...period, is_closed: 0, closed_at: null }),
    )
    return { ok: true }
  })
}
