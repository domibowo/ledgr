/// <reference lib="webworker" />
import './polyfill'
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { invoke } from './shim/electron'
import { getDb, getDbPath } from '../electron/db'
import { registerWebHandlers } from './handlers'
import type { FromWorker, InitFailure, ToWorker } from './protocol'
import { runtime } from './shim/runtime'

const send = (msg: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer)

const pendingPicks = new Map<number, (f: { name: string; bytes: Uint8Array } | null) => void>()
let pickSeq = 0

runtime.host = {
  download: (name, bytes) => send({ type: 'download', name, bytes }),
  pick: ({ accept }) => new Promise(resolve => { const id = ++pickSeq; pendingPicks.set(id, resolve); send({ type: 'pick', id, accept: accept ?? [] }) }),
  printHtml: html => send({ type: 'print', html }),
  // A restore leaves the new database bytes pending: store them, then have the page reload.
  reload: () => {
    void (async () => {
      try {
        if (runtime.pendingImport && runtime.pool) await runtime.pool.importDb('/ledgr.db', runtime.pendingImport)
        runtime.pendingImport = null
      } finally { send({ type: 'reload' }) }
    })()
  },
}

function classify(err: unknown): { kind: InitFailure; message: string } {
  const message = err instanceof Error ? err.message : String(err)
  if (/access handle|NoModificationAllowed|another|locked/i.test(message)) return { kind: 'locked', message }
  if (/opfs|createSyncAccessHandle|getDirectory|SharedArrayBuffer|not supported/i.test(message)) return { kind: 'unsupported', message }
  return { kind: 'other', message }
}

async function init() {
  try {
    runtime.sqlite3 = await sqlite3InitModule()
    runtime.pool = await runtime.sqlite3.installOpfsSAHPoolVfs({ name: 'ledgr-sahpool', initialCapacity: 6 })
    runtime.dbPath = getDbPath()
    registerWebHandlers()
    getDb() // opens the database and runs migrations now, so a failure shows up before the page starts
    send({ type: 'ready' })
  } catch (err) {
    send({ type: 'init-error', ...classify(err) })
  }
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'picked') { pendingPicks.get(m.id)?.(m.file); pendingPicks.delete(m.id); return }
  try {
    const value = await invoke(m.channel, m.args)
    send({ type: 'result', id: m.id, ok: true, value })
  } catch (err) {
    send({ type: 'result', id: m.id, ok: false, message: err instanceof Error ? err.message : String(err) })
  }
}

void init()
