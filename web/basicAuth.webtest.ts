import { describe, expect, it } from 'vitest'
import { basicAuthGate, parseBasic } from './basicAuth'

const env = { AUTH_USER: 'admin', AUTH_PASS: 's3cret:pass' }
const basic = (u: string, p: string) => 'Basic ' + btoa(`${u}:${p}`)
const req = (auth?: string) => new Request('https://example.test/', { headers: auth ? { Authorization: auth } : {} })

describe('basic auth gate', () => {
  it('asks for credentials when none are sent', () => {
    const r = basicAuthGate(req(), env)!
    expect(r.status).toBe(401)
    expect(r.headers.get('WWW-Authenticate')).toMatch(/^Basic realm=/)
  })
  it('lets the right credentials through (a colon inside the password is fine)', () => {
    expect(basicAuthGate(req(basic('admin', 's3cret:pass')), env)).toBeNull()
  })
  it('rejects a wrong password, a wrong user and a prefix of the password', () => {
    for (const [u, p] of [['admin', 'nope'], ['root', 's3cret:pass'], ['admin', 's3cret'], ['admin', 's3cret:pass!']]) {
      expect(basicAuthGate(req(basic(u, p)), env)!.status).toBe(401)
    }
  })
  it('rejects malformed headers', () => {
    for (const h of ['Bearer abc', 'Basic', 'Basic !!!not-base64!!!', 'Basic ' + btoa('no-colon')]) {
      expect(basicAuthGate(req(h), env)!.status).toBe(401)
    }
    expect(parseBasic(null)).toBeNull()
  })
  it('fails closed when the variables are not configured', () => {
    expect(basicAuthGate(req(basic('admin', 'x')), {})!.status).toBe(503)
    expect(basicAuthGate(req(basic('', '')), { AUTH_USER: '', AUTH_PASS: '' })!.status).toBe(503)
  })
  it('handles non-ASCII passwords', () => {
    const bytes = new TextEncoder().encode('admin:pässwörd')
    const header = 'Basic ' + btoa(String.fromCharCode(...bytes))
    expect(basicAuthGate(req(header), { AUTH_USER: 'admin', AUTH_PASS: 'pässwörd' })).toBeNull()
  })
})
