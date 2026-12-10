import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handlers, openExternal } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  openExternal: vi.fn(async () => undefined),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, fn) },
  shell: { openExternal },
}))

import { registerHandbookHandlers } from './handbook'

const open = (path: unknown) => handlers.get('handbook:open')!({}, path)

describe('handbook:open', () => {
  beforeEach(() => {
    handlers.clear()
    openExternal.mockClear()
    registerHandbookHandlers('https://h.example')
  })

  it('opens a chapter in the system browser', async () => {
    await open('/harian/jurnal')
    expect(openExternal).toHaveBeenCalledWith('https://h.example/harian/jurnal')
  })

  it.each(['//evil.com', '/a/../b', 'https://x.id', '\\\\x', '', 42, null, undefined])(
    'refuses %j without opening anything', async (path) => {
      await expect(open(path)).rejects.toThrow('Alamat handbook tidak valid.')
      expect(openExternal).not.toHaveBeenCalled()
    },
  )

  it('refuses everything while the handbook has no address yet', async () => {
    handlers.clear()
    registerHandbookHandlers('')
    await expect(open('/harian/jurnal')).rejects.toThrow('Alamat handbook tidak valid.')
    expect(openExternal).not.toHaveBeenCalled()
  })
})
