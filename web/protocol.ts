// Messages between the page and the worker that owns the database.
export type ToWorker =
  | { type: 'invoke'; id: number; channel: string; args: unknown[] }
  | { type: 'picked'; id: number; file: { name: string; bytes: Uint8Array } | null }

export type InitFailure = 'locked' | 'unsupported' | 'other'

export type FromWorker =
  | { type: 'ready' }
  | { type: 'init-error'; kind: InitFailure; message: string }
  | { type: 'result'; id: number; ok: true; value: unknown }
  | { type: 'result'; id: number; ok: false; message: string }
  | { type: 'download'; name: string; bytes: Uint8Array }
  | { type: 'pick'; id: number; accept: string[] }
  | { type: 'print'; html: string }
  | { type: 'reload' }
