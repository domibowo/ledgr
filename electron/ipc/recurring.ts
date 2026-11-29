import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import { snapshotEntry, logAudit, assertBalanced, resolveLineParties } from './journal'
import { findLockingPeriod } from './periods'
import { addDays, isIsoDate } from '../subledger'
import {
  firstOccurrenceOnOrAfter, isValidSchedule, pendingOccurrences, type Frequency, type Schedule,
} from '../recurrence'

type Db = ReturnType<typeof getDb>

type TemplateRow = {
  id: string; company_id: string; name: string; description: string | null
  frequency: Frequency; interval_n: number; start_date: string; end_date: string | null
  auto_post: number; is_active: number
}
type LineRow = {
  id: string; template_id: string; account_id: string; type: 'DEBIT' | 'CREDIT'; amount: number
  description: string | null; sort_order: number; party_id: string | null
}

// A template's own backlog is bounded: a weekly template left alone for years must not
// silently flood the journal. The rest is offered again on the next run.
const MAX_PER_TEMPLATE = 36

const schedOf = (t: TemplateRow): Schedule => ({ frequency: t.frequency, interval: t.interval_n, startDate: t.start_date, endDate: t.end_date })

function handledDates(db: Db, templateId: string): Set<string> {
  return new Set((db.prepare('SELECT run_date FROM recurring_runs WHERE template_id = ?').all(templateId) as { run_date: string }[]).map(r => r.run_date))
}

// Pending occurrences split into those that can be generated now and those that sit in a
// closed period (they stay pending until the period is reopened).
function pendingFor(db: Db, t: TemplateRow, today: string) {
  const dates = pendingOccurrences(schedOf(t), handledDates(db, t.id), today)
  const ready: string[] = []
  const blocked: { date: string; period: string }[] = []
  for (const date of dates) {
    const locked = findLockingPeriod(db, t.company_id, date)
    if (locked) blocked.push({ date, period: locked.name }); else ready.push(date)
  }
  return { ready, blocked }
}

const needIso = (v: unknown, label: string) => {
  if (!isIsoDate(v)) throw new Error(`${label} tidak valid.`)
  return v as string
}

export function registerRecurringHandlers() {
  const db = () => getDb()

  ipcMain.handle('recurring:list', (_e, companyId: string, today: string) => {
    needIso(today, 'Tanggal')
    const templates = db().prepare('SELECT * FROM recurring_templates WHERE company_id = ? ORDER BY is_active DESC, name COLLATE NOCASE').all(companyId) as TemplateRow[]
    const lineStmt = db().prepare(`
      SELECT l.*, a.code AS account_code, a.name AS account_name, p.name AS party_name
      FROM recurring_template_lines l
      JOIN accounts a ON a.id = l.account_id
      LEFT JOIN parties p ON p.id = l.party_id
      WHERE l.template_id = ? ORDER BY l.sort_order
    `)
    return templates.map(t => {
      const lines = lineStmt.all(t.id) as (LineRow & { account_code: string; account_name: string; party_name: string | null })[]
      const handled = handledDates(db(), t.id)
      const { ready, blocked } = pendingFor(db(), t, today)
      const last = (db().prepare('SELECT MAX(run_date) AS d FROM recurring_runs WHERE template_id = ?').get(t.id) as { d: string | null }).d
      const pending = [...ready, ...blocked.map(b => b.date)].sort()
      return {
        ...t, lines,
        total: lines.filter(l => l.type === 'DEBIT').reduce((s, l) => s + l.amount, 0),
        pendingCount: ready.length, blockedCount: blocked.length,
        nextDate: pending[0] ?? firstOccurrenceOnOrAfter(schedOf(t), today),
        lastRunDate: last, runCount: handled.size,
      }
    })
  })

  // For the banner: how many journals could be created right now, and how many are held back
  // by a closed period.
  ipcMain.handle('recurring:summary', (_e, companyId: string, today: string) => {
    needIso(today, 'Tanggal')
    const templates = db().prepare('SELECT * FROM recurring_templates WHERE company_id = ? AND is_active = 1').all(companyId) as TemplateRow[]
    let ready = 0, blocked = 0
    for (const t of templates) { const p = pendingFor(db(), t, today); ready += p.ready.length; blocked += p.blocked.length }
    return { ready, blocked }
  })

  ipcMain.handle('recurring:upsert', (_e, tpl: Record<string, unknown>, lines: Record<string, unknown>[]) => {
    const companyId = String(tpl.company_id)
    const name = String(tpl.name ?? '').trim()
    if (!name) throw new Error('Nama jurnal berulang wajib diisi.')

    const schedule: Schedule = {
      frequency: String(tpl.frequency) as Frequency, interval: Number(tpl.interval_n),
      startDate: String(tpl.start_date), endDate: tpl.end_date ? String(tpl.end_date) : null,
    }
    if (!isValidSchedule(schedule)) {
      throw new Error('Jadwal tidak valid: periksa frekuensi, interval (1–60), tanggal mulai, dan tanggal berakhir (tidak boleh sebelum tanggal mulai).')
    }

    if (!Array.isArray(lines) || lines.length < 2) throw new Error('Jurnal berulang minimal memiliki dua baris (debit dan kredit).')
    assertBalanced(lines as { type: string; amount: unknown }[], name)

    const accStmt = db().prepare('SELECT id, code, is_active, is_header FROM accounts WHERE id = ? AND company_id = ?')
    for (const l of lines) {
      const a = accStmt.get(String(l.account_id), companyId) as { code: string; is_active: number; is_header: number } | undefined
      if (!a) throw new Error('Salah satu akun tidak ditemukan di perusahaan ini.')
      if (a.is_active === 0 || a.is_header === 1) throw new Error(`Akun ${a.code} tidak aktif atau merupakan akun induk, tidak bisa dipakai.`)
    }
    // Party only on receivable/payable control accounts, and only a party of this company.
    const resolved = resolveLineParties(db(), companyId, lines)

    const id = String(tpl.id || randomUUID())
    const existing = db().prepare('SELECT * FROM recurring_templates WHERE id = ?').get(id) as TemplateRow | undefined
    if (existing && existing.company_id !== companyId) throw new Error('Template berasal dari perusahaan lain.')
    if (existing) {
      const runs = (db().prepare('SELECT COUNT(*) AS c FROM recurring_runs WHERE template_id = ?').get(id) as { c: number }).c
      const changed = existing.frequency !== schedule.frequency || existing.interval_n !== schedule.interval || existing.start_date !== schedule.startDate
      // Moving the anchor of a schedule that has already produced entries would turn old
      // occurrences into surprise catch-up journals.
      if (runs > 0 && changed) {
        throw new Error('Jadwal tidak bisa diubah setelah ada jurnal yang dibuat dari template ini. Nonaktifkan template ini dan buat yang baru.')
      }
    }

    const now = new Date().toISOString()
    const row = {
      id, company_id: companyId, name, description: String(tpl.description ?? '').trim() || null,
      frequency: schedule.frequency, interval_n: schedule.interval, start_date: schedule.startDate, end_date: schedule.endDate,
      auto_post: tpl.auto_post ? 1 : 0, is_active: tpl.is_active === 0 ? 0 : 1, now,
    }
    const save = db().transaction(() => {
      if (existing) {
        db().prepare(`
          UPDATE recurring_templates SET name=@name, description=@description, frequency=@frequency, interval_n=@interval_n,
            start_date=@start_date, end_date=@end_date, auto_post=@auto_post, is_active=@is_active, updated_at=@now WHERE id=@id
        `).run(row)
        db().prepare('DELETE FROM recurring_template_lines WHERE template_id = ?').run(id)
      } else {
        db().prepare(`
          INSERT INTO recurring_templates (id, company_id, name, description, frequency, interval_n, start_date, end_date, auto_post, is_active, created_at, updated_at)
          VALUES (@id, @company_id, @name, @description, @frequency, @interval_n, @start_date, @end_date, @auto_post, @is_active, @now, @now)
        `).run(row)
      }
      const ins = db().prepare(`
        INSERT INTO recurring_template_lines (id, template_id, account_id, type, amount, description, sort_order, party_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      resolved.forEach((l, i) => ins.run(randomUUID(), id, String(l.account_id), String(l.type), Number(l.amount), String(l.description ?? '').trim() || null, i, (l.party_id as string | null) ?? null))
    })
    save()
    return { ok: true, id }
  })

  ipcMain.handle('recurring:set-active', (_e, id: string, active: boolean) => {
    db().prepare('UPDATE recurring_templates SET is_active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, new Date().toISOString(), id)
    return { ok: true }
  })

  // Journals already generated stay (they are real entries); only the template and its run
  // history go.
  ipcMain.handle('recurring:delete', (_e, id: string) => {
    db().prepare('DELETE FROM recurring_templates WHERE id = ?').run(id)
    return { ok: true }
  })

  ipcMain.handle('recurring:generate', (_e, companyId: string, today: string, templateId?: string | null) => {
    needIso(today, 'Tanggal')
    const templates = db().prepare(`
      SELECT * FROM recurring_templates WHERE company_id = ? AND is_active = 1 ${templateId ? 'AND id = ?' : ''} ORDER BY name COLLATE NOCASE
    `).all(companyId, ...(templateId ? [templateId] : [])) as TemplateRow[]

    const created: { template: string; date: string; entryNumber: string; posted: boolean }[] = []
    const blocked: { template: string; date: string; period: string }[] = []
    const failed: { template: string; date: string; reason: string }[] = []
    let truncated = false

    const lineStmt = db().prepare('SELECT * FROM recurring_template_lines WHERE template_id = ? ORDER BY sort_order')
    const accStmt = db().prepare('SELECT code, is_active, is_header FROM accounts WHERE id = ? AND company_id = ?')
    const termsStmt = db().prepare('SELECT payment_terms_days FROM parties WHERE id = ?')
    const numberTaken = db().prepare('SELECT 1 FROM journal_entries WHERE company_id = ? AND entry_number = ?')

    for (const t of templates) {
      const { ready, blocked: lockedDates } = pendingFor(db(), t, today)
      for (const b of lockedDates) blocked.push({ template: t.name, date: b.date, period: b.period })
      if (ready.length > MAX_PER_TEMPLATE) truncated = true
      const tplLines = lineStmt.all(t.id) as LineRow[]

      for (const date of ready.slice(0, MAX_PER_TEMPLATE)) {
        try {
          const entryNumber = `BRL-${date.replace(/-/g, '')}-${t.id.slice(0, 6)}`
          if (numberTaken.get(companyId, entryNumber)) throw new Error(`Nomor jurnal ${entryNumber} sudah dipakai.`)
          for (const l of tplLines) {
            const a = accStmt.get(l.account_id, companyId) as { code: string; is_active: number; is_header: number } | undefined
            if (!a || a.is_active === 0 || a.is_header === 1) throw new Error(`Akun ${a?.code ?? '(dihapus)'} sudah tidak aktif. Ubah template-nya.`)
          }
          // Re-validate parties against today's chart: an account may have lost its control tag.
          const lines = resolveLineParties(db(), companyId, tplLines.map(l => ({ ...l, due_date: null })))

          const entryId = randomUUID()
          const now = new Date().toISOString()
          const run = db().transaction(() => {
            db().prepare(`
              INSERT INTO journal_entries
                (id, company_id, period_id, entry_number, date, description, reference, entry_type, is_posted, posted_at, created_by, created_at, updated_at)
              VALUES (?, ?, NULL, ?, ?, ?, NULL, 'RECURRING', 0, NULL, NULL, ?, ?)
            `).run(entryId, companyId, entryNumber, date, t.description?.trim() || t.name, now, now)
            const ins = db().prepare(`
              INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
            lines.forEach((l, i) => {
              const partyId = (l.party_id as string | null) ?? null
              const terms = partyId ? (termsStmt.get(partyId) as { payment_terms_days: number } | undefined)?.payment_terms_days : undefined
              ins.run(randomUUID(), entryId, String(l.account_id), String(l.type), Number(l.amount), (l.description as string | null) ?? null, i, partyId, terms !== undefined ? addDays(date, terms) : null)
            })
            db().prepare('INSERT INTO recurring_runs (id, template_id, run_date, entry_id) VALUES (?, ?, ?, ?)').run(randomUUID(), t.id, date, entryId)
            logAudit(db(), { companyId, entityId: entryId, entryNumber, action: 'CREATE', before: null, after: snapshotEntry(db(), entryId) })
            if (t.auto_post) {
              const before = snapshotEntry(db(), entryId)
              db().prepare('UPDATE journal_entries SET is_posted = 1, posted_at = ?, updated_at = ? WHERE id = ?').run(now, now, entryId)
              logAudit(db(), { companyId, entityId: entryId, entryNumber, action: 'POST', before, after: snapshotEntry(db(), entryId) })
            }
          })
          run()
          created.push({ template: t.name, date, entryNumber, posted: !!t.auto_post })
        } catch (err) {
          failed.push({ template: t.name, date, reason: err instanceof Error ? err.message : String(err) })
        }
      }
    }
    return { ok: true, created, blocked, failed, truncated }
  })
}
