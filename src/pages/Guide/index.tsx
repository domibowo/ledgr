import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from '../../lib/i18n'
import { ALL_GUIDE_IDS, SECTIONS, guideEntry, paragraphs, type GuideId, type GuideSection } from '../../guide/content'
import { startTour } from '../../guide/tour'
import { HandbookLink } from '../../components/HandbookLink'

const ORDER: GuideSection[] = ['start', 'records', 'tax', 'reports', 'system']

export function Guide() {
  const { t, language } = useTranslation()
  const { hash } = useLocation()
  const [q, setQ] = useState('')
  const lang = language === 'id' ? 0 : 1

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const match = (id: GuideId) => {
      if (!needle) return true
      const e = guideEntry(id)
      // search both languages so "payroll" finds Penggajian and vice versa
      return [...e.title, ...e.short, ...(e.long ?? [])].join(' ').toLowerCase().includes(needle)
    }
    return ORDER.map(section => ({ section, ids: ALL_GUIDE_IDS.filter(id => guideEntry(id).section === section && match(id)) })).filter(g => g.ids.length > 0)
  }, [q])

  // Jump to the entry an ⓘ popover linked to (/guide#journal.withhold), after the list has rendered.
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''))
    if (!id) return
    const el = document.getElementById(`guide-${id}`)
    el?.scrollIntoView({ block: 'start' })
  }, [hash])

  const targetId = decodeURIComponent(hash.replace(/^#/, ''))

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px' }}>{t('Panduan', 'Guide')}</h1>
        <HandbookLink path="/" label={t('Buka handbook', 'Open the handbook')} />
      </div>
      <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
        {t('Penjelasan tiap halaman dan fungsi. Ikon ⓘ di sebelah fungsi membuka penjelasan yang sama.', 'An explanation of every page and function. The ⓘ icons next to functions open the same text.')}
      </p>
      <div style={{ position: 'relative', marginBottom: 20 }}>
        <Search size={15} color="var(--text-hint)" style={{ position: 'absolute', left: 12, top: 11 }} />
        <input
          type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder={t('Cari: PPh 23, backup, posting…', 'Search: PPh 23, backup, posting…')}
          aria-label={t('Cari panduan', 'Search the guide')}
          style={{ width: '100%', padding: '9px 12px 9px 34px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card-bg)', color: 'var(--text-primary)', fontSize: 13 }}
        />
      </div>

      {groups.length === 0 && <p style={{ color: 'var(--text-hint)', fontSize: 13 }}>{t('Tidak ada yang cocok dengan pencarian ini.', 'Nothing matches this search.')}</p>}

      {groups.map(({ section, ids }) => (
        <section key={section} style={{ marginBottom: 26 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{t(...SECTIONS[section])}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ids.map(id => {
              const e = guideEntry(id)
              const target = id === targetId
              return (
                <article key={id} id={`guide-${id}`} style={{
                  background: 'var(--card-bg)', border: `1px solid ${target ? 'var(--brand)' : 'var(--border)'}`, borderRadius: 10, padding: '12px 16px', scrollMarginTop: 12,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
                    <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{e.title[lang]}</h3>
                    {e.route && <Link to={e.route} style={{ fontSize: 12, fontWeight: 600, color: 'var(--brand)', textDecoration: 'none', whiteSpace: 'nowrap' }}>{t('Buka halaman →', 'Open page →')}</Link>}
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.55, color: 'var(--text-secondary)' }}>{e.short[lang]}</p>
                  {paragraphs(e.long?.[lang]).map((p, i) => <p key={i} style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.55, color: 'var(--text-secondary)' }}>{p}</p>)}
                  {e.handbook && <div style={{ marginTop: 8 }}><HandbookLink path={e.handbook} label={t('Panduan di handbook', 'Handbook guide')} /></div>}
                  {id === 'guide.tour' && (
                    <button type="button" onClick={() => startTour('app', t)} style={{ marginTop: 10, padding: '6px 12px', borderRadius: 7, border: '1px solid var(--brand)', background: 'transparent', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                      {t('Mulai tur', 'Start the tour')}
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
