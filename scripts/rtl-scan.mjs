#!/usr/bin/env node
/**
 * Formy RTL scanner
 * -----------------
 * Walks the Nuxt client tree and reports Tailwind utility classes that use
 * physical (LTR-biased) directions without an `ltr:`/`rtl:` partner or a
 * logical equivalent (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`,
 * `text-start`, `text-end`, `border-s`, `border-e`, `rounded-s-…`).
 *
 * Used during the "Hebrew-only product hardening" seam to surface visual
 * regressions where the layout silently drifts back to LTR. Mirrors the
 * shape of `i18n-scan.mjs`: emits a human-readable report (or JSON), and
 * can be ratcheted in CI via `--max N`.
 *
 * Usage:
 *   node scripts/rtl-scan.mjs [--json] [--max N]
 *
 * Without --max, the script always exits 0 (informational). With --max N,
 * it exits non-zero when the candidate count exceeds N. The Formy CI
 * pipeline pins this to the current baseline and only ever lowers it.
 */

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const argv = process.argv.slice(2)
const args = new Set(argv)
const asJson = args.has('--json')
const maxIdx = argv.indexOf('--max')
const maxAllowed = maxIdx >= 0 && argv[maxIdx + 1] ? Number(argv[maxIdx + 1]) : null

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const clientDir = path.join(repoRoot, 'client')

const SCAN_ROOTS = [
  'components',
  'pages',
  'layouts',
].map((r) => path.join(clientDir, r))

const INCLUDE_EXT = new Set(['.vue'])

// Physical-direction Tailwind utilities. Each entry's regex must match the
// *bare* utility (after variant prefixes are stripped). The `logical`
// suggestion is shown in the report so contributors know how to fix it.
const PHYSICAL_RULES = [
  { id: 'pl', regex: /^-?pl-/, logical: 'ps-' },
  { id: 'pr', regex: /^-?pr-/, logical: 'pe-' },
  { id: 'ml', regex: /^-?ml-/, logical: 'ms-' },
  { id: 'mr', regex: /^-?mr-/, logical: 'me-' },
  { id: 'left', regex: /^-?left-/, logical: 'start-' },
  { id: 'right', regex: /^-?right-/, logical: 'end-' },
  { id: 'text-left', regex: /^text-left$/, logical: 'text-start' },
  { id: 'text-right', regex: /^text-right$/, logical: 'text-end' },
  { id: 'border-l', regex: /^border-l(?:-|$)/, logical: 'border-s' },
  { id: 'border-r', regex: /^border-r(?:-|$)/, logical: 'border-e' },
  { id: 'rounded-l', regex: /^rounded-l(?:-|$)/, logical: 'rounded-s' },
  { id: 'rounded-r', regex: /^rounded-r(?:-|$)/, logical: 'rounded-e' },
  { id: 'rounded-tl', regex: /^rounded-tl(?:-|$)/, logical: 'rounded-ss' },
  { id: 'rounded-tr', regex: /^rounded-tr(?:-|$)/, logical: 'rounded-se' },
  { id: 'rounded-bl', regex: /^rounded-bl(?:-|$)/, logical: 'rounded-es' },
  { id: 'rounded-br', regex: /^rounded-br(?:-|$)/, logical: 'rounded-ee' },
  { id: 'origin-left', regex: /^origin-left$/, logical: 'origin-start' },
  { id: 'origin-right', regex: /^origin-right$/, logical: 'origin-end' },
  // translate-x is intentionally omitted: the value sign already encodes
  // the visual direction, and `rtl:translate-x-…` flips are common.
]

// Variant prefixes that indicate the author has already opted into
// directional handling. If any token segment is `ltr`, `rtl`, `ltr-only`,
// or `rtl-only`, the token is considered safe. The `*-only` variants are
// Formy-specific (`@custom-variant ltr-only (&:where(:dir(ltr)))` in
// `client/css/app.css`) and resolve to the same intent.
const DIRECTION_VARIANT = /(?:^|:)(?:ltr|rtl)(?:-only)?:/

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      walk(full, acc)
    } else if (INCLUDE_EXT.has(path.extname(entry.name))) {
      acc.push(full)
    }
  }
  return acc
}

// Extract candidate class strings from a Vue line.
//
// We pick up:
//   - class="…literal…"
//   - :class="'…literal…'"        (single quoted string inside binding)
//   - :class="`…literal…`"        (template literal inside binding)
//   - object keys in :class="{ 'pl-4': cond }" — by also scanning the full
//     binding value with the same tokenizer, since Tailwind class names
//     never contain ':' outside variant prefixes anyway.
//
// False positives are expected on this script — same contract as i18n-scan.
function extractClassChunks(line) {
  const chunks = []
  // Plain class="..."
  const classAttr = /\bclass="([^"]*)"/g
  let m
  while ((m = classAttr.exec(line)) !== null) {
    chunks.push(m[1])
  }
  // :class="..." — grab whatever's inside, then we'll tokenize loosely.
  const dynClass = /\s:class="([^"]*)"/g
  while ((m = dynClass.exec(line)) !== null) {
    chunks.push(m[1])
  }
  return chunks
}

// Strip variant prefixes (segments ending in `:`) and arbitrary-value
// brackets, returning the bare utility for matching.
function bareUtility(token) {
  // Drop arbitrary value brackets like `pl-[10px]` -> `pl-`.
  const noBrackets = token.replace(/\[[^\]]*\]/g, '')
  const segments = noBrackets.split(':')
  return segments[segments.length - 1]
}

function tokenize(chunk) {
  // Tokens are whitespace-separated. Strip object-syntax punctuation and
  // quotes so keys in `:class="{ 'pl-4': cond }"` come through cleanly.
  return chunk
    .split(/[\s,{}]+/)
    .map((t) => t.replace(/^['"`]|['"`]$/g, '').replace(/['"`:]+$/g, ''))
    .filter(Boolean)
}

function scanFile(file) {
  const content = fs.readFileSync(file, 'utf8')
  const lines = content.split(/\r?\n/)
  const hits = []
  // Skip <style> blocks — they're CSS, not Tailwind utility soup.
  let inStyle = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/<style\b/i.test(line)) inStyle = true
    if (inStyle) {
      if (/<\/style>/i.test(line)) inStyle = false
      continue
    }

    const chunks = extractClassChunks(line)
    if (chunks.length === 0) continue

    for (const chunk of chunks) {
      for (const token of tokenize(chunk)) {
        if (DIRECTION_VARIANT.test(token)) continue
        const bare = bareUtility(token)
        for (const rule of PHYSICAL_RULES) {
          if (rule.regex.test(bare)) {
            hits.push({
              file: path.relative(repoRoot, file),
              line: i + 1,
              kind: rule.id,
              token,
              suggest: rule.logical,
            })
            break
          }
        }
      }
    }
  }
  return hits
}

function main() {
  const files = SCAN_ROOTS.flatMap((root) => walk(root))
  const allHits = []
  for (const f of files) {
    allHits.push(...scanFile(f))
  }

  if (asJson) {
    process.stdout.write(JSON.stringify(allHits, null, 2))
    return
  }

  const byFile = new Map()
  for (const hit of allHits) {
    if (!byFile.has(hit.file)) byFile.set(hit.file, [])
    byFile.get(hit.file).push(hit)
  }
  const sorted = [...byFile.entries()].sort((a, b) => b[1].length - a[1].length)

  console.log(`Formy RTL scan — ${allHits.length} physical-direction tokens across ${sorted.length} files\n`)

  const TOP = 40
  for (const [file, hits] of sorted.slice(0, TOP)) {
    console.log(`${file}  (${hits.length})`)
    for (const hit of hits.slice(0, 5)) {
      console.log(`  L${hit.line} [${hit.kind}]  ${hit.token}  → prefer ${hit.suggest} or rtl:/ltr: pair`)
    }
    if (hits.length > 5) console.log(`  … +${hits.length - 5} more`)
  }
  if (sorted.length > TOP) {
    const remaining = sorted.slice(TOP).reduce((s, [, h]) => s + h.length, 0)
    console.log(`\n… +${remaining} hits across ${sorted.length - TOP} more files`)
  }

  const byKind = new Map()
  for (const hit of allHits) {
    byKind.set(hit.kind, (byKind.get(hit.kind) || 0) + 1)
  }
  const kinds = [...byKind.entries()].sort((a, b) => b[1] - a[1])
  console.log('\nBy utility:')
  for (const [kind, count] of kinds) {
    console.log(`  ${count.toString().padStart(5)}  ${kind}`)
  }

  if (maxAllowed !== null && Number.isFinite(maxAllowed)) {
    if (allHits.length > maxAllowed) {
      console.error(
        `\nrtl-scan: FAIL — ${allHits.length} hits exceeds threshold ${maxAllowed}.\n` +
        `Either pair the offending utility with rtl:/ltr: variants, switch to\n` +
        `a logical equivalent (ms-/me-/ps-/pe-/start-/end-/text-start/text-end/\n` +
        `border-s/border-e/rounded-s-…), or lower the CI threshold once the\n` +
        `removal is intentional.`
      )
      process.exit(1)
    }
    console.log(`\nrtl-scan: OK — ${allHits.length} hits within ratchet threshold ${maxAllowed}.`)
  }
}

main()
