import { ipcMain } from 'electron'
import { getDb } from '../db'
import { randomUUID } from 'node:crypto'
import { assertNotLocked } from './periods'
import { computeDisposal } from '../assetDisposal'

type Db = ReturnType<typeof getDb>

type Asset = {
  id: string; company_id: string; name: string; category: string | null
  asset_account_id: string; depreciation_account_id: string; accum_depr_account_id: string
  acquisition_date: string; acquisition_cost: number; salvage_value: number
  useful_life_months: number; is_active: number; created_at: string
  disposed_date: string | null; disposal_proceeds: number | null; disposal_book_value: number | null; disposal_journal_id: string | null
}

type DisposeInput = { date: string; proceeds: number; proceeds_account_id?: string | null; gain_loss_account_id?: string | null }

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
      const disposed = !!a.disposed_date
      const last = db().prepare('SELECT period_year AS year, period_month AS month FROM depreciation_entries WHERE asset_id = ? ORDER BY period_year DESC, period_month DESC LIMIT 1')
        .get(a.id) as { year: number; month: number } | undefined
      return {
        ...a,
        monthlyDepreciation: monthlyAmount(a),
        accumulatedDepreciation: accumDepr,
        bookValue: disposed ? 0 : a.acquisition_cost - accumDepr,
        fullyDepreciated: !disposed && accumDepr >= depreciableBase - 0.01,
        disposed,
        disposalGainLoss: disposed ? Math.round(((a.disposal_proceeds ?? 0) - (a.disposal_book_value ?? 0)) * 100) / 100 : null,
        disposalProceeds: disposed ? a.disposal_proceeds ?? 0 : null,
        lastDepreciation: last ?? null,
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
    const a = db().prepare('SELECT disposed_date FROM fixed_assets WHERE id = ?').get(id) as { disposed_date: string | null } | undefined
    if (a?.disposed_date) throw new Error('Aset ini sudah dilepas dan tidak bisa dihapus. Batalkan pelepasannya dulu jika keliru.')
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
      if (asset.disposed_date) { skipped.push(`${asset.name} (sudah dilepas)`); continue }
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

  // Disposing of an asset (sold or scrapped): one posted journal entry takes the asset and its accumulated depreciation
  // off the books and puts the difference to a gain/loss account. The asset is kept, marked as disposed, so the history
  // stays and the disposal can be cancelled. Book value comes from the depreciation recorded so far.
  ipcMain.handle('fixed-assets:dispose', (_e, id: string, input: DisposeInput) => {
    const asset = db().prepare('SELECT * FROM fixed_assets WHERE id = ?').get(id) as Asset | undefined
    if (!asset) throw new Error('Aset tidak ditemukan.')
    if (asset.disposed_date) throw new Error('Aset ini sudah dilepas.')

    const date = String(input?.date ?? '')
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
    if (!valid) throw new Error('Tanggal pelepasan tidak valid.')
    if (date < asset.acquisition_date) throw new Error('Tanggal pelepasan tidak boleh sebelum tanggal perolehan.')
    assertNotLocked(db(), asset.company_id, date, 'Pelepasan aset')

    // Depreciation booked for a month after the disposal would leave the asset depreciating once it is gone.
    const dispMonth = Number(date.slice(5, 7)); const dispYear = Number(date.slice(0, 4))
    const later = db().prepare('SELECT period_month AS m, period_year AS y FROM depreciation_entries WHERE asset_id = ? AND (period_year > ? OR (period_year = ? AND period_month > ?)) ORDER BY period_year DESC, period_month DESC LIMIT 1')
      .get(asset.id, dispYear, dispYear, dispMonth) as { m: number; y: number } | undefined
    if (later) throw new Error(`Penyusutan sudah dibuat sampai ${later.m}/${later.y}, setelah tanggal pelepasan. Pilih tanggal pelepasan di bulan itu atau sesudahnya, atau hapus jurnal penyusutan yang lebih baru lebih dulu.`)

    const proceedsIn = Number(input.proceeds ?? 0)
    const d = computeDisposal({ cost: asset.acquisition_cost, accumulated: accumulatedDepreciation(db(), asset.id), proceeds: proceedsIn })

    const accountOk = (accountId: string | null | undefined, types?: string[]) => {
      if (!accountId) return false
      const a = db().prepare('SELECT type, is_header, is_active FROM accounts WHERE id = ? AND company_id = ?').get(accountId, asset.company_id) as { type: string; is_header: number; is_active: number } | undefined
      return !!a && a.is_header === 0 && a.is_active === 1 && (!types || types.includes(a.type))
    }
    const accountFor = (role: string): string => {
      if (role === 'PROCEEDS') {
        if (!accountOk(input.proceeds_account_id)) throw new Error('Pilih akun penerimaan (kas, bank, atau piutang) untuk hasil pelepasan.')
        return input.proceeds_account_id as string
      }
      if (role === 'GAIN_LOSS') {
        if (!input.gain_loss_account_id) throw new Error('Pilih akun laba/rugi pelepasan aset: ada selisih antara hasil pelepasan dan nilai buku.')
        if (!accountOk(input.gain_loss_account_id, ['INCOME', 'EXPENSE'])) throw new Error('Akun laba/rugi pelepasan harus akun pendapatan atau beban yang aktif.')
        return input.gain_loss_account_id
      }
      return role === 'ACCUM' ? asset.accum_depr_account_id : asset.asset_account_id
    }
    const lines = d.lines.map(l => ({ ...l, account_id: accountFor(l.role) })) // refuses here, before anything is written

    const entryId = randomUUID()
    const entryNumber = `PELEPASAN-${date.replace(/-/g, '')}-${asset.id.slice(0, 6)}`
    const now = new Date().toISOString()
    const tx = db().transaction(() => {
      db().prepare(`
        INSERT INTO journal_entries
          (id, company_id, period_id, entry_number, date, description, reference,
           entry_type, is_posted, posted_at, created_by, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, 'ADJUSTMENT', 1, ?, NULL, ?, ?)
      `).run(entryId, asset.company_id, entryNumber, date, `Pelepasan aset ${asset.name}`, asset.name, now, now, now)
      const ins = db().prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)')
      const label: Record<string, string> = { PROCEEDS: 'Hasil pelepasan', ACCUM: 'Akumulasi penyusutan', ASSET: 'Harga perolehan', GAIN_LOSS: d.gainLoss >= 0 ? 'Laba pelepasan aset' : 'Rugi pelepasan aset' }
      lines.forEach((l, i) => ins.run(randomUUID(), entryId, l.account_id, l.type, l.amount, `${label[l.role]} ${asset.name}`, i))
      db().prepare('UPDATE fixed_assets SET disposed_date = ?, disposal_proceeds = ?, disposal_book_value = ?, disposal_journal_id = ? WHERE id = ?')
        .run(date, d.proceeds, d.bookValue, entryId, asset.id)
      db().prepare(`
        INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
        VALUES (?, ?, 'journal_entry', ?, ?, 'CREATE', NULL, ?)
      `).run(randomUUID(), asset.company_id, entryId, entryNumber, JSON.stringify({ source: 'fixed_asset_disposal', asset: asset.name, proceeds: d.proceeds, bookValue: d.bookValue, gainLoss: d.gainLoss }))
    })
    tx()
    return { ok: true, entry_id: entryId, entry_number: entryNumber, bookValue: d.bookValue, gainLoss: d.gainLoss }
  })

  // Undoes a disposal made by mistake: the journal entry is removed and the asset is live again.
  ipcMain.handle('fixed-assets:cancel-disposal', (_e, id: string) => {
    const asset = db().prepare('SELECT * FROM fixed_assets WHERE id = ?').get(id) as Asset | undefined
    if (!asset) throw new Error('Aset tidak ditemukan.')
    if (!asset.disposed_date) throw new Error('Aset ini belum dilepas.')
    assertNotLocked(db(), asset.company_id, asset.disposed_date, 'Pembatalan pelepasan aset')
    const entryId = asset.disposal_journal_id
    const entry = entryId ? db().prepare('SELECT entry_number FROM journal_entries WHERE id = ?').get(entryId) as { entry_number: string } | undefined : undefined
    const tx = db().transaction(() => {
      if (entryId) {
        db().prepare('DELETE FROM journal_lines WHERE entry_id = ?').run(entryId)
        db().prepare('DELETE FROM journal_entries WHERE id = ?').run(entryId)
        db().prepare(`
          INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after)
          VALUES (?, ?, 'journal_entry', ?, ?, 'DELETE', ?, NULL)
        `).run(randomUUID(), asset.company_id, entryId, entry?.entry_number ?? '', JSON.stringify({ source: 'fixed_asset_disposal_cancelled', asset: asset.name, disposed_date: asset.disposed_date }))
      }
      db().prepare('UPDATE fixed_assets SET disposed_date = NULL, disposal_proceeds = NULL, disposal_book_value = NULL, disposal_journal_id = NULL WHERE id = ?').run(asset.id)
    })
    tx()
    return { ok: true }
  })
}
