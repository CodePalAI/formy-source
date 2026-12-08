import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/**
 * Scoped-style `:global()` guard.
 *
 * Vue's scoped-style compiler does NOT treat `:global(X)` as "an unscoped
 * ancestor". It treats it as "this whole selector is global": when it finds
 * `:global()` it replaces the *entire* selector with whatever is inside the
 * parentheses and throws the rest away. So this, in a `<style scoped>` block:
 *
 *     :global([dir='rtl']) .ai-chat-send-icon { transform: scaleX(-1); }
 *
 * does not compile to `[dir='rtl'] .ai-chat-send-icon[data-v-x]`. It compiles to
 *
 *     [dir='rtl'] { transform: scaleX(-1); }
 *
 * — a global rule that horizontally mirrors `<html dir="rtl">` and every element
 * carrying `dir="rtl"`. That shipped, and it rendered Hebrew back-to-front
 * across the whole product: the app root flipped, elements with their own
 * `dir="rtl"` flipped again, and whatever landed on an odd number of flips
 * (form title and description, the guided-tour popover, the cookie banner, the
 * submit button) was drawn as a mirror image. It is invisible in review because
 * the source *reads* like a correctly scoped ancestor selector.
 *
 * The fix is to write the ancestor plainly. A scoped rule only appends the
 * scope attribute to the LAST compound selector, so `[dir='rtl'] .x` already
 * compiles to `[dir='rtl'] .x[data-v-x]` — which is what `:global()` was
 * reached for in the first place.
 *
 * `:global()` is only meaningful when it *is* the entire selector, so this
 * guard fails any `<style scoped>` selector that has anything after the
 * `:global(...)` pseudo.
 */

const clientRoot = resolve(__dirname, '../..')

const SKIP_DIRS = new Set([
  'node_modules', '.nuxt', '.output', 'dist', '.git', 'coverage', 'test-results',
])

function collectVueFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) collectVueFiles(full, acc)
    else if (entry.endsWith('.vue')) acc.push(full)
  }
  return acc
}

/** Every `<style ... scoped ...>` block body in an SFC. */
function scopedStyleBlocks(source: string): string[] {
  const blocks: string[] = []
  const re = /<style([^>]*)>([\s\S]*?)<\/style>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(source)) !== null) {
    if (/\bscoped\b/.test(match[1])) blocks.push(match[2])
  }
  return blocks
}

/**
 * Selector text of every rule in a style block, with comments removed and
 * at-rule preludes / declaration bodies left out.
 */
function selectors(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: string[] = []
  const re = /(^|[};{])([^{};]+)\{/g
  let match: RegExpExecArray | null
  while ((match = re.exec(withoutComments)) !== null) {
    const selector = match[2].trim()
    if (!selector || selector.startsWith('@')) continue
    found.push(selector)
  }
  return found
}

/**
 * `:global(...)` (or its `::v-global(...)` alias) with anything trailing it —
 * the shape whose trailing part Vue silently discards. Balanced-paren aware so
 * a selector like `:global(.a:not(.b)) .c` is still caught.
 */
function hasTrailingAfterGlobal(selector: string): boolean {
  const start = selector.search(/::?v?-?global\(/)
  if (start === -1) return false
  let index = selector.indexOf('(', start)
  let depth = 0
  for (; index < selector.length; index++) {
    if (selector[index] === '(') depth++
    else if (selector[index] === ')') {
      depth--
      if (depth === 0) break
    }
  }
  return selector.slice(index + 1).trim().length > 0
}

describe('scoped <style> blocks never put a selector after :global()', () => {
  it('has no `:global(X) Y` selectors, which Vue compiles down to just `X`', () => {
    const offenders: string[] = []

    for (const file of collectVueFiles(clientRoot)) {
      const source = readFileSync(file, 'utf8')
      if (!source.includes('global(')) continue

      for (const block of scopedStyleBlocks(source)) {
        for (const selector of selectors(block)) {
          for (const part of selector.split(',')) {
            if (hasTrailingAfterGlobal(part)) {
              offenders.push(`${relative(clientRoot, file)}: ${part.trim()}`)
            }
          }
        }
      }
    }

    expect(
      offenders,
      'Vue drops everything after `:global(...)` and publishes the inner selector '
      + 'globally. Write the ancestor plainly instead — a scoped rule only scopes '
      + 'its LAST compound selector, so `.ancestor .target` already compiles to '
      + '`.ancestor .target[data-v-x]`.\n' + offenders.join('\n'),
    ).toEqual([])
  })
})
