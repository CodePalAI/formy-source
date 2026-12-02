#!/usr/bin/env node
/**
 * Verdict-1 products: every clause of the public content that names one is listed, with its reason, in
 * client/test/support/verdict-one-mentions.json (lane H, batch H1c; docs/seo/decision-log/
 * 2026-11-20-compare-h1c-out-of-lane-facts.md). A verdict-1 product's terms bar the use itself, so no page states a
 * figure or a product fact of it; its name may appear nominatively, or to say a page does not cover it.
 *
 * Usage:
 *   node scripts/check-verdict-one-mentions.mjs           check; exits 1 on an unlisted, stale or invalid entry
 *   node scripts/check-verdict-one-mentions.mjs --write   rebuild the list: new clauses get kind "TODO", which the
 *                                                         check rejects until you write the kind and the reason
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  MENTION_KINDS,
  compareWithAllowlist,
  rebuildAllowlist,
  scanVerdictOneMentions,
} from '../client/lib/seo/verdict-one-mentions.mjs'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const allowlistPath = path.join(repoRoot, 'client/test/support/verdict-one-mentions.json')
const allowlist = JSON.parse(readFileSync(allowlistPath, 'utf8'))
const found = scanVerdictOneMentions(repoRoot)

if (process.argv.includes('--write')) {
  const rebuilt = rebuildAllowlist(found, allowlist)
  writeFileSync(allowlistPath, `${JSON.stringify(rebuilt, null, 2)}\n`)
  const todo = rebuilt.mentions.filter(entry => entry.kind === 'TODO').length
  console.log(`[verdict-one] wrote ${rebuilt.mentions.length} clauses to ${path.relative(repoRoot, allowlistPath)}; ${todo} need a kind and a reason.`)
  process.exit(0)
}

const { unlisted, stale, invalid } = compareWithAllowlist(found, allowlist)
const show = entry => `  ${entry.file}: "${entry.clause.length > 160 ? `${entry.clause.slice(0, 160)}…` : entry.clause}"`
if (unlisted.length || stale.length || invalid.length) {
  if (unlisted.length) {
    console.error(`[verdict-one] ${unlisted.length} clause(s) name a verdict-1 product and are not listed:`)
    for (const entry of unlisted) console.error(show(entry))
  }
  if (stale.length) {
    console.error(`[verdict-one] ${stale.length} listed clause(s) are no longer in the content:`)
    for (const entry of stale) console.error(show(entry))
  }
  if (invalid.length) {
    console.error(`[verdict-one] ${invalid.length} listed clause(s) lack a kind (${Object.keys(MENTION_KINDS).join(', ')}) or a reason:`)
    for (const entry of invalid) console.error(show(entry))
  }
  console.error(`[verdict-one] What to do (the policy: docs/seo/decision-log/2026-11-20-compare-h1c-out-of-lane-facts.md, section "The site-wide guard"; the verdicts: docs/competitive/hosts.md):
  1. A clause that states a fact about one of these products (what it can or cannot do, its plans, prices, limits, languages, behaviour or numbers): remove the fact. Their terms bar the use, so no page states it.
  2. A clause that only names one: run \`node scripts/check-verdict-one-mentions.mjs --write\` from the repository root. It adds each new clause to client/test/support/verdict-one-mentions.json with kind "TODO" and drops the stale ones.
  3. In that file, give each TODO entry a kind, "nominative" (the platform a Formy integration connects to, Formy's own card, a step or menu a reader clicks, an import source, a view style, a switching page's subject, an employer) or "not-covered" (named only to say the page does not cover it), and a "why" in a few words. A third kind, "ruling", is only for a fact the coordinator kept by a dated ruling while a person checks it: it also needs "ruling" { "by", "at", "cites": ["file:line"] }, "check" (what is checked, and by whom) and "reviewBy" (YYYY-MM-DD). Then run the check again.`)
  process.exit(1)
}
console.log(`[verdict-one] OK: ${found.length} clauses name a verdict-1 product, each listed with its reason.`)
