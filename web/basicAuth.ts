// HTTP Basic Auth gate for the hosted web edition (Cloudflare Pages Function, see functions/_middleware.ts).
// The check runs on the server before any file is sent; the credentials live in environment variables and
// are never part of the bundle.

export type AuthEnv = { AUTH_USER?: string; AUTH_PASS?: string }

const challenge = (status: number, body: string): Response =>
  new Response(body, {
    status,
    headers: { 'WWW-Authenticate': 'Basic realm="Ledgr", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })

/** Compares without bailing out at the first differing byte, so response time does not leak how much matched. */
function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

/** Decodes "Basic base64(user:pass)"; null when the header is missing or malformed. */
export function parseBasic(header: string | null): { user: string; pass: string } | null {
  const m = /^Basic\s+(.+)$/i.exec(header ?? '')
  if (!m) return null
  try {
    const raw = new TextDecoder().decode(Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)))
    const i = raw.indexOf(':')
    return i < 0 ? null : { user: raw.slice(0, i), pass: raw.slice(i + 1) }
  } catch {
    return null
  }
}

/** Null when the request may continue; otherwise the response to send instead. Fails closed if the variables are not set. */
export function basicAuthGate(request: Request, env: AuthEnv): Response | null {
  if (!env.AUTH_USER || !env.AUTH_PASS) {
    return new Response('Autentikasi belum dikonfigurasi: isi AUTH_USER dan AUTH_PASS di pengaturan hosting.', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
  const given = parseBasic(request.headers.get('Authorization'))
  // Both comparisons always run, so a wrong username takes as long as a wrong password.
  const okUser = safeEqual(given?.user ?? '', env.AUTH_USER)
  const okPass = safeEqual(given?.pass ?? '', env.AUTH_PASS)
  return given && okUser && okPass ? null : challenge(401, 'Login diperlukan.')
}
