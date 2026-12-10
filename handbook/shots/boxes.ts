import type { Box } from '../src/components/Shot/layout'

const round2 = (n: number) => Math.round(n * 100) / 100

/** A measured rectangle in pixels (as Playwright reports it) → percent of the screenshot, which is what <Shot> draws. */
export function toPercentBox(px: { x: number; y: number; width: number; height: number }, viewport: { width: number; height: number }): Box {
  return {
    x: round2((px.x / viewport.width) * 100),
    y: round2((px.y / viewport.height) * 100),
    w: round2((px.width / viewport.width) * 100),
    h: round2((px.height / viewport.height) * 100),
  }
}

/** Fails loudly, naming the spec and every key whose selector matched nothing, so a UI change cannot quietly drop a box. */
export function assertAllFound(spec: string, found: Record<string, unknown | null>): void {
  const missing = Object.entries(found).filter(([, v]) => v == null).map(([k]) => k)
  if (missing.length) throw new Error(`Screenshot "${spec}": no element found for ${missing.join(', ')}`)
}
