/**
 * The first-party Google Fonts proxy must not live under @nuxt/fonts' prefix.
 *
 * @nuxt/fonts registers its asset prefix (default `/_fonts`) as a Nitro public
 * directory without fallthrough. Any route under it is shadowed: the static
 * handler answers 404 before Nitro routes run. That is how `/_fonts/css`
 * returned 404 in production while it appeared to be shipped, and every
 * legacy free-text form font silently fell back to Rubik.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { formFontStylesheetUrl } from '../../lib/forms/form-typography.js'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const config = read('nuxt.config.ts')
const fontsPrefix = config.match(/fonts:\s*\{[\s\S]*?assets:\s*\{[\s\S]*?prefix:\s*['"]([^'"]+)['"]/)?.[1] ?? '/_fonts'

describe('font proxy route', () => {
  it('sits outside the @nuxt/fonts public asset prefix', () => {
    expect(existsSync(join(process.cwd(), 'server/routes/_font-proxy/css.get.ts'))).toBe(true)
    expect(existsSync(join(process.cwd(), 'server/routes/_font-proxy/s.get.ts'))).toBe(true)
    expect(existsSync(join(process.cwd(), `server/routes${fontsPrefix}`))).toBe(false)
  })

  it('is what every caller and the binary rewrite point at', () => {
    const url = formFontStylesheetUrl('Open Sans')
    expect(url?.startsWith('/_font-proxy/css?')).toBe(true)
    expect(url?.startsWith(`${fontsPrefix}/`)).toBe(false)
    expect(read('server/routes/_font-proxy/css.get.ts')).toContain('`/_font-proxy/s?u=')
    expect(read('components/open/editors/FontCard.vue')).toContain('/_font-proxy/css?')
    expect(config).toContain("'/_font-proxy/css':")
    expect(config).toContain("'/_font-proxy/s':")
  })
})
