// Where the handbook lives, and the only way an address to it is ever built. Imported by both the main process
// (IPC `handbook:open`) and the renderer, so the rule for what may be opened is written once.

/** Fill in once the handbook's own Cloudflare Pages project exists. While empty, the app shows no handbook links. */
export const HANDBOOK_ORIGIN: string = 'https://ledgr-handbook.pages.dev'

export type HandbookLanguage = 'id' | 'en'

// "/" or lowercase segments joined by "/" or "-", optionally one "#anchor". No query, no "//", no "..", no scheme.
const PATH = /^\/(?:[a-z0-9]+(?:[-/][a-z0-9]+)*)?(?:#[a-z0-9-]+)?$/

export function isValidHandbookPath(path: unknown): path is string {
  return typeof path === 'string' && PATH.test(path)
}

/**
 * The address of a handbook page, or null when the handbook has no address yet or the path is not a plain
 * handbook path. `language` is accepted for later: there is only an Indonesian edition, so it changes nothing yet.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept for the future English edition
export function handbookUrl(path: string, _language: HandbookLanguage = 'id', origin: string = HANDBOOK_ORIGIN): string | null {
  if (!origin || !isValidHandbookPath(path)) return null
  return origin.replace(/\/+$/, '') + path
}
