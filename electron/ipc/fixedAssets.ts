import { ipcMain } from 'electron'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'
import { assertNotLocked } from './periods'

type Db = ReturnType<typeof getDb>

type Asset = {
  id: string; company_id: string; name: string; category: string | null
  asset_account_id: string; depreciation_account_id: string; accum_depr_account_id: string
  acquisition_date: string; acquisition_cost: number; salvage_value: number
  useful_life_months: number; is_active: number; created_at: string
}

function accumulatedDepreciation(db: Db, assetId: string): number {
  return (db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM depreciation_entries WHERE asset_id = ?')
    .get(assetId) as { total: number }).total
}

function monthlyAmount(asset: Asset): number {
  return (asset.acquisition_cost - asset.salvage_value) / asset.useful_life_months
}

export function registerFixedAssetHandlers() {
  const db = () => getDb()

  ipcMain.handle('fixed-assets:list', (_e, companyId: string) => {
    const assets = db().prepare('SELECT * FROM fixed_assets WHERE company_id = ? ORDER BY acquisition_date DESC').all(companyId) as Asset[]
    return assets.map(a => {
      const accumDepr = accumulatedDepreciation(db(), a.id)
      const depreciableBase = a.acquisition_cost - a.salvage_value
      return {
        ...a,
        monthlyDepreciation: monthlyAmount(a),
        accumulatedDepreciation: accumDepr,
        bookValue: a.acquisition_cost - accumDepr,
        fullyDepreciated: accumDepr >= depreciableBase - 0.01,
      }
    })
  })

  ipcMain.handle('fixed-assets:create', (_e, asset: Record<string, unknown>) => {
    const id = randomUUID()
    db().prepare(`
      INSERT INTO fixed_assets
        (id, company_id, name, category, asset_account_id, depreciation_account_id, accum_depr_account_id,
         acquisition_date, acquisition_cost, salvage_value, useful_life_months, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      id, asset.company_id, asset.name, asset.category ?? null,
      asset.asset_account_id, asset.depreciation_account_id, asset.accum_depr_account_id,
      asset.acquisition_date, Number(asset.acquisition_cost), Number(asset.salvage_value ?? 0),
      Number(asset.useful_life_months),
    )
    return { ok: true, id }
  })

  ipcMain.handle('fixed-assets:delete', (_e, id: string) => {
    const hasDepr = db().prepare('SELECT COUNT(*) as c FROM depreciation_entries WHERE asset_id = ?').get(id) as { c: number }
    if (hasDepr.c > 0) throw new Error('Aset ini sudah punya riwayat penyusutan dan tidak bisa dihapus. Nonaktifkan saja jika sudah tidak dipakai.')
    db().prepare('DELETE FROM fixed_assets WHERE id = ?').run(id)
    return { ok: true }
  })

  ipcMain.handle('fixed-assets:toggle-active', (_e, id: string, isActive: boolean) => {
    db().prepare('UPDATE fixed_assets SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id)
    return { ok: true }
  })

  // Generates one journal entry per eligible asset for the given period: debit
  // the depreciation expense account, credit accumulated depreciation. Skips
  // assets already depreciated for that period, not yet acquired, inactive, or
  // fully depreciated — and refuses entirely if the period is closed.
  ipcMain.handle('fixed-assets:generate-depreciation', (_e, companyId: string, month: number, year: number) => {
    const periodEnd = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
    assertNotLocked(db(), companyId, periodEnd, 'Penyusutan')

    const assets = db().prepare('SELECT * FROM fixed_assets WHERE company_id = ? AND is_active = 1').all(companyId) as Asset[]
    const generated: string[] = []
    const skipped: string[] = []

    for (const asset of assets) {
      if (asset.acquisition_date > periodEnd) { skipped.push(`${asset.name} (belum diperoleh)`); continue }

      const already = db().prepare('SELECT id FROM depreciation_entries WHERE asset_id = ? AND period_month = ? AND period_year = ?')
        .get(asset.id, month, year)
      if (already) { skipped.push(`${asset.name} (sudah dibuat bulan ini)`); continue }

      const accumDepr = accumulatedDepreciation(db(), asset.id)
      const depreciableBase = asset.acquisition_cost - asset.salvage_value
      if (accumDepr >= depreciableBase - 0.01) { skipped.push(`${asset.name} (sudah disusutkan penuh)`); continue }

      const amount = Math.min(monthlyAmount(asset), depreciableBase - accumDepr)
      const now = new Date().toISOString()
      const entryId = randomUUID()
      const entryNumber = `PENYST-${year}${String(month).padStart(2, '0')}-${asset.id.slice(0, 6)}`

      const tx = db().transaction(() => {
        db().prepare(`
          INSERT INTO journal_entries
            (id, company_id, period_id, entry_number, date, description, reference,
             entry_type, is_posted, posted_at, created_by, created_at, updated_at)
          VALUES (?, ?, NULL, ?, ?, ?, ?, 'ADJUSTMENT', 1, ?, NULL, ?, ?)
        `).run(entryId, companyId, entryNumber, periodEnd, `Penyusutan ${asset.name} — ${month}/${year}`, asset.name, now, now, now)

        db().prepare(`
          INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order)
          VALUES (?, ?, ?, 'DEBIT', ?, ?, 0)
        `).run(randomUUID(), entryId, asset.depreciation_account_id, amount, `Beban penyusutan ${asset.name}`)
        db().prepare(`
          INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order)
          VALUES (?, ?, ?, 'CREDIT', ?, ?, 1)
        `).run(randomUUID(), entryId, asset.accum_depr_account_id, amount, `Akumulasi penyusutan ${asset.name}`)

        db().prepare(`
          INSERT INTO depreciation_entries (id, asset_id, period_month, period_year, amount, journal_entry_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(randomUUID(), asset.id, month, year, amount, entryId)

        db().prepare(`
          INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
          VALUES (?, ?, 'journal_entry', ?, ?, 'CREATE', NULL, ?)
        `).run(randomUUID(), companyId, entryId, entryNumber, JSON.stringify({ source: 'fixed_asset_depreciation', asset: asset.name, amount }))
      })
      tx()
      generated.push(asset.name)
    }

    return { ok: true, generated, skipped }
  })
}
