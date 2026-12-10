// Retakes every screenshot of the handbook from the real web edition and measures the elements to be boxed.
//   yarn handbook:shots              build the web edition, serve it, take every shot
//   yarn handbook:shots --no-build   reuse dist-web/ (faster while writing specs)
//   yarn handbook:shots dashboard    only the named shots
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { chromium, type Page } from 'playwright'
import { assertAllFound, toPercentBox } from './boxes'
import { SPECS } from './specs'

const ROOT = resolve(__dirname, '..', '..')
const OUT = resolve(__dirname, '..', 'static', 'shots')
const VIEWPORT = { width: 1440, height: 900 }
// Inside the sample company's Jan–Nov 2026 data, so "this month" and "this year" screens have something to show.
const TODAY = new Date('2026-11-20T10:00:00')
const PAD = 4 // px of air around a measured element

const args = process.argv.slice(2)
const noBuild = args.includes('--no-build')
const only = args.filter(a => !a.startsWith('--'))

const freePort = () => new Promise<number>((ok, fail) => {
  const s = createServer()
  s.once('error', fail)
  s.listen(0, () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)) })
})

async function waitForServer(url: string) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) return } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error(`The web edition did not start at ${url}`)
}

/** Opens a screen the way a person would: through the sidebar when it has a link, otherwise by address. */
async function visit(page: Page, route: string) {
  const link = page.locator(`a[href="${route}"]`).first()
  if (await link.count()) await link.click()
  else await page.goto(new URL(route, page.url()).toString())
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600)
}

async function createSampleCompany(page: Page) {
  await visit(page, '/settings')
  page.once('dialog', d => void d.accept())
  await page.getByRole('button', { name: 'Buat', exact: true }).click()
  await page.locator('[role="status"]').first().waitFor({ timeout: 60_000 })
}

async function main() {
  if (!noBuild) execFileSync('yarn', ['build:web'], { cwd: ROOT, stdio: 'inherit' })

  const port = await freePort()
  const server: ChildProcess = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--config', 'vite.web.config.ts', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  const base = `http://localhost:${port}`
  const browser = await chromium.launch()
  let failed = false
  try {
    await waitForServer(base)
    const context = await browser.newContext({ viewport: VIEWPORT, locale: 'id-ID' })
    await context.clock.setFixedTime(TODAY)
    await context.addInitScript(() => {
      localStorage.setItem('ledgr-ui', JSON.stringify({ state: { theme: 'light', language: 'id', sidebarCollapsed: false }, version: 0 }))
      localStorage.setItem('ledgr-tour-seen', '1')
      sessionStorage.setItem('ledgr-web-notice-dismissed', '1')
    })
    const page = await context.newPage()
    await page.goto(base)
    await page.waitForLoadState('networkidle')
    await createSampleCompany(page)

    mkdirSync(OUT, { recursive: true })
    const wanted = SPECS.filter(s => only.length === 0 || only.includes(s.name))
    if (only.length === 0) {
      for (const f of readdirSync(OUT)) if (/\.(png|json)$/.test(f) && !SPECS.some(s => f === `${s.name}.png` || f === `${s.name}.json`)) rmSync(join(OUT, f))
    }
    for (const spec of wanted) {
      await visit(page, spec.route)
      await spec.setup?.(page)
      await page.waitForTimeout(300)
      const found: Record<string, { x: number; y: number; width: number; height: number } | null> = {}
      for (const [key, selector] of Object.entries(spec.marks)) {
        const el = page.locator(selector).first()
        const box = (await el.count()) ? await el.boundingBox() : null
        const inside = box && box.x >= 0 && box.y >= 0 && box.x + box.width <= VIEWPORT.width && box.y + box.height <= VIEWPORT.height
        found[key] = inside ? { x: Math.max(0, box.x - PAD), y: Math.max(0, box.y - PAD), width: box.width + 2 * PAD, height: box.height + 2 * PAD } : null
      }
      assertAllFound(spec.name, found)
      await page.screenshot({ path: join(OUT, `${spec.name}.png`) })
      const boxes = Object.fromEntries(Object.entries(found).map(([k, px]) => [k, toPercentBox(px!, VIEWPORT)]))
      writeFileSync(join(OUT, `${spec.name}.json`), JSON.stringify(boxes, null, 2) + '\n')
      console.log(`✓ ${spec.name}`)
    }
  } catch (err) {
    failed = true
    console.error(err instanceof Error ? err.message : err)
  } finally {
    await browser.close()
    server.kill()
  }
  process.exit(failed ? 1 : 0)
}

void main()
