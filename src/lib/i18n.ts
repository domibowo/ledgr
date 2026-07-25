import { useUIStore } from '../store/ui.store'

// Lightweight inline translation: t('teks Indonesia', 'English text').
// No central dictionary/keys — translations stay next to their usage site,
// same pattern already used for Sidebar nav labels before this was extracted.
export function useTranslation() {
  const language = useUIStore((s) => s.language)
  const t = (id: string, en: string) => (language === 'id' ? id : en)
  return { t, language }
}
