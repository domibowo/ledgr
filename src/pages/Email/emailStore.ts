import { create } from 'zustand'
import { emailDb, type EmailProvider } from '../../lib/db'
import { isElectron } from '../../lib/useDb'

export type { EmailProvider }

const PROVIDER_PRESETS: Record<EmailProvider, { host: string; port: number; secure: boolean }> = {
  gmail:   { host: 'smtp.gmail.com',      port: 587, secure: false },
  outlook: { host: 'smtp.office365.com',  port: 587, secure: false },
  yahoo:   { host: 'smtp.mail.yahoo.com', port: 587, secure: false },
  custom:  { host: '',                    port: 587, secure: false },
}

export { PROVIDER_PRESETS }

// Tracks only whether SMTP is configured — the credentials themselves live in the
// main process (SQLite, password encrypted via safeStorage) and are never persisted
// to the renderer's localStorage.
type EmailStatus = {
  configured: boolean
  loaded: boolean
  refresh: () => Promise<void>
}

export const useEmailStore = create<EmailStatus>((set) => ({
  configured: false,
  loaded: false,
  refresh: async () => {
    if (!isElectron) { set({ configured: false, loaded: true }); return }
    const cfg = await emailDb.getConfig()
    set({ configured: !!cfg && !!cfg.hasPassword && !!cfg.host, loaded: true })
  },
}))
