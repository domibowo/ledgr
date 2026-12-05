import { useState, useEffect, useCallback } from 'react'

// Generic hook: runs an async fetcher, returns { data, loading, error, refetch }
export function useQuery<T>(fetcher: () => Promise<T>, deps: unknown[] = []) {
  const [data,    setData]    = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)

  const run = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await fetcher())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => { run() }, [run])

  return { data, loading, error, refetch: run }
}

export const isElectron = typeof window !== 'undefined' && 'db' in window

/** The browser edition (vite.web.config.ts): same app, data in the browser, without the features that need the desktop OS. */
export const isWebEdition = __LEDGR_WEB__

// Demo/mock data should only ever get auto-seeded into a dev build's database —
// a real packaged install must start genuinely empty. Cached after the first
// call since it never changes within a running session.
let packagedCache: Promise<boolean> | null = null
export function isPackagedBuild(): Promise<boolean> {
  if (!isElectron) return Promise.resolve(false)
  if (!packagedCache) packagedCache = window.db.isPackaged()
  return packagedCache
}
