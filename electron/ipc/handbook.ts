import { ipcMain, shell } from 'electron'
import { HANDBOOK_ORIGIN, handbookUrl } from '../handbook'

/**
 * Opens a handbook chapter in the system browser. The renderer sends a *path*, never an address: the address is
 * built here from the handbook's own origin, so only the handbook can ever be opened (same idea as the release page).
 */
export function registerHandbookHandlers(origin: string = HANDBOOK_ORIGIN) {
  ipcMain.handle('handbook:open', async (_e, path: unknown) => {
    const url = typeof path === 'string' ? handbookUrl(path, 'id', origin) : null
    if (!url) throw new Error('Alamat handbook tidak valid.')
    return shell.openExternal(url)
  })
}
