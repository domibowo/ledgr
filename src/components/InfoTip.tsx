import * as Popover from '@radix-ui/react-popover'
import { Info } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../lib/i18n'
import { guideEntry, type GuideId } from '../guide/content'
import { HandbookLink } from './HandbookLink'

/**
 * The small ⓘ next to a function. Click (or Enter/Space) opens a short explanation; "Panduan lengkap"
 * jumps to the same entry on the /guide page. The text comes from the shared registry, never inline.
 */
export function InfoTip({ id, size = 15 }: { id: GuideId; size?: number }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const e = guideEntry(id)
  const title = t(...e.title)
  const hasMore = !!e.long

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={`${t('Info', 'Info')}: ${title}`}
          title={t('Apa ini?', 'What is this?')}
          data-guide-tip={id}
          style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', verticalAlign: 'middle',
            background: 'none', border: 'none', padding: 2, margin: '0 0 0 4px', borderRadius: '50%',
            cursor: 'help', color: 'var(--text-hint)', lineHeight: 0,
          }}
        >
          <Info size={size} strokeWidth={2} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom" align="start" sideOffset={6} collisionPadding={12}
          style={{
            zIndex: 1000, width: 300, maxWidth: 'calc(100vw - 24px)', padding: '12px 14px',
            background: 'var(--card-bg)', color: 'var(--text-primary)', border: '1px solid var(--border)',
            borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.16)', fontSize: 12.5, lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{title}</div>
          <div style={{ color: 'var(--text-secondary)' }}>{t(...e.short)}</div>
          <Popover.Close asChild>
            <button
              type="button"
              onClick={() => navigate(`/guide#${id}`)}
              style={{ marginTop: 8, padding: 0, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', fontSize: 12, fontWeight: 600 }}
            >
              {hasMore ? t('Baca selengkapnya →', 'Read more →') : t('Buka di Panduan →', 'Open in Guide →')}
            </button>
          </Popover.Close>
          {e.handbook && (
            <div style={{ marginTop: 6 }}>
              <HandbookLink path={e.handbook} label={t('Panduan di handbook', 'Handbook guide')} />
            </div>
          )}
          <Popover.Arrow style={{ fill: 'var(--card-bg)' }} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
