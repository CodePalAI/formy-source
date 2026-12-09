/** Build-time settings. Nothing here is secret: it ships in the bundle. */
export const COMPONENT = __COMPONENT__
export const API_BASE = (import.meta.env.VITE_FORMY_API_BASE ?? '').replace(/\/$/, '')
export const APP_URL = (import.meta.env.VITE_FORMY_APP_URL ?? '').replace(/\/$/, '')
/**
 * Whether writes are limited to records marked "(דוגמה)". On in every
 * development build (the dev server and `--target dev`), which are tested
 * inside a real organization: there only an explicit
 * VITE_FIREBERRY_SAMPLE_ONLY=0 turns it off. Never in a production build,
 * whatever the flag says: it would refuse every write to real cards while a
 * smoke test on sample cards passed (scripts/build.mjs refuses such a build).
 */
export function sampleOnlyFrom(env: { DEV?: boolean; MODE?: string; VITE_FIREBERRY_SAMPLE_ONLY?: string }): boolean {
  if (env.MODE === 'production') return false
  const flag = env.VITE_FIREBERRY_SAMPLE_ONLY?.trim()
  if (flag === '0') return false
  if (flag === '1') return true
  return env.DEV === true || env.MODE === 'development'
}
export const SAMPLE_ONLY = sampleOnlyFrom(import.meta.env)
export const SAMPLE_MARK = '(דוגמה)'
/** The page that hosts the components (seen live: https://app.fireberry.com). */
export const HOST_ORIGIN = 'https://app.fireberry.com'
/**
 * Fireberry's own app hosts: one label under fireberry.com. Never another
 * app's component origin (1-<id>.apps.fireberry.com), which is two labels.
 */
export const HOST_ORIGIN_RE = /^https:\/\/(?!apps\.)[a-z0-9-]+\.fireberry\.com$/

export function isHostOrigin(origin: string): boolean {
  return HOST_ORIGIN_RE.test(origin) || DEV_HOST_ORIGINS.includes(origin)
}

export function appOrigin(): string | null {
  try {
    return new URL(APP_URL).origin
  } catch {
    return null
  }
}
/** The local stand-in for Fireberry (dev/fake-host), never in production. */
export const DEV_HOST_ORIGINS = import.meta.env.DEV ? ['http://localhost:5180'] : []
