#!/usr/bin/env node
/**
 * Formy i18n scanner
 * ------------------
 * Grep-style helper that walks the Nuxt client tree and reports likely
 * hardcoded user-facing strings that are not routed through `$t(...)` /
 * `t(...)` / `useI18n()`. Used as a progress checklist while migrating to
 * full Hebrew coverage. Emits a human-readable report and a JSON dump.
 *
 * Usage:
 *   node scripts/i18n-scan.mjs [--json] [--dir client] [--max N]
 *
 * Without --max, the script always exits 0 and is purely informational.
 * With --max N, it exits non-zero when the candidate count exceeds N. The
 * Formy CI ratchet ("Hebrew-only product hardening" seam) pins this number
 * to the current baseline to prevent regressions while we burn down the
 * remaining English literals. Lower the number — never raise it — when a
 * batch of strings has been migrated to `$t(...)` / Hebrew literals.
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
  'composables',
  'stores',
].map((r) => path.join(clientDir, r))

const INCLUDE_EXT = new Set(['.vue', '.js', '.ts'])

// Patterns that strongly suggest a user-visible English string.
// We scan line by line and pick up a few common cases. False positives are
// expected — this script is meant to surface candidates, not ground truth.
const PATTERNS = [
  {
    id: 'template-text',
    // > Some English Words < inside a .vue template. Requires at least one
    // lowercase letter to filter out all-caps constants or single chars.
    regex: />\s*([A-Z][A-Za-z0-9][A-Za-z0-9 ,.'!?:()/&-]{3,})\s*</g,
  },
  {
    id: 'placeholder-attr',
    // Skip Vue-bound attrs (`:placeholder=` / `v-bind:placeholder=`); their
    // values are JS expressions, not literal user-facing text.
    regex: /(?<![:\w-])placeholder="([^"{}]{3,})"/g,
  },
  {
    id: 'title-attr',
    regex: /(?<![:\w-])title="([^"{}]{3,})"/g,
  },
  {
    id: 'aria-label-attr',
    regex: /(?<![:\w-])aria-label="([^"{}]{3,})"/g,
  },
  {
    id: 'label-attr',
    regex: /(?<![:\w-])label="([^"{}]{3,})"/g,
  },
  {
    id: 'alert-call',
    regex: /useAlert\(\)\.(?:success|error|warning|info)\(\s*['"`]([^'"`]{4,})['"`]/g,
  },
]

// Lines matching this are skipped (contain obvious i18n usage).
const I18N_HINT = /\$t\(|[^a-z]t\(\s*['"`]|useI18n\(|\bi18n\./

/**
 * `dir="ltr"` on the element wrapping a `template-text` match means the text is
 * a verbatim foreign-language string rather than translatable product copy —
 * typically the literal label of a control in another vendor's English UI
 * ("Custom webhook" in Make), which a reader must match character-for-character
 * on screen. Translating those actively breaks the instruction.
 *
 * The existing policy already allows Latin inside an otherwise-Hebrew string,
 * but that check is per-string: isolating the label in its own span so it can
 * be rendered LTR and monospaced puts the Hebrew in a sibling node, leaving a
 * pure-English text node the heuristic then flags.
 *
 * This is deliberately not a general escape hatch. In an RTL app `dir="ltr"`
 * changes how the text renders, so it cannot be added silently to dodge the
 * scan without that showing up visually and in review.
 */
function isVerbatimLtrText(line, matchIndex) {
  const openTagStart = line.lastIndexOf('<', matchIndex)
  if (openTagStart === -1) return false
  return /\sdir="ltr"/.test(line.slice(openTagStart, matchIndex + 1))
}

// Lines starting with these are almost always safe or not user-facing.
const SKIP_LINE_PREFIXES = [
  '//',
  '/*',
  '*',
  'import ',
  'export const ',
  'console.',
]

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

function looksLikeEnglishPhrase(value) {
  const trimmed = value.trim()
  if (trimmed.length < 4) return false
  // Has at least one ASCII space -> probably a phrase, not a CSS class.
  if (!/\s/.test(trimmed)) return false
  // Skip values that look like identifiers / class names / urls / templating.
  if (/[{}$]/.test(trimmed)) return false
  if (/^[a-z0-9_-]+$/.test(trimmed)) return false
  if (/^(https?:|\/|#|\.)/.test(trimmed)) return false
  if (!/[A-Za-z]/.test(trimmed)) return false
  // Skip strings that already contain Hebrew text — these are translated
  // (possibly mixed with brand names like "Formy" or "Google"). Brand-name
  // Latin in an otherwise-Hebrew string is allowed by policy.
  if (/[\u0590-\u05FF]/.test(trimmed)) return false
  // Require at least two word-like tokens.
  const words = trimmed.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w))
  if (words.every((word) => word === word.toUpperCase())) return false
  return words.length >= 2
}

/**
 * A page whose whole document is English: it sets `<html lang="en" dir="ltr">`
 * through `useHead({ htmlAttrs: { lang: 'en', dir: 'ltr' } })`. Its English is
 * the page, not product copy waiting for a Hebrew translation, so the scan does
 * not count it. Only the files listed here are skipped, and only while they
 * still declare that document language, so the exception cannot spread or
 * outlive the page. /hebrew-form-builder is Formy's one English landing page
 * (docs/seo/decision-log/2026-11-26-seo-geo-helpful-content-sweep.md).
 */
const ENGLISH_DOCUMENT_PAGES = new Set([
  'client/pages/hebrew-form-builder.vue',
])
const ENGLISH_DOCUMENT_HEAD = /useHead\(\{\s*htmlAttrs:\s*\{\s*lang:\s*'en',\s*dir:\s*'ltr'\s*\}\s*\}\)/

function isEnglishDocumentPage(file, content) {
  return ENGLISH_DOCUMENT_PAGES.has(path.relative(repoRoot, file).split(path.sep).join('/'))
    && ENGLISH_DOCUMENT_HEAD.test(content)
}

function scanFile(file) {
  const content = fs.readFileSync(file, 'utf8')
  if (isEnglishDocumentPage(file, content)) return []
  const lines = content.split(/\r?\n/)
  const hits = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) continue
    if (SKIP_LINE_PREFIXES.some((p) => trimmed.startsWith(p))) continue
    if (I18N_HINT.test(line)) continue
    for (const pattern of PATTERNS) {
      pattern.regex.lastIndex = 0
      let m
      while ((m = pattern.regex.exec(line)) !== null) {
        const value = m[1]
        if (!looksLikeEnglishPhrase(value)) continue
        if (pattern.id === 'template-text' && isVerbatimLtrText(line, m.index)) continue
        hits.push({
          file: path.relative(repoRoot, file),
          line: i + 1,
          kind: pattern.id,
          value: value.trim(),
        })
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
  console.log(`Formy i18n scan — ${allHits.length} candidate strings across ${sorted.length} files\n`)

  const TOP = 40
  for (const [file, hits] of sorted.slice(0, TOP)) {
    console.log(`${file}  (${hits.length})`)
    for (const hit of hits.slice(0, 5)) {
      console.log(`  L${hit.line} [${hit.kind}]  ${hit.value}`)
    }
    if (hits.length > 5) console.log(`  … +${hits.length - 5} more`)
  }
  if (sorted.length > TOP) {
    const remaining = sorted.slice(TOP).reduce((s, [, h]) => s + h.length, 0)
    console.log(`\n… +${remaining} hits across ${sorted.length - TOP} more files`)
  }

  // Bucket by top-level client directory for a quick phase snapshot.
  const byBucket = new Map()
  for (const hit of allHits) {
    const parts = hit.file.split(path.sep)
    const bucket = parts.slice(1, 3).join('/') // e.g. client/components/dashboard
    byBucket.set(bucket, (byBucket.get(bucket) || 0) + 1)
  }
  const buckets = [...byBucket.entries()].sort((a, b) => b[1] - a[1])
  console.log('\nBy area:')
  for (const [bucket, count] of buckets) {
    console.log(`  ${count.toString().padStart(5)}  ${bucket}`)
  }

  if (maxAllowed !== null && Number.isFinite(maxAllowed)) {
    if (allHits.length > maxAllowed) {
      console.error(
        `\ni18n-scan: FAIL — ${allHits.length} hits exceeds threshold ${maxAllowed}.\n` +
        `Either migrate the new strings to $t(...)/Hebrew or, if you removed\n` +
        `code that contained legitimate hits, lower the threshold in CI.`
      )
      process.exit(1)
    }
    console.log(`\ni18n-scan: OK — ${allHits.length} hits within ratchet threshold ${maxAllowed}.`)
  }
}

main()
