import type { CSSProperties } from 'react'

// Shared row styles of the on-screen reports (kept apart from ReportShell so that file only exports a component).
export const sectionHeaderStyle: CSSProperties = {
  padding: '8px 16px',
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: 'var(--brand)',
  background: 'var(--brand-light)',
  borderTop: '1px solid var(--border)',
  borderBottom: '1px solid var(--border)',
}

export const lineStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '8px 16px 8px 32px',
  fontSize: 13,
  color: 'var(--text-primary)',
  borderBottom: '1px solid var(--border)',
}

export const subtotalStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '9px 16px',
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--text-primary)',
  background: 'var(--page-bg)',
  borderBottom: '1px solid var(--border)',
}

export const grandTotalStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '12px 16px',
  fontSize: 14,
  fontWeight: 700,
  color: 'var(--brand)',
  borderTop: '2px solid var(--brand)',
}
