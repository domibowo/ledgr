// A browser stand-in for the parts of Electron the main-process handlers touch, so the same handler code runs
// unchanged in a Web Worker: ipcMain becomes a registry the worker dispatches into, dialogs become downloads
// and file pickers on the page, "print to PDF" becomes the browser's print view.
import { Buffer } from 'buffer'
import { PRINT_MARKER, DL, readFileSync, stagePicked } from './fs'
import { USER_DATA, runtime } from './runtime'
import { basename } from './path'

type Handler = (event: unknown, ...args: unknown[]) => unknown

const handlers = new Map<string, Handler>()

export const ipcMain = {
  handle(channel: string, fn: Handler) { handlers.set(channel, fn) },
  removeHandler(channel: string) { handlers.delete(channel) },
}

/** What the worker calls for each request from the page. Unknown channels are features the web edition lacks. */
export async function invoke(channel: string, args: unknown[]): Promise<unknown> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error('Fitur ini belum tersedia di edisi web. Gunakan aplikasi desktop.')
  return fn({}, ...args)
}
export const hasHandler = (channel: string) => handlers.has(channel)

export const dialog = {
  /** Returns a path under /__dl; writing a file there is what makes the browser download it. */
  async showSaveDialog(opts: { defaultPath?: string } = {}) {
    return { canceled: false, filePath: `${DL}/${basename(opts.defaultPath ?? 'ledgr-export')}` }
  },
  async showOpenDialog(opts: { filters?: { extensions: string[] }[] } = {}) {
    const accept = (opts.filters ?? []).flatMap(f => f.extensions).filter(e => e !== '*').map(e => `.${e}`)
    const file = await runtime.host.pick({ accept })
    if (!file) return { canceled: true, filePaths: [] as string[] }
    return { canceled: false, filePaths: [stagePicked(file.name, file.bytes)] }
  },
  async showMessageBox() { return { response: 0 } },
}

export const app = {
  getPath(name: string) { return name === 'userData' ? USER_DATA : name === 'temp' ? '/tmp' : USER_DATA },
  getVersion() { return 'web' },
  isPackaged: true,
  /** The page is reloaded once any pending database import has been stored. */
  relaunch() { /* the reload happens in exit() */ },
  exit() { runtime.host.reload() },
}

export const shell = {
  async openPath() { return 'Membuka berkas tidak tersedia di edisi web.' },
}

// Passwords for the email feature, which the web edition does not offer.
export const safeStorage = {
  isEncryptionAvailable: () => false,
  encryptString: (): Buffer => { throw new Error('Tidak tersedia di edisi web.') },
  decryptString: (): string => { throw new Error('Tidak tersedia di edisi web.') },
}

/**
 * Reports are printed to PDF through a hidden window in the desktop app. Here the HTML is kept and handed to the
 * browser's print view when the handler saves the "PDF" (shim/fs.ts spots PRINT_MARKER), where the user picks
 * "Save as PDF". Page size and orientation come from the document's own @page rule, as on desktop.
 */
export class BrowserWindow {
  private html = ''
  webContents = {
    printToPDF: async (): Promise<Buffer> => {
      return Buffer.from(PRINT_MARKER + this.html, 'utf8')
    },
  }
  // eslint-disable-next-line @typescript-eslint/no-useless-constructor
  constructor() { /* never shown */ }
  async loadFile(file: string) {
    this.html = readFileSync(file, 'utf8')
  }
  destroy() { /* nothing to release */ }
}
