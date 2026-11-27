#!/usr/bin/env node
// Checks a signing report dataset before anyone publishes it (SEO + GEO plan
// item #39), and optionally writes it into the repository unchanged.
//
//   node scripts/reports/check-report-dataset.mjs <result.json>          # review
//   node scripts/reports/check-report-dataset.mjs <result.json> --write  # then commit
//
// <result.json> is what infra/prod-readonly/run.sh wrote for
// snippets/signing-report-dataset.php: the complete run, with its read-only
// session marker, not a bare dataset. It prints the period, what was
// published and suppressed, every rule the dataset breaks
// (client/lib/reports/signing-report.js) and the SHA-256 of the file it would
// commit, which is what Tomer approves (dataApproval.sha256). Exits 1 on any
// problem. --write saves a publishable dataset, and only that, as
// client/data/reports/datasets/<slug>.json. docs/reports/README.md is the runbook.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SIGNING_REPORT_METRICS, signingReportDatasetProblems } from '../../lib/reports/signing-report.js'

const [input, ...flags] = process.argv.slice(2)
if (!input || flags.some((flag) => flag !== '--write')) {
  console.error('usage: node scripts/reports/check-report-dataset.mjs <result.json> [--write]')
  process.exit(2)
}

const run = JSON.parse(readFileSync(input, 'utf8'))
if (run?._run?.completed !== true || run?.meta?.read_only_session !== true || !run?.dataset) {
  console.error('Not a complete read-only production run (infra/prod-readonly/run.sh output with meta, dataset and _run); run it again rather than trusting part of it.')
  process.exit(1)
}
if (run.dataset.exit !== 0) {
  console.error(`The command did not finish (exit ${run.dataset.exit}): ${JSON.stringify(run.dataset.result).slice(0, 600)}`)
  process.exit(1)
}
const dataset = run.dataset.result
console.log(`run: ${run.meta.now} on ${run.meta.driver}, release ${run.meta.image_release ?? 'unknown'}`)

const metrics = dataset?.metrics || {}
const names = Object.keys(SIGNING_REPORT_METRICS)
const published = names.filter((name) => metrics[name]?.status === 'published')
console.log(`slug: ${dataset?.slug}  period: ${dataset?.period?.from} to ${dataset?.period?.to_exclusive} (exclusive)  generated: ${dataset?.generated_at}  environment: ${dataset?.environment}`)
console.log(`signatures: ${metrics.signature_type?.status === 'published' ? `${metrics.signature_type.n} in ${metrics.signature_type.workspaces} workspaces` : `suppressed (${metrics.signature_type?.reason})`}`)
console.log(`published metrics (${published.length}/${names.length}): ${published.join(', ') || 'none'}`)
console.log(`suppressed cells: ${Array.isArray(dataset?.suppressed) ? dataset.suppressed.length : '?'}`)

const problems = signingReportDatasetProblems(dataset)
if (problems.length) {
  console.log(`\nNOT publishable:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
// The exact bytes --write commits, and their hash: what Tomer approves.
const fileContents = `${JSON.stringify(dataset, null, 2)}\n`
const sha256 = createHash('sha256').update(fileContents).digest('hex')
console.log('\npublishable: every rule passes. Read every figure before you publish it.')
console.log(`sha256 of datasets/${dataset.slug}.json: ${sha256}`)

if (flags.includes('--write')) {
  const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const target = resolve(clientRoot, 'data/reports/datasets', `${dataset.slug}.json`)
  if (existsSync(target)) {
    console.error(`${target} exists; a published dataset is never overwritten. Use a new slug for a new edition.`)
    process.exit(1)
  }
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, fileContents)
  console.log(`wrote ${target}`)
}
