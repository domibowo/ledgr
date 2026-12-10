import { Download } from 'lucide-react'
import { useTranslation } from '../../lib/i18n'
import { localToday } from '../../utils/date'
import { downloadTemplate } from './importTemplates'
import type { ImportMode } from './index'

export function TemplateDownload({ mode }: { mode: ImportMode }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); downloadTemplate(mode, localToday()) }}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 8, padding: '6px 12px', borderRadius: 7, border: '1px solid var(--brand)', background: 'var(--card-bg)', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
    >
      <Download size={13} />
      {mode === 'journal' ? t('Unduh template jurnal (.xlsx)', 'Download journal template (.xlsx)') : t('Unduh template daftar akun (.xlsx)', 'Download account template (.xlsx)')}
    </button>
  )
}
