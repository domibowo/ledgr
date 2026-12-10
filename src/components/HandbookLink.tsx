import { handbookEnabled, openHandbook } from '../lib/handbook'

/** A link-styled button that opens a handbook chapter. Renders nothing until the handbook has an address. */
export function HandbookLink({ path, label }: { path: string; label: string }) {
  if (!handbookEnabled) return null
  return (
    <button
      type="button"
      onClick={() => openHandbook(path)}
      style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', fontSize: 12, fontWeight: 600 }}
    >
      {label} ↗
    </button>
  )
}
