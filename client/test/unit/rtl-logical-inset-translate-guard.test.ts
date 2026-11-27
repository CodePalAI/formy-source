import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/**
 * RTL centring guard: never pair a *logical* inset with a *physical* translate.
 *
 * Tailwind's `start-1/2` compiles to the logical `inset-inline-start: 50%`, which
 * flips to `right: 50%` under `dir="rtl"`. Tailwind's `-translate-x-1/2` compiles
 * to `translate: -50% ...`, which is **physical** — it always moves the element
 * leftwards, in both directions.
 *
 * In LTR the two agree and the element is centred. In RTL they fight: the
 * element's *right* edge is placed on the centre line and then shifted a further
 * half-width left, so it ends up off-centre by exactly one full element width.
 *
 * This app renders Hebrew (`dir="rtl"`) by default, so the broken direction is
 * the *primary* one. Measured with Playwright against the real compiled bundle:
 *
 *   - pricing "recommended" badge  -> 63.8px off-centre (a full badge width;
 *     visually hanging off the corner of the plan card)
 *   - required-field asterisk      -> 16px off-centre, landing entirely OUTSIDE
 *     its own 12px dot, so every required label rendered an empty red circle
 *     with a detached asterisk beside it
 *   - form-editor field toolbar    -> 142px off-centre and clipped past the
 *     field's edge
 *
 * The fix is one of:
 *   a) use the physical `left-1/2` so both halves of the pair are physical, or
 *   b) keep `start-1/2` and make the translate direction-aware with the
 *      `ltr:` / `rtl:` variants (required when a `lg:-start-*` override also
 *      exists, because a physical `left` would not be reset by a logical one).
 *
 * This guard statically scans the source so the pairing cannot come back.
 */

const clientRoot = resolve(__dirname, '../..')

const SCAN_DIRS = ['components', 'pages', 'layouts', 'lib', 'composables', 'app']
const SCAN_EXTS = ['.vue', '.js', '.ts', '.mjs']
const IGNORED_DIRS = new Set(['node_modules', '.nuxt', '.output', 'dist', 'coverage'])

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (SCAN_EXTS.some((ext) => full.endsWith(ext))) out.push(full)
  }
  return out
}

/**
 * A physical x-translate that applies unconditionally (i.e. is NOT scoped to a
 * single direction with the `ltr:`/`rtl:` variants). A bare `-translate-x-1/2`
 * is unconditional; `ltr:-translate-x-1/2` is not.
 */
const UNCONDITIONAL_X_TRANSLATE = /(?:^|[\s"'`])(-?translate-x-(?:1\/2|full))(?=[\s"'`]|$)/

/** A logical horizontal inset that resolves differently per direction. */
const LOGICAL_INSET = /(?:^|[\s"'`:])(?:-?(?:start|end)-(?:1\/2|full))(?=[\s"'`]|$)/

/**
 * Pull out things that look like class lists: the contents of any quoted string
 * that contains at least one whitespace-separated Tailwind-ish token. Scanning
 * whole lines would produce false pairings across unrelated attributes.
 */
function extractClassLists(source: string): string[] {
  const lists: string[] = []
  const stringLiteral = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g
  let match: RegExpExecArray | null
  while ((match = stringLiteral.exec(source)) !== null) {
    const value = match[2]
    if (value.includes('-') && /\s/.test(value)) lists.push(value)
  }
  return lists
}

describe('RTL guard: logical inset + physical translate', () => {
  const files = SCAN_DIRS.flatMap((dir) => walk(join(clientRoot, dir)))

  it('scans a meaningful number of source files', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it('never pairs a logical start-/end- inset with an unconditional physical translate-x', () => {
    const offenders: string[] = []

    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      // Cheap pre-filter so the expensive scan only runs on candidate files.
      if (!/(?:start|end)-(?:1\/2|full)/.test(source)) continue

      for (const list of extractClassLists(source)) {
        if (!LOGICAL_INSET.test(list)) continue
        const translate = list.match(UNCONDITIONAL_X_TRANSLATE)
        if (!translate) continue
        offenders.push(
          `${relative(clientRoot, file)}\n    logical inset + "${translate[1]}" in: ${list.trim().slice(0, 160)}`
        )
      }
    }

    expect(
      offenders,
      'Logical inset (start-/end-) paired with an unconditional physical translate-x is ' +
        'off-centre by a full element width under dir="rtl". Use "left-1/2 -translate-x-1/2", ' +
        'or keep the logical inset and scope the translate with ltr:/rtl: variants.\n\n' +
        offenders.join('\n\n')
    ).toEqual([])
  })

  it('detects the pattern it is meant to catch', () => {
    // Guard against the matcher silently rotting into a no-op.
    const broken = 'absolute -top-3 start-1/2 -translate-x-1/2 rounded-full'
    expect(LOGICAL_INSET.test(broken)).toBe(true)
    expect(UNCONDITIONAL_X_TRANSLATE.test(broken)).toBe(true)

    // Both accepted fixes must pass.
    const physicalFix = 'absolute -top-3 left-1/2 -translate-x-1/2 rounded-full'
    expect(LOGICAL_INSET.test(physicalFix)).toBe(false)

    const variantFix = 'absolute start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2'
    expect(LOGICAL_INSET.test(variantFix)).toBe(true)
    expect(UNCONDITIONAL_X_TRANSLATE.test(variantFix)).toBe(false)
  })
})
