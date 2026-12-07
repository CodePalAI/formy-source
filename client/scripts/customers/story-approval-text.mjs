#!/usr/bin/env node
// Prints a customer story (SEO + GEO plan item #40) the way the business
// approves it, before anyone publishes it.
//
//   node scripts/customers/story-approval-text.mjs <story.json>
//
// It prints every rule the story breaks (lib/customers/customer-story.js),
// then the exact text to send to the business for written approval, then the
// SHA-256 of that text. After the business approves that text, record the
// hash as consent.textSha256 and the day as consent.textApprovedOn. Any later
// edit changes the hash, and test/unit/customer-stories.test.ts fails until
// the business approves the new text. Exits 1 on any problem.
// docs/customers/README.md is the runbook.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { customerStoryApprovalText, customerStoryProblems } from '../../lib/customers/customer-story.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'

const [input] = process.argv.slice(2)
if (!input) {
  console.error('usage: node scripts/customers/story-approval-text.mjs <story.json>')
  process.exit(2)
}

const story = JSON.parse(readFileSync(input, 'utf8'))
const knownCapabilities = new Set(CAPABILITY_ROWS.map((row) => row.id))
// The hash is not known before approval, so a draft may still lack it.
const problems = customerStoryProblems(story, { knownCapabilities })
  .filter((problem) => !problem.startsWith('consent.textSha256') && !problem.startsWith('consent.textApprovedOn is the day'))

const names = new Map(CAPABILITY_ROWS.map((row) => [row.id, row.name]))
const text = customerStoryApprovalText(story)

console.log('--- the text the business approves (send it as it is) ---')
console.log(text)
console.log('--- the capabilities, as the page names them ---')
for (const id of story?.story?.built?.capabilities || []) console.log(`${id}: ${names.get(id) ?? 'UNKNOWN'}`)
console.log('')
console.log(`textSha256: ${createHash('sha256').update(text, 'utf8').digest('hex')}`)

if (problems.length) {
  console.error('')
  console.error('This story cannot be published yet:')
  for (const problem of problems) console.error(`- ${problem}`)
  process.exit(1)
}
