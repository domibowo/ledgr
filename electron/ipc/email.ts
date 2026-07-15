import { ipcMain, safeStorage } from 'electron'
import { getDb } from '../db'
import nodemailer from 'nodemailer'

type StoredConfig = {
  provider: string | null
  host: string | null
  port: number | null
  secure: number
  user: string | null
  password_encrypted: Buffer | null
  from_name: string | null
  from_email: string | null
}

// Public shape sent to the renderer — the encrypted password blob never leaves the main process,
// only a boolean flag so the UI can show "password already saved" instead of a real secret.
type PublicConfig = {
  provider: string
  host: string
  port: number
  secure: boolean
  user: string
  from_name: string
  from_email: string
  hasPassword: boolean
}

type SaveInput = {
  provider: string
  host: string
  port: number
  secure: boolean
  user: string
  password: string // '' means "keep the currently stored password"
  from_name: string
  from_email: string
}

function getStoredConfig(): StoredConfig | undefined {
  return getDb().prepare('SELECT * FROM smtp_config WHERE id = 1').get() as StoredConfig | undefined
}

function decryptPassword(row: StoredConfig | undefined): string {
  if (!row?.password_encrypted) return ''
  if (!safeStorage.isEncryptionAvailable()) return ''
  try {
    return safeStorage.decryptString(row.password_encrypted)
  } catch {
    return ''
  }
}

export function registerEmailHandlers() {
  const db = () => getDb()

  ipcMain.handle('email:get-config', (): PublicConfig | null => {
    const row = getStoredConfig()
    if (!row) return null
    return {
      provider: row.provider ?? 'custom',
      host: row.host ?? '',
      port: row.port ?? 587,
      secure: !!row.secure,
      user: row.user ?? '',
      from_name: row.from_name ?? '',
      from_email: row.from_email ?? '',
      hasPassword: !!row.password_encrypted,
    }
  })

  ipcMain.handle('email:save-config', (_e, input: SaveInput) => {
    const existing = getStoredConfig()
    let passwordEncrypted: Buffer | null = existing?.password_encrypted ?? null

    if (input.password) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('Enkripsi sistem (OS keychain) tidak tersedia — password SMTP tidak bisa disimpan dengan aman di perangkat ini.')
      }
      passwordEncrypted = safeStorage.encryptString(input.password)
    }

    db().prepare(`
      INSERT INTO smtp_config (id, provider, host, port, secure, user, password_encrypted, from_name, from_email, updated_at)
      VALUES (1, @provider, @host, @port, @secure, @user, @password_encrypted, @from_name, @from_email, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        provider=@provider, host=@host, port=@port, secure=@secure, user=@user,
        password_encrypted=@password_encrypted, from_name=@from_name, from_email=@from_email, updated_at=datetime('now')
    `).run({
      provider: input.provider,
      host: input.host,
      port: input.port,
      secure: input.secure ? 1 : 0,
      user: input.user,
      password_encrypted: passwordEncrypted,
      from_name: input.from_name,
      from_email: input.from_email,
    })

    return { ok: true }
  })

  ipcMain.handle('email:clear-config', () => {
    db().prepare('DELETE FROM smtp_config WHERE id = 1').run()
    return { ok: true }
  })

  function buildTransport(input: SaveInput) {
    const existing = getStoredConfig()
    const password = input.password || decryptPassword(existing)
    if (!input.host || !input.user || !password) {
      throw new Error('Konfigurasi SMTP belum lengkap (host, username, atau password kosong).')
    }
    return nodemailer.createTransport({
      host: input.host,
      port: input.port,
      secure: input.secure,
      auth: { user: input.user, pass: password },
    })
  }

  ipcMain.handle('email:test-connection', async (_e, input: SaveInput) => {
    try {
      const transport = buildTransport(input)
      await transport.verify()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('email:send', async (_e, payload: {
    to: string[]
    cc?: string[]
    subject: string
    body: string
    attachmentPaths: string[]
    reportHistoryIds?: string[]
  }) => {
    const row = getStoredConfig()
    if (!row || !row.host || !row.user) {
      return { ok: false, error: 'Konfigurasi SMTP belum diatur.' }
    }
    const password = decryptPassword(row)
    if (!password) {
      return { ok: false, error: 'Password SMTP tidak tersedia atau gagal didekripsi. Simpan ulang konfigurasi SMTP.' }
    }

    try {
      const transport = nodemailer.createTransport({
        host: row.host,
        port: row.port ?? 587,
        secure: !!row.secure,
        auth: { user: row.user, pass: password },
      })

      const fromName = row.from_name || row.user
      await transport.sendMail({
        from: `"${fromName}" <${row.from_email || row.user}>`,
        to: payload.to.join(', '),
        cc: payload.cc && payload.cc.length > 0 ? payload.cc.join(', ') : undefined,
        subject: payload.subject,
        text: payload.body,
        attachments: payload.attachmentPaths.map(p => ({ path: p })),
      })

      if (payload.reportHistoryIds && payload.reportHistoryIds.length > 0) {
        const stmt = db().prepare('UPDATE report_history SET sent_to_email = ? WHERE id = ?')
        const sentTo = payload.to.join(', ')
        const tx = db().transaction((ids: string[]) => {
          for (const id of ids) stmt.run(sentTo, id)
        })
        tx(payload.reportHistoryIds)
      }

      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
