import { HANDBOOK_ORIGIN, handbookUrl } from '../../electron/handbook'
import { handbookDb } from './db'
import { isWebEdition } from './useDb'

/** False until the handbook has an address (electron/handbook.ts); the app then shows no handbook links at all. */
export const handbookEnabled = HANDBOOK_ORIGIN !== ''

/** Opens a handbook chapter: a new tab on the web, the system browser (through the main process) on desktop. */
export function openHandbook(path: string): void {
  if (!handbookEnabled) return
  if (isWebEdition) {
    const url = handbookUrl(path)
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
    return
  }
  handbookDb.open(path).catch(err => console.error('handbook:open failed', err))
}
