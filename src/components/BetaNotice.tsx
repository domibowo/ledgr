import { FlaskConical } from 'lucide-react'
import { useTranslation } from '../lib/i18n'

/** Shown on the modules that compute tax. The rules were last checked in December 2026 (PP 58/2023, PMK 168/2023, PMK 81/2024). */
export function BetaNotice({ scope }: { scope: 'payroll' | 'tax' }) {
  const { t } = useTranslation()
  const what = scope === 'payroll'
    ? t('Perhitungan PPh 21 (TER dan masa terakhir) mengikuti PP 58/2023 dan PMK 168/2023.', 'The PPh 21 calculation (TER and last month) follows PP 58/2023 and PMK 168/2023.')
    : t('Pencatatan PPh 23/4(2) dan kertas kerja SPT Masa mengikuti peraturan yang berlaku, termasuk batas setor tanggal 15 (PMK 81/2024).', 'The PPh 23/4(2) records and monthly-return workpapers follow the rules in force, including the 15th deposit deadline (PMK 81/2024).')
  return (
    <div role="note" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 14px', borderRadius: 8, fontSize: 12.5, color: 'var(--pending)', background: 'var(--pending-bg)', border: '1px solid var(--pending)' }}>
      <FlaskConical size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>
        <strong>{t('Modul beta.', 'Beta module.')}</strong>{' '}
        {what}{' '}
        {t(
          'Ini alat bantu hitung dan kertas kerja, bukan nasihat pajak: aturannya dicek terakhir Desember 2026 dan bisa berubah, dan berkas untuk Coretax belum diuji pada Coretax sungguhan. Periksa hasilnya dengan akuntan atau konsultan pajak sebelum melapor.',
          'It is a calculation aid and workpaper, not tax advice: the rules were last checked in December 2026 and may change, and the Coretax files have not been tested on the real Coretax. Check the results with an accountant or tax consultant before filing.',
        )}
      </span>
    </div>
  )
}
