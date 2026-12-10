import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALL_GUIDE_IDS, SECTIONS, guideEntry, paragraphs } from './content'
import { TOURS, tourForPath } from './tour'
import { isValidHandbookPath } from '../../electron/handbook'

function sources(dir: string, keep: (file: string) => boolean = () => true): string[] {
  return readdirSync(dir).flatMap(f => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? sources(p, keep) : /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) && keep(f) ? [readFileSync(p, 'utf8')] : []
  })
}
const SRC = sources(join(__dirname, '..')).join('\n')
const ROUTES = [...readFileSync(join(__dirname, '../App.tsx'), 'utf8').matchAll(/path="([^"]+)"/g)].map(m => m[1])

describe('guide content', () => {
  it('every entry has Indonesian and English text and a known section', () => {
    for (const id of ALL_GUIDE_IDS) {
      const e = guideEntry(id)
      for (const pair of [e.title, e.short, ...(e.long ? [e.long] : [])]) {
        expect(pair[0].trim().length, `${id} id`).toBeGreaterThan(2)
        expect(pair[1].trim().length, `${id} en`).toBeGreaterThan(2)
      }
      expect(Object.keys(SECTIONS), id).toContain(e.section)
      if (e.long) expect(paragraphs(e.long[0]).length, `${id} paragraphs id/en`).toBe(paragraphs(e.long[1]).length)
    }
  })
  it('routes point at real pages', () => {
    for (const id of ALL_GUIDE_IDS) {
      const r = guideEntry(id).route
      if (r && r !== '/') expect(ROUTES, id).toContain(r.slice(1))
    }
  })
  it('handbook links are valid paths and point at a chapter that exists in handbook/docs', () => {
    for (const id of ALL_GUIDE_IDS) {
      const h = guideEntry(id).handbook
      if (h === undefined) continue
      expect(isValidHandbookPath(h), `${id}: ${h}`).toBe(true)
      if (h === '/') continue
      const doc = join(__dirname, '../../handbook/docs', h.slice(1).split('#')[0])
      expect(existsSync(`${doc}.md`) || existsSync(`${doc}.mdx`), `${id}: no handbook chapter for ${h}`).toBe(true)
    }
  })
  it('every ⓘ id used in the code exists, and every entry is referenced outside the registry', () => {
    const used = [...SRC.matchAll(/<InfoTip id="([^"]+)"/g)].map(m => m[1])
    for (const id of used) expect(ALL_GUIDE_IDS, id).toContain(id)
    const others = sources(join(__dirname, '..'), f => f !== 'content.ts').join('\n')
    for (const id of ALL_GUIDE_IDS) {
      if (id === 'guide.tour') continue // shown by the guide page itself
      expect(others.includes(`"${id}"`) || others.includes(`'${id}'`), `${id} is never shown anywhere`).toBe(true)
    }
  })
})

describe('tours', () => {
  it('every tour target exists as data-guide in the source, and every step has text', () => {
    for (const [name, steps] of Object.entries(TOURS)) {
      for (const s of steps) {
        if (s.target) {
          const present = SRC.includes(`data-guide="${s.target}"`) || SRC.includes(`data-guide={\`nav-`) && s.target.startsWith('nav-')
          expect(present, `${name}: ${s.target}`).toBe(true)
        }
        expect(s.entry || (s.title && s.text), `${name} step`).toBeTruthy()
      }
    }
  })
  it('the nav targets used by the app tour are real sidebar routes', () => {
    const nav = readFileSync(join(__dirname, '../components/Layout/Sidebar.tsx'), 'utf8')
    for (const s of TOURS.app) if (s.target?.startsWith('nav-')) expect(nav, s.target).toContain(`to: '/${s.target.slice(4)}'`)
  })
  it('maps routes to page tours', () => {
    expect(tourForPath('/journal')).toBe('journal')
    expect(tourForPath('/tax')).toBe('tax')
    expect(tourForPath('/settings')).toBeNull()
  })
})
