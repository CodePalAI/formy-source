#!/usr/bin/env node
/**
 * Builds the OpenAPI spec formy.co.il serves at /api-reference/openapi.yaml
 * (server/assets/api-reference/openapi.yaml, sent as it is by
 * server/routes/api-reference/openapi.yaml.get.js) from the full spec the API
 * is tested against (docs/api-reference/openapi.yaml). It is a server asset,
 * not a file under public/: every top-level public folder costs each deploy two
 * of the 15 wildcard invalidations CloudFront allows in progress
 * (test/unit/how-to-videos.test.ts).
 *
 * The public copy is the full spec line for line, minus what Formy does not
 * publish yet (Tomer Gal, 2026-10-24): payments in forms, which have not
 * launched; the payment provider's test terminal and the staff-only flag for
 * it; and the Zapier pilot, whose app is private and whose access list is a
 * server setting. Self-hosting and licence terms are rewritten to what holds
 * on formy.co.il. Each step below must still match the full spec, so a moved
 * or renamed entry stops the build instead of reaching the public copy.
 *
 * test/unit/public-openapi.test.ts fails when the public copy is out of date,
 * and when anything about payments, staff, the terminal or the pilot is in it.
 *
 * Usage: node scripts/build-public-openapi.mjs [--check]
 *   --check exits 1 when the committed copy is out of date, without writing.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const SOURCE_PATH = path.resolve(clientRoot, '../docs/api-reference/openapi.yaml')
export const SERVED_PATH = path.resolve(clientRoot, 'server/assets/api-reference/openapi.yaml')

const ANSWER = ['paths', '/api/forms/{slug}/answer', 'post', 'responses']
const JSON_SCHEMA = ['content', 'application/json', 'schema']
const samplePayment = platform => ['paths', `/api/external/${platform}/submissions/recent`, 'get', 'responses', '200', ...JSON_SCHEMA, 'items', 'properties', 'payment']

/** Entries left out whole, by key path. `{ name }` picks an item of a list. */
export const REMOVALS = [
  // Payments in forms.
  [...ANSWER, '200', ...JSON_SCHEMA, 'properties', 'payment'],
  [...ANSWER, '422', ...JSON_SCHEMA, 'properties', 'code', 'example'],
  ['paths', '/open/forms/{id}/submissions', 'get', 'parameters', { name: 'payment_status' }],
  ['paths', '/open/forms/{id}/submissions/export', 'post', 'requestBody', ...JSON_SCHEMA, 'properties', 'payment_status'],
  samplePayment('make'),
  samplePayment('n8n'),
  samplePayment('activepieces'),
  ['components', 'schemas', 'Submission', 'properties', 'payment'],
  ['components', 'schemas', 'RespondentPayment'],
  ['components', 'schemas', 'IntegrationPayment'],
  ['components', 'schemas', 'SubmissionPayment'],
  ['components', 'schemas', 'Workspace', 'properties', 'payments_state'],
  ['components', 'schemas', 'Workspace', 'properties', 'has_payment_connections'],
  // The payment provider's test terminal, which only Formy staff may connect.
  ['components', 'schemas', 'Workspace', 'properties', 'can_use_payment_test_terminal'],
]

const at = (indent, ...lines) => lines.map(line => ' '.repeat(indent) + line).join('\n')

/** Text rewritten in place. Each `from` must be in the full spec exactly once. */
export const REWRITES = [
  // Payments in forms.
  {
    from: 'description: "Saved synchronously or accepted for processing; inspect processing_status. A response that owes a payment (a form whose `payment` block names a `provider`) is always saved synchronously and returns `payment` instead of redirect data: the respondent goes on to the payment page, and the thank-you page, its redirect and its PDF wait until Formy verifies the charge."',
    to: 'description: "Saved synchronously or accepted for processing; inspect processing_status."',
  },
  {
    from: 'description: "Validation error, or a payment form that cannot take this response"',
    to: 'description: "Validation error"',
  },
  {
    from: 'description: "Set by some refusals. A form with a payment block refuses with `payment_unavailable` when it cannot take payments right now, and with `payment_amount_unavailable` when the answers give no amount between ₪1 and ₪50,000. Nothing is saved in either case."',
    to: 'description: "Set by some refusals."',
  },
  {
    from: ' A payment block\'s field ID exports the response\'s verified payment as 11 columns in the block\'s place: `payment.status`, `payment.amount`, `payment.currency`, `payment.installments`, `payment.transaction_id`, `payment.approval_number`, `payment.card_last4`, `payment.card_brand`, `payment.document_number`, `payment.paid_at` and `payment.test_mode`.',
    to: '',
  },
  {
    from: at(16, 'empty. On a form with a payment block, a real sample carries', 'the response\'s `payment`, and a generated one an example of it.'),
    to: at(16, 'empty.'),
  },
  // The Zapier pilot: the app is private, and who may use it is a server setting.
  {
    from: at(16, 'Subscribes a Zap to a form: Formy\'s Zapier app calls this when a', 'Zap with its "New Form Submission" trigger is switched on.'),
    to: at(16, 'Subscribes a Zapier hook to a form when its Zap is switched on.'),
  },
  {
    from: at(16,
      'row. Requires `manage-integrations` ability. Until Formy\'s Zapier',
      'app is public, only workspaces with an admin owner whose verified',
      'email is on the install\'s pilot list may subscribe',
      '(`ZAPIER_PILOT_EMAILS`); others get `404` with',
      '`type: integration_unavailable`.'),
    to: at(16,
      'row. Requires `manage-integrations` ability. Answers `404` with',
      '`type: integration_unavailable` when Zapier is not available to',
      'the workspace.'),
  },
  {
    from: at(24, 'or (`type: integration_unavailable`) Formy\'s Zapier app is not open to', 'this workspace yet'),
    to: at(24, 'or (`type: integration_unavailable`) Zapier is not available to this', 'workspace'),
  },
  {
    from: at(16, 'Removes the `zapier` row delivering to this URL; Formy\'s Zapier', 'app calls it when the Zap is switched off or deleted. Scoped by'),
    to: at(16, 'Removes the `zapier` row delivering to this URL, for when the Zap is', 'switched off or deleted. Scoped by'),
  },
  {
    from: at(16, '(`404`, `type: integration_unavailable`) for a workspace Formy\'s', 'Zapier app is not open to yet.'),
    to: at(16, '(`404`, `type: integration_unavailable`) when Zapier is not', 'available to the workspace.'),
  },
  {
    from: 'description: Legacy endpoints for the Zapier integration.',
    to: 'description: Older copies of the Automation endpoints, kept so that existing connections keep working. There is no public Formy app in Zapier.',
  },
  // Self-hosting and licence terms that do not apply on formy.co.il.
  {
    from: 'Requires the effective team_invites entitlement: Basic and above when pricing is enabled, with 3 included account-wide seats on Basic and 10 on Pro. Additional active memberships are billed on eligible plans; pending invitations do not reserve or bill seats. Pricing-disabled Formy deployments resolve to Unlimited entitlements, without a two-user Community cap or upstream Enterprise license requirement. Any member cap from an existing active license still applies separately.',
    to: 'Requires a plan with team invitations: Basic and above, with 3 included account-wide seats on Basic and 10 on Pro. Additional active memberships are billed on eligible plans; pending invitations do not reserve or bill seats.',
  },
  {
    from: 'description: Forbidden, insufficient privileges, missing team-invitation entitlement, or active license member limit reached',
    to: 'description: Forbidden, insufficient privileges, or a plan without team invitations',
  },
]

const indentOf = line => line.length - line.trimStart().length
const isBlank = line => line.trim() === ''
const isComment = line => line.trimStart().startsWith('#')
const unquote = text => (/^(["']).*\1$/.test(text.trim()) ? text.trim().slice(1, -1) : text.trim())

function keyOf(line) {
  const text = line.trimStart()
  if (text.startsWith('- ') || text.startsWith('#')) return null
  const match = text.match(/^("[^"]*"|'[^']*'|[^"'#:\s][^:#]*?)\s*:(?:\s|$)/)
  return match ? unquote(match[1]) : null
}

function isListItem(line, wanted) {
  const text = line.trimStart()
  if (!text.startsWith('- ')) return false
  const [[key, value]] = Object.entries(wanted)
  const match = text.slice(2).match(/^([^:]+):\s*(.*)$/)
  return Boolean(match) && match[1].trim() === key && unquote(match[2]) === value
}

/** The line after an entry's last line, trailing blank lines left out. */
function entryEnd(lines, start) {
  const indent = indentOf(lines[start])
  let end = start + 1
  for (let i = start + 1; i < lines.length; i++) {
    if (isBlank(lines[i])) continue
    if (indentOf(lines[i]) <= indent) break
    end = i + 1
  }
  return end
}

/** Lines [start, end) of the entry at `keyPath`, or null when there is none. */
export function findEntry(lines, keyPath) {
  let from = 0
  let to = lines.length
  let parentIndent = -1
  let found = null
  for (const segment of keyPath) {
    const first = lines.slice(from, to).find(line => !isBlank(line) && !isComment(line))
    if (first === undefined || indentOf(first) <= parentIndent) return null
    const childIndent = indentOf(first)
    found = null
    for (let i = from; i < to; i++) {
      if (isBlank(lines[i]) || isComment(lines[i]) || indentOf(lines[i]) !== childIndent) continue
      if (typeof segment === 'string' ? keyOf(lines[i]) === segment : isListItem(lines[i], segment)) {
        found = i
        break
      }
    }
    if (found === null) return null
    parentIndent = childIndent
    from = found + 1
    to = entryEnd(lines, found)
  }
  return found === null ? null : { start: found, end: to }
}

const describe = keyPath => keyPath.map(segment => (typeof segment === 'string' ? segment : JSON.stringify(segment))).join(' › ')

export function buildPublicOpenApi(source) {
  const lines = source.split('\n')
  for (const keyPath of REMOVALS) {
    const entry = findEntry(lines, keyPath)
    if (!entry) {
      throw new Error(`build-public-openapi: ${describe(keyPath)} is no longer in docs/api-reference/openapi.yaml. Update REMOVALS in scripts/build-public-openapi.mjs.`)
    }
    lines.splice(entry.start, entry.end - entry.start)
  }

  let text = lines.join('\n')
  for (const { from, to } of REWRITES) {
    const count = text.split(from).length - 1
    if (count !== 1) {
      throw new Error(`build-public-openapi: expected "${from.trim().slice(0, 70)}…" once in docs/api-reference/openapi.yaml, found it ${count} times. Update REWRITES in scripts/build-public-openapi.mjs.`)
    }
    text = text.replace(from, () => to)
  }

  const built = text.split('\n')
  const dangling = [...new Set([...text.matchAll(/\$ref:\s*["']?#\/components\/schemas\/([\w.-]+)/g)].map(match => match[1]))]
    .filter(name => !findEntry(built, ['components', 'schemas', name]))
  if (dangling.length > 0) {
    throw new Error(`build-public-openapi: the public copy still refers to ${dangling.join(', ')}, which it leaves out.`)
  }
  return text
}

// process.argv[1] is undefined under some test runners, so guard before comparing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const built = buildPublicOpenApi(readFileSync(SOURCE_PATH, 'utf8'))
  const relative = path.relative(clientRoot, SERVED_PATH)
  if (process.argv.includes('--check')) {
    let current = null
    try {
      current = readFileSync(SERVED_PATH, 'utf8')
    }
    catch {
      current = null
    }
    if (current !== built) {
      console.error(`${relative} is out of date: run \`npm run api-reference:build\` in client/.`)
      process.exit(1)
    }
    console.log(`${relative} is up to date.`)
  }
  else {
    mkdirSync(path.dirname(SERVED_PATH), { recursive: true })
    writeFileSync(SERVED_PATH, built)
    console.log(`Wrote ${relative}.`)
  }
}
