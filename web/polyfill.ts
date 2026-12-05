// Handlers written for Node use the global `Buffer`. Imported first so it exists before any of them load.
import { Buffer } from 'buffer'
;(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer
