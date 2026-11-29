// Electron wraps an error thrown in an ipcMain.handle handler as
// "Error invoking remote method 'channel': Error: <message>". Users should only see <message>.
export function ipcErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
