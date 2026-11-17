import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'

/**
 * `useHead` computeds are resolved by unhead during render, which can happen
 * before the rest of the module body has run. Referencing a `const` declared
 * further down the file therefore throws a temporal-dead-zone ReferenceError
 * in production only ("Cannot access 'X' before initialization"), because the
 * lazy computed is what trips the TDZ rather than the declaration itself.
 *
 * pages/index.vue shows the correct shape: a second `useHead` block placed
 * after the data it reads.
 */
const roots = ['pages', 'components', 'layouts']

function vueFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...vueFiles(full))
    else if (entry.endsWith('.vue')) out.push(full)
  }
  return out
}

function offendersIn(source: string): string[] {
  const start = source.search(/\buseHead\s*\(/)
  if (start === -1) return []

  const open = source.indexOf('(', start)
  let depth = 0
  let end = source.length
  for (let i = open; i < source.length; i++) {
    if (source[i] === '(') depth++
    else if (source[i] === ')') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }

  const block = source.slice(start, end)
  const tail = source.slice(end)
  const offenders: string[] = []
  for (const match of tail.matchAll(/^\s*(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/gm)) {
    const name = match[1]
    // Only flag identifier usage, not same-named object keys such as `content:`.
    if (new RegExp(`\\b${name}\\b(?!\\s*:)`).test(block)) offenders.push(name)
  }
  return offenders
}

describe('useHead does not read values declared later in the module', () => {
  const files = roots.flatMap((root) => vueFiles(resolve(__dirname, '../..', root)))

  it('scans a meaningful number of components', () => {
    expect(files.length).toBeGreaterThan(50)
  })

  it('has no temporal-dead-zone references inside useHead', () => {
    const violations: string[] = []
    for (const file of files) {
      for (const name of offendersIn(readFileSync(file, 'utf8'))) {
        violations.push(`${file.split('/client/')[1]} -> ${name}`)
      }
    }
    expect(violations).toEqual([])
  })
})
