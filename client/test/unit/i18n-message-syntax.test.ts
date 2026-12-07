import { describe, expect, it } from 'vitest'
import { baseCompile } from '@intlify/message-compiler'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

/**
 * Every locale string is a vue-i18n *message format*, not plain text, so
 * `@`, `{`, `}`, `|` and `$` are operators. A literal one must be escaped
 * as `{'@'}`. `unplugin-vue-i18n` pre-compiles these at build time and
 * aborts the whole Nuxt build on the first malformed message.
 *
 * Neither `npm run lint` nor the rest of `npm run test` compiles messages,
 * and CI's frontend job never runs `nuxt build` — so a bad `@` used to sail
 * through every check and only surfaced when the deploy's Docker build
 * failed, after CI had already gone green. This test closes that gap in the
 * cheap suite.
 */

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }

function flattenLeaves(obj: Json, prefix = ''): Array<[string, string]> {
  if (typeof obj === 'string') return [[prefix, obj]]
  if (obj === null || typeof obj !== 'object') return []

  if (Array.isArray(obj)) {
    return obj.flatMap((value, index) => flattenLeaves(value, `${prefix}.${index}`))
  }

  return Object.keys(obj).flatMap((key) =>
    flattenLeaves((obj as Record<string, Json>)[key], prefix ? `${prefix}.${key}` : key),
  )
}

const locales: Array<[string, Json]> = [
  ['en.json', en as Json],
  ['he.json', he as Json],
]

describe('i18n message syntax', () => {
  it.each(locales)('every message in %s compiles', (name, tree) => {
    const failures: string[] = []

    for (const [path, message] of flattenLeaves(tree)) {
      baseCompile(message, {
        onError: (error) => {
          failures.push(
            `${name} :: ${path}\n    code ${error.code}: ${error.message}\n    value: ${JSON.stringify(message)}`,
          )
        },
      })
    }

    expect(
      failures,
      `Malformed vue-i18n message(s). Literal "@", "{", "}", "|" and "$" must be escaped, e.g. {'@'}.\n\n${failures.join('\n\n')}`,
    ).toEqual([])
  })

  it('rejects an unescaped @, proving the compiler check is live', () => {
    const errors: number[] = []
    baseCompile('press the @ button', { onError: (error) => errors.push(error.code) })

    expect(errors.length).toBeGreaterThan(0)
  })
})
