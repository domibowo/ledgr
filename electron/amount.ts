// Reads an amount typed or exported as text, in the formats Indonesian books come in. Pure (no Electron / Node).
//
//   "1.250.000,50"  Indonesian: dot thousands, comma decimals  -> 1250000.5
//   "1,250,000.50"  English                                    -> 1250000.5
//   "1250000"       plain                                      -> 1250000
//   "1.250"         one separator followed by exactly 3 digits is a thousands separator
//                   (the Indonesian convention)                -> 1250
//   "0,5" / "0.500" a leading zero before a lone separator is a decimal -> 0.5
//   "1,5" / "12.50" one separator followed by 1-2 digits is a decimal  -> 1.5 / 12.5
//
// "1.250" and "1,250" are genuinely ambiguous in isolation; reading them as thousands is right for money in
// Indonesian documents and spreadsheets, which is what this app imports.
export function parseAmountToken(raw: string): number | null {
  let s = raw.replace(/[^\d.,-]/g, '')
  if (!s) return null
  const neg = s.startsWith('-')
  s = s.replace(/-/g, '')
  if (!/\d/.test(s)) return null

  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  let intPart = s
  let frac = ''

  if (lastDot >= 0 && lastComma >= 0) {
    const decIdx = Math.max(lastDot, lastComma)
    intPart = s.slice(0, decIdx)
    frac = s.slice(decIdx + 1)
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ','
    const parts = s.split(sep)
    const last = parts[parts.length - 1]
    if (parts.length === 2 && /^0+$/.test(parts[0])) {
      // "0.500" / "0,5": nothing before the separator, so it cannot be a thousands group
      intPart = parts[0]
      frac = last
    } else if (parts.length > 2 || last.length === 3) {
      intPart = parts.join('')
    } else {
      intPart = parts[0]
      frac = last
    }
  }

  intPart = intPart.replace(/[.,]/g, '')
  const n = Number(intPart + (frac ? `.${frac}` : ''))
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}
