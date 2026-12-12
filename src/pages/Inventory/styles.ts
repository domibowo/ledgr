import type { CSSProperties } from 'react'

export const inputStyle: CSSProperties = {
  padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--card-bg)',
  color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', boxSizing: 'border-box',
}
export const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }
export const thStyle: CSSProperties = {
  padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--text-hint)',
  textTransform: 'uppercase', letterSpacing: '0.05em', background: 'var(--page-bg)', borderBottom: '1px solid var(--border)',
}
export const tdStyle: CSSProperties = { padding: '12px 14px', fontSize: 13, color: 'var(--text-primary)', verticalAlign: 'middle' }
export const overlayStyle: CSSProperties = { position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }
export const dialogStyle = (width: number): CSSProperties => ({
  background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 12, width, maxWidth: '94vw', maxHeight: '88vh',
  overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 14,
})
export const primaryBtn: CSSProperties = { padding: '8px 18px', borderRadius: 8, border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }
export const ghostBtn: CSSProperties = { padding: '8px 18px', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer' }
export const smallBtn: CSSProperties = { padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card-bg)', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer' }
export const errorBox: CSSProperties = { background: 'var(--expense-bg)', border: '1px solid var(--expense)', color: 'var(--expense)', borderRadius: 8, padding: '8px 12px', fontSize: 12 }
