// The desktop app writes a log file; in the browser the console is the log.
export const logPath = () => '(konsol browser)'
export function log(level: 'info' | 'warn' | 'error', message: string, err?: unknown) {
  const fn = level === 'info' ? console.info : level === 'warn' ? console.warn : console.error
  fn(`[ledgr] ${message}`, err ?? '')
}
export function installCrashLogging() { /* the worker reports uncaught errors to the page itself */ }
