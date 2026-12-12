import type { SalesStatus } from '../../lib/db'

type T = (id: string, en: string) => string

export function statusLabel(status: SalesStatus, t: T): string {
  switch (status) {
    case 'DRAFT': return t('Draf', 'Draft')
    case 'ISSUED': return t('Terbit', 'Issued')
    case 'PARTIAL': return t('Sebagian dibayar', 'Partly paid')
    case 'PAID': return t('Lunas', 'Paid')
  }
}

export const statusColors: Record<SalesStatus, { bg: string; fg: string }> = {
  DRAFT: { bg: 'var(--pending-bg)', fg: 'var(--pending)' },
  ISSUED: { bg: 'var(--page-bg)', fg: 'var(--text-secondary)' },
  PARTIAL: { bg: 'var(--page-bg)', fg: 'var(--brand)' },
  PAID: { bg: 'var(--income-bg)', fg: 'var(--income)' },
}
