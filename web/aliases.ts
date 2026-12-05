// How the web build swaps Electron and Node for the browser stand-ins in web/shim, so the handlers in
// electron/ipc compile unchanged. Shared by the Vite build and the vitest parity test.
import path from 'node:path'
import type { Alias, Plugin } from 'vite'

const root = path.resolve(__dirname, '..')
const shim = (f: string) => path.join(root, 'web/shim', f)

export const webAliases: Alias[] = [
  { find: /^electron$/, replacement: shim('electron.ts') },
  { find: /^better-sqlite3$/, replacement: shim('better-sqlite3.ts') },
  { find: /^(node:)?fs$/, replacement: shim('fs.ts') },
  { find: /^(node:)?path$/, replacement: shim('path.ts') },
  { find: /^(node:)?crypto$/, replacement: shim('crypto.ts') },
  { find: /^(node:)?os$/, replacement: shim('os.ts') },
]

/** The desktop log writes a file under userData; in the browser the console is the log. */
export const webLogPlugin: Plugin = {
  name: 'ledgr-web-log',
  enforce: 'pre',
  async resolveId(source, importer, opts) {
    if (!importer || !/(^|\/)log$/.test(source)) return null
    const r = await this.resolve(source, importer, { ...opts, skipSelf: true })
    return r && r.id === path.join(root, 'electron/log.ts') ? shim('log.ts') : null
  },
}
