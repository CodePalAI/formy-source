#!/usr/bin/env node
/**
 * Formy plural scan.
 *
 * Finds pluralized locale messages whose branches cannot be selected by the
 * plural rule that actually picks them.
 *
 * WHY THIS EXISTS
 *
 * vue-i18n splits a message on `|` and chooses a branch with a rule that is
 * the same for every locale unless one is registered explicitly. We register
 * none (see `client/i18n/i18n.config.ts`), so the default applies everywhere:
 *
 *     2 branches:  count === 1        -> 0, everything else -> 1
 *     3 branches:  count === 0        -> 0, count === 1     -> 1, >= 2 -> 2
 *     4+ branches: index is capped at 2 — the rest are unreachable
 *
 * That rule has a slot for zero, a slot for one, and a slot for "two or more".
 * It has no slot that means *exactly two*. Hebrew does: יומיים, שבועיים,
 * חודשיים, שנתיים, שעתיים, פעמיים are dual forms, correct for two and wrong
 * for every other number. A translator who reaches for one is writing a branch
 * the rule can never hand exactly two items, so it renders against the wrong
 * count — silently, because a wrong-but-grammatical Hebrew sentence looks fine
 * in a diff and in a screenshot.
 *
 * This is not hypothetical. `admin.backoffice.lookup.grant_plan_duration_*`
 * shipped as `יום אחד | יומיים | {count} ימים`, which reads as
 * zero/one/many to the rule: a one-month grant rendered "חודשיים" — two months
 * — in the confirmation an operator reads before granting a free plan. The
 * English `1 month | {count} months` beside it was correct, so the defect was
 * visible only in the language every customer actually reads.
 *
 * WHAT COUNTS AS A HIT
 *
 * Only messages that are pluralized (contain `|`). A dual form in a fixed
 * label is just a word — `grant_plan_preset_two_weeks: "שבועיים"` is correct
 * and stays correct, because nothing selects a branch of it.
 *
 * Usage:
 *   node scripts/plural-scan.mjs            # report
 *   node scripts/plural-scan.mjs --max 0    # ratchet, exits non-zero
 *   node scripts/plural-scan.mjs --json
 */

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LANG_DIR = resolve(ROOT, 'client/i18n/lang')

/**
 * Hebrew dual forms: correct for exactly two, wrong for anything else.
 * Hebrew glues its prepositions to the word (בשבועיים, לחודשיים, כיומיים),
 * so these are matched as substrings rather than as whole words.
 */
const DUAL_FORMS = ['יומיים', 'שבועיים', 'חודשיים', 'שנתיים', 'שעתיים', 'פעמיים', 'דקתיים']

/** The most branches the default plural rule can ever address. */
const MAX_ADDRESSABLE_BRANCHES = 3

const flatten = (value, prefix = '', out = {}) => {
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (child && typeof child === 'object' && !Array.isArray(child)) flatten(child, path, out)
    else out[path] = child
  }
  return out
}

const scan = () => {
  const hits = []
  for (const file of readdirSync(LANG_DIR).filter(name => name.endsWith('.json')).sort()) {
    const locale = file.replace(/\.json$/, '')
    const messages = flatten(JSON.parse(readFileSync(resolve(LANG_DIR, file), 'utf8')))
    for (const [key, value] of Object.entries(messages)) {
      if (typeof value !== 'string') continue
      const branches = value.split('|')
      if (branches.length < 2) continue

      if (branches.length > MAX_ADDRESSABLE_BRANCHES) {
        hits.push({
          locale,
          key,
          value,
          reason: `${branches.length} branches, but the plural rule can only address ${MAX_ADDRESSABLE_BRANCHES} — the rest never render`,
        })
      }

      const dual = DUAL_FORMS.find(form => value.includes(form))
      if (dual) {
        hits.push({
          locale,
          key,
          value,
          reason: `dual form "${dual}" in a pluralized message — no branch is selected for exactly two, so it renders against the wrong count`,
        })
      }
    }
  }
  return hits
}

const args = process.argv.slice(2)
const maxIndex = args.indexOf('--max')
const max = maxIndex === -1 ? null : Number(args[maxIndex + 1])
const asJson = args.includes('--json')

const hits = scan()

if (asJson) {
  console.log(JSON.stringify({ hits, counted: hits.length }, null, 2))
} else {
  console.log(`Formy plural scan — ${hits.length} unselectable branch(es)\n`)
  for (const hit of hits) {
    console.log(`  ${hit.locale}.json  ${hit.key}\n      ${hit.value}\n      ↳ ${hit.reason}`)
  }
  if (hits.length) console.log('')
}

if (max !== null) {
  if (hits.length > max) {
    console.error(
      `plural-scan: FAIL — ${hits.length} unselectable branch(es) exceed the ratchet of ${max}.\n`
      + 'Write plural messages as "one | many" or "zero | one | many", and keep dual\n'
      + 'forms out of them: the default vue-i18n rule has no branch for exactly two.',
    )
    process.exit(1)
  }
  console.log(`plural-scan: OK — ${hits.length} hits within ratchet threshold ${max}.`)
}
