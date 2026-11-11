#!/usr/bin/env node
/**
 * Formy server-message scan.
 *
 * Finds places that put a server's `message` on a reader's screen without
 * asking whether it is fit to read.
 *
 * WHY THIS EXISTS
 *
 * Almost every failure path in a Nuxt app is written the same way:
 *
 *     alert.error(error?.data?.message || t('some.fallback'))
 *
 * which reads as "prefer the specific message, fall back to the generic one".
 * That is the right instinct and the wrong condition, because the messages a
 * server sends are two different things wearing the same shape:
 *
 *   - copy this product wrote, for this situation, in the reader's language —
 *     "הטופס הזה נסגר", "לא נותרו בקשות במסלול" — which is strictly better
 *     than any generic fallback, and
 *   - whatever the framework says when something breaks. Laravel answers an
 *     unhandled exception with `{"message": "Server Error"}`, a 403 with
 *     "This action is unauthorized.", and a throttled request with "Too Many
 *     Attempts." Anything that reaches the exception handler ends up in that
 *     same field, including strings never written for a reader at all — an SQL
 *     error, a driver message, a stack-adjacent detail.
 *
 * `||` cannot tell them apart, because both are non-empty strings. So on the
 * day a server actually breaks — the day the message matters most — a
 * Hebrew-speaking business owner is shown two English words with no punctuation
 * and no indication of what to do, and a respondent halfway through someone's
 * form is shown the same. `lib/server-message.js` is the discriminator: our
 * copy contains Hebrew, framework English does not.
 *
 * This has been fixed three times now — once in the AI chat, once across a
 * dozen call sites, and once more across seven including the public form
 * submit — and each time the next one was written the old way, because nothing
 * was watching. This is what watches.
 *
 * WHAT COUNTS AS A HIT
 *
 * Only a relay that reaches a *reader*. Recording `error.message` into a log
 * payload, a Sentry breadcrumb or an analytics property is not a hit: nobody
 * reads it in a toast, and suppressing it there would destroy the diagnostic.
 * The sink list below is the whole definition.
 *
 * Usage:
 *   node scripts/server-message-scan.mjs            # report
 *   node scripts/server-message-scan.mjs --max 0    # ratchet, exits non-zero
 *   node scripts/server-message-scan.mjs --json
 */

import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT = resolve(ROOT, 'client')

/**
 * Sinks that put a string in front of a person.
 *
 * `alert.*` and `useAlert().*` are the toast; the `*Error`/`*Message` refs are
 * the inline panels forms and wizards render; `fail(` is the AI generators'
 * shared error callback. Each is matched as a call or an assignment on the same
 * line as the relay, which is how every one of them is written.
 */
const SINKS = [
  /\balert\s*\.\s*(?:error|warning)\s*\(/,
  /\buseAlert\(\)\s*\.\s*(?:error|warning)\s*\(/,
  /\bfail\s*\(/,
  /\b\w*(?:[eE]rror|[mM]essage|[sS]tatus)\w*\s*\.\s*value\s*=/,
  /\b\w*(?:[eE]rror|[mM]essage)\w*\s*=\s*(?!.*=>)/,
]

/**
 * Reading `.message` off something error-shaped, with a fallback.
 *
 * The fallback is what makes it a relay rather than a rethrow: the author has
 * already written the sentence they want when there is nothing better, and the
 * question is only whether the server's string is better.
 */
const RELAY = /(?:error|err|e|data|_data|response|responseIntent|errorResponse|result)\b[\w$?.[\]'"]*\.\s*message\s*(?:\|\||\?\?)/

const IGNORE_LINE = [
  /readableServerMessage|readableMessage\(/, // already discriminated
  /^\s*(?:\/\/|\/\*|\*)/,            // comment
  /console\.(?:log|warn|error|debug)/,
  /logEvent|logEditorEvent|addBreadcrumb|captureException|captureMessage/,
]

/**
 * Lines that read `.message` but are not relaying a *server* message.
 *
 * Each is a native `Error` or an SDK's own error object, where the string is
 * either a programming detail or copy the vendor wrote for this exact
 * situation. Running them through the Hebrew discriminator would not make them
 * safer; it would delete them, and two of these are load-bearing.
 */
const EXEMPT = [
  {
    file: 'composables/components/useComponentRegistry.js',
    why: 'the native Error message is matched against Vite chunk-load strings; suppressing it disables stale-deploy recovery',
  },
  {
    file: 'lib/forms/composables/useFormPayment.js',
    why: "Stripe.js returns its own localized card errors on result.error; they are the best copy available and never touch our server",
  },
  {
    file: 'composables/components/stripe/useStripeElements.js',
    why: 'same Stripe client-side error object as above',
  },
  {
    file: 'pages/pro-offer/[token].vue',
    why: 'success message, not a failure: an empty fallback would silently drop the confirmation',
  },
]

const listFiles = () =>
  execFileSync(
    'git',
    ['ls-files', 'components/**/*.vue', 'components/**/*.js', 'pages/**/*.vue', 'composables/**/*.js', 'composables/**/*.vue', 'stores/**/*.js', 'lib/**/*.js', 'api/**/*.js'],
    { cwd: CLIENT, encoding: 'utf8' },
  ).trim().split('\n').filter(Boolean)

/**
 * Surfaces, ordered by how little the reader chose to be there. A respondent
 * did not sign up for Formy and may not read English at all; a staff member
 * administering the backoffice is the one reader an English fault string
 * genuinely helps.
 */
const surfaceOf = (file) => {
  if (/^components\/(open\/forms|forms|landing)\/|^pages\/(forms|signing)\//.test(file)) return 'respondent'
  if (/^components\/backoffice\/|^pages\/admin|^components\/pages\/admin\/|^components\/tools\//.test(file)) return 'staff'
  return 'owner'
}

const scan = () => {
  const hits = []
  for (const file of listFiles()) {
    let source
    try {
      source = readFileSync(resolve(CLIENT, file), 'utf8')
    } catch {
      continue
    }
    source.split('\n').forEach((line, index) => {
      if (IGNORE_LINE.some(re => re.test(line))) return
      if (!RELAY.test(line)) return
      if (!SINKS.some(re => re.test(line))) return
      const exemption = EXEMPT.find(entry => entry.file === file)
      hits.push({
        file,
        line: index + 1,
        text: line.trim().slice(0, 160),
        surface: surfaceOf(file),
        exempt: exemption ? exemption.why : null,
      })
    })
  }
  return hits
}

const args = process.argv.slice(2)
const maxIndex = args.indexOf('--max')
const max = maxIndex === -1 ? null : Number(args[maxIndex + 1])
const asJson = args.includes('--json')

const hits = scan()
// Staff-only surfaces are reported but not ratcheted: the backoffice reader is
// the one person a raw framework message actually helps, and they can act on it.
const counted = hits.filter(hit => hit.surface !== 'staff' && !hit.exempt)

if (asJson) {
  console.log(JSON.stringify({ hits, counted: counted.length }, null, 2))
} else {
  const exemptCount = hits.filter(hit => hit.exempt).length
  console.log(`Formy server-message scan — ${counted.length} reader-facing relay(s), ${hits.length} total (${exemptCount} exempt)\n`)
  for (const surface of ['respondent', 'owner', 'staff']) {
    const group = hits.filter(hit => hit.surface === surface)
    if (group.length === 0) continue
    console.log(`${surface} (${group.length})${surface === 'staff' ? ' — reported, not ratcheted' : ''}:`)
    for (const hit of group) {
      console.log(`  ${hit.file}:${hit.line}${hit.exempt ? '  [exempt]' : ''}\n      ${hit.text}`)
      if (hit.exempt) console.log(`      ↳ ${hit.exempt}`)
    }
    console.log('')
  }
}

if (max !== null) {
  if (counted.length > max) {
    console.error(
      `server-message-scan: FAIL — ${counted.length} reader-facing relay(s) exceed the ratchet of ${max}.\n`
      + 'Route the message through readableServerMessage() from lib/server-message.js,\n'
      + 'which relays product copy and suppresses framework English.',
    )
    process.exit(1)
  }
  console.log(`server-message-scan: OK — ${counted.length} hits within ratchet threshold ${max}.`)
}
