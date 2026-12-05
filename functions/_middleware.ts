// Cloudflare Pages Function that runs in front of every request (static files included).
// Set AUTH_USER and AUTH_PASS under Pages > Settings > Variables and Secrets (mark the password as a secret).
import { basicAuthGate, type AuthEnv } from '../web/basicAuth'

type Context = { request: Request; env: AuthEnv; next: () => Promise<Response> }

export const onRequest = async ({ request, env, next }: Context): Promise<Response> =>
  basicAuthGate(request, env) ?? next()
