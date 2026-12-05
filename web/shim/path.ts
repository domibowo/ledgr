// The few path helpers the handlers use, for POSIX-style paths (the virtual file system is POSIX-style).
const norm = (p: string): string => {
  const abs = p.startsWith('/')
  const out: string[] = []
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else if (!abs) out.push('..') } else out.push(seg)
  }
  return (abs ? '/' : '') + out.join('/') || (abs ? '/' : '.')
}

export const sep = '/'
export const join = (...parts: string[]) => norm(parts.filter(Boolean).join('/'))
export const resolve = (...parts: string[]) => {
  let acc = ''
  for (const p of parts) if (p) acc = p.startsWith('/') ? p : acc ? `${acc}/${p}` : p
  return norm(acc.startsWith('/') ? acc : `/${acc}`)
}
export const dirname = (p: string) => {
  const n = norm(p)
  const i = n.lastIndexOf('/')
  return i < 0 ? '.' : i === 0 ? '/' : n.slice(0, i)
}
export const basename = (p: string, ext?: string) => {
  const b = norm(p).split('/').pop() ?? ''
  return ext && b.endsWith(ext) && b !== ext ? b.slice(0, -ext.length) : b
}
export const extname = (p: string) => {
  const b = basename(p)
  const i = b.lastIndexOf('.')
  return i <= 0 ? '' : b.slice(i)
}
export default { sep, join, resolve, dirname, basename, extname }
