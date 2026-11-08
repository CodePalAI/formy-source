/**
 * Reader for the shared template catalog files that `data/templates/content/`
 * replaced: content.he.json, the two runtime catalogs and pageFallbacks.js.
 *
 * The parsers are the ones the app ran before the split, copied verbatim, so
 * `split-template-catalog.mjs` and `port-catalog-edit.mjs` read any revision of
 * those files exactly as the app rendered it. Nothing in the app imports this.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

export const LEGACY_TEMPLATE_CATALOG_FILES = Object.freeze({
  json: 'client/data/forms/templates/content.he.json',
  runtime: 'client/data/forms/templates/content.he.runtime.txt',
  overrides: 'client/data/forms/templates/content.he.runtime.overrides.txt',
  fallbacks: 'client/data/forms/templates/pageFallbacks.js',
})

// content.he.json: every top-level `"slug": { ... }` block, the longest one
// winning when a slug repeats.
export function parseLocalizedTemplateCatalog(rawCatalog) {
  if (!rawCatalog) {
    return {}
  }

  const entries = {}
  let depth = 0

  for (let index = 0; index < rawCatalog.length; index += 1) {
    const char = rawCatalog[index]

    if (char === '{') {
      depth += 1
      continue
    }

    if (char === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }

    if (char !== '"' || depth !== 1) {
      continue
    }

    const keyToken = readJsonString(rawCatalog, index)
    if (!keyToken) {
      continue
    }

    let nextIndex = skipWhitespace(rawCatalog, keyToken.end)
    if (rawCatalog[nextIndex] !== ':') {
      index = keyToken.end - 1
      continue
    }

    nextIndex = skipWhitespace(rawCatalog, nextIndex + 1)
    if (rawCatalog[nextIndex] !== '{') {
      index = keyToken.end - 1
      continue
    }

    const objectStart = nextIndex
    const objectEnd = findMatchingBrace(rawCatalog, objectStart)
    if (objectEnd === -1) {
      index = keyToken.end - 1
      continue
    }

    const objectText = rawCatalog.slice(objectStart, objectEnd + 1)

    try {
      const parsedEntry = JSON.parse(objectText)
      const existingEntry = entries[keyToken.value]

      if (!existingEntry || JSON.stringify(parsedEntry).length >= JSON.stringify(existingEntry).length) {
        entries[keyToken.value] = parsedEntry
      }
    }
    catch {
      // Ignore malformed blocks and keep scanning for the next valid top-level entry.
    }

    index = objectEnd
  }

  return entries
}

function readJsonString(text, startIndex) {
  if (text[startIndex] !== '"') {
    return null
  }

  let escaped = false

  for (let index = startIndex + 1; index < text.length; index += 1) {
    const char = text[index]

    if (escaped) {
      escaped = false
      continue
    }

    if (char === '\\') {
      escaped = true
      continue
    }

    if (char === '"') {
      return {
        value: JSON.parse(text.slice(startIndex, index + 1)),
        end: index + 1,
      }
    }
  }

  return null
}

function findMatchingBrace(text, startIndex) {
  let depth = 0
  let inString = false
  let escaped = false

  for (let index = startIndex; index < text.length; index += 1) {
    const char = text[index]

    if (inString) {
      if (escaped) {
        escaped = false
        continue
      }

      if (char === '\\') {
        escaped = true
        continue
      }

      if (char === '"') {
        inString = false
      }

      continue
    }

    if (char === '"') {
      inString = true
      continue
    }

    if (char === '{') {
      depth += 1
      continue
    }

    if (char === '}') {
      depth -= 1

      if (depth === 0) {
        return index
      }
    }
  }

  return -1
}

function skipWhitespace(text, startIndex) {
  let index = startIndex

  while (index < text.length && /\s/.test(text[index])) {
    index += 1
  }

  return index
}

// The two runtime catalogs: JavaScript object literals keyed by slug, the
// longest block winning when a slug repeats.
export function parseRuntimeTemplateCatalog(rawCatalog) {
  if (!rawCatalog) {
    return {}
  }

  const entries = {}
  const entryPattern = /^[ \t]+['"]([^'"\n]+)['"]:\s*{/gm
  let match = entryPattern.exec(rawCatalog)

  while (match) {
    const objectStart = match.index + match[0].lastIndexOf('{')
    const objectEnd = findMatchingJsBrace(rawCatalog, objectStart)

    if (objectEnd === -1) {
      match = entryPattern.exec(rawCatalog)
      continue
    }

    const objectText = rawCatalog.slice(objectStart, objectEnd + 1)

    try {
      const parsedEntry = evaluateObjectLiteral(objectText)
      const existingEntry = entries[match[1]]

      if (!existingEntry || JSON.stringify(parsedEntry).length >= JSON.stringify(existingEntry).length) {
        entries[match[1]] = parsedEntry
      }
    }
    catch {
      // Keep salvaging valid top-level blocks if one runtime override is malformed.
    }

    entryPattern.lastIndex = objectEnd + 1
    match = entryPattern.exec(rawCatalog)
  }

  return entries
}

function findMatchingJsBrace(text, startIndex) {
  let depth = 0
  let activeQuote = null
  let escaped = false

  for (let index = startIndex; index < text.length; index += 1) {
    const char = text[index]

    if (activeQuote) {
      if (escaped) {
        escaped = false
        continue
      }

      if (char === '\\') {
        escaped = true
        continue
      }

      if (char === activeQuote) {
        activeQuote = null
      }

      continue
    }

    if (char === '"' || char === "'") {
      activeQuote = char
      continue
    }

    if (char === '{') {
      depth += 1
      continue
    }

    if (char === '}') {
      depth -= 1

      if (depth === 0) {
        return index
      }
    }
  }

  return -1
}

function evaluateObjectLiteral(objectText) {
  return Function(`"use strict"; return (${objectText})`)()
}

/**
 * One file of the retired catalog at a git revision, or from the working tree
 * when `ref` is empty. Returns null when the file does not exist there.
 */
export function readLegacyCatalogFile(relativePath, { ref = null, repoRoot = REPO_ROOT } = {}) {
  try {
    return ref
      ? execFileSync('git', ['show', `${ref}:${relativePath}`], {
          cwd: repoRoot,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        })
      : readFileSync(resolve(repoRoot, relativePath), 'utf8')
  }
  catch {
    return null
  }
}

// pageFallbacks.js is a plain module with no imports. `templateFieldFallbacks`
// was never exported, so the copy exports it for the reader.
async function evaluateLegacyFallbacks(source) {
  const directory = mkdtempSync(join(tmpdir(), 'formy-legacy-fallbacks-'))
  try {
    const file = join(directory, 'pageFallbacks.mjs')
    writeFileSync(file, `${source}\nexport { templateFieldFallbacks as __templateFieldFallbacks }\n`)
    const module = await import(pathToFileURL(file).href)
    return {
      pageFallbacks: module.default,
      fieldFallbacks: module.__templateFieldFallbacks,
    }
  }
  finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * The retired catalog as the app read it:
 * - `layers`: each Hebrew layer parsed on its own;
 * - `he`: the three layers merged, the last layer winning whole per slug,
 *   before the slug alias the app applied at runtime;
 * - `pageFallbacks`: the local template records, in their file order;
 * - `fieldFallbacks`: the per-field fallbacks of a few API templates.
 *
 * Throws when a file is missing: a revision without the catalog has nothing
 * to read, and a partial read would look like deleted templates.
 */
export async function readLegacyTemplateCatalog({ ref = null, repoRoot = REPO_ROOT } = {}) {
  const sources = Object.fromEntries(Object.entries(LEGACY_TEMPLATE_CATALOG_FILES).map(([key, path]) => {
    const source = readLegacyCatalogFile(path, { ref, repoRoot })
    if (source === null) {
      throw new Error(`${path} does not exist at ${ref || 'the working tree'}`)
    }
    return [key, source]
  }))

  const layers = {
    json: parseLocalizedTemplateCatalog(sources.json),
    runtime: parseRuntimeTemplateCatalog(sources.runtime),
    overrides: parseRuntimeTemplateCatalog(sources.overrides),
  }
  const { pageFallbacks, fieldFallbacks } = await evaluateLegacyFallbacks(sources.fallbacks)

  return {
    layers,
    he: { ...layers.json, ...layers.runtime, ...layers.overrides },
    pageFallbacks,
    fieldFallbacks,
  }
}
