import { ipcMain } from 'electron'
import { getDb } from '../db'
import { seedDemoCompany } from '../demoData'

export function registerDemoHandlers() {
  // Adds ONE new, clearly named company (it never touches existing companies) and returns its
  // id. Deleting it from the Companies page removes everything it created.
  ipcMain.handle('demo:seed', () => {
    const db = getDb()
    return { ok: true, ...db.transaction(() => seedDemoCompany(db))() }
  })
}
