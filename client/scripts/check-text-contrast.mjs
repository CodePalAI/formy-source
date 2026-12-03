#!/usr/bin/env node
/**
 * `text-ink-400` must never carry text a user has to read.
 *
 * `css/tokens.css` states the rule at the token itself:
 *
 *   --color-ink-400: #9d9dad;  a non-text tone (borders, disabled states,
 *   decorative icons): 2.7:1 on white. Use ink-500+ for any text a user
 *   must read.
 *
 * 2.7:1 fails WCAG AA (4.5:1 for body text, 3:1 for large). ink-500 is
 * #6b6b80 at 5.2:1 and passes. The tone exists and is legitimate — borders,
 * disabled controls, and `aria-hidden` ornament are exactly what it is for.
 *
 * This is a CI guard rather than a style note because the violations are
 * invisible to the author. They ship as "subtle, elegant grey" on a good
 * laptop screen and only fail for the people who cannot afford the failure:
 * older eyes, low-end panels, sunlight, and anyone reading 11px Hebrew, whose
 * glyphs carry more fine detail than Latin at the same size and so lose more
 * to low contrast. The AI chat's footer row was breaking it on the keyboard
 * hint, the mention hint, the support link and the quota counter — four things
 * a stuck non-technical author most needs to read.
 *
 * The check parses each SFC template into a real AST rather than grepping,
 * because the distinction that matters is structural: does this element
 * render text, or does it not? Regex cannot tell an icon from a paragraph.
 *
 * An element is a violation when it carries `text-ink-400` AND renders
 * readable content, meaning any of:
 *   - a non-whitespace text child, or a mustache interpolation
 *   - a `placeholder` or `label` binding
 *
 * `title` and `alt` are deliberately *not* in that list. They are accessible
 * names, painted by the browser's tooltip chrome or shown only on a broken
 * image — never by this element's text colour. Counting them flagged
 * icon-only buttons whose sole visible child is a glyph, which is what the
 * tone is for.
 *
 * An element is *also* a violation when it is a meaningful graphic: it carries
 * an `aria-label` or `role="img"` and is not `aria-hidden`. WCAG 1.4.11 asks
 * for 3:1 on "graphical objects required to understand the content", and 2.7:1
 * does not clear it. A trash icon at ink-400 is not ornament — it is the only
 * thing naming what the button does, and an author who cannot make it out
 * cannot find delete.
 *
 * That case is separate from the text rule and is checked separately, because
 * such an element usually renders no text at all: its only child is an icon
 * component, so the text branch never looks at it. This was found the way most
 * of these are — by shipping one.
 *
 * It is exempt when:
 *   - it is `aria-hidden` (ornament, by definition not read)
 *   - it is an icon component *and* renders no text and has no accessible name
 *   - the colour is applied conditionally alongside a readable tone, i.e. the
 *     class expression also names ink-500+ — a disabled/enabled pair
 *
 * Usage: node scripts/check-text-contrast.mjs [--json]
 */

import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { globSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'

const CLIENT_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')

const BAD_CLASS = 'text-ink-400'
// A readable tone appearing in the same expression means the 400 is one arm of
// a conditional (typically disabled vs. enabled), which is a legitimate use.
const READABLE_TONE = /\btext-(?:ink-(?:[5-9]00|950)|white|neutral-[5-9]00|gray-[5-9]00)\b/
/**
 * Signals that this element sits on a dark surface, where the rule inverts.
 *
 * ink-400 is 2.7:1 on white but 6.8:1 on ink-900, and ink-500 — the fix
 * everywhere else — is 3.3:1 there. Flagging those would trade a passing
 * contrast for a failing one.
 *
 * The surface is usually painted by an ancestor (a code block with the button
 * positioned over it), so it cannot be read off the element. What can is the
 * element's own intent: hovering text *toward* white, or laying a translucent
 * white overlay, is only ever done on something dark.
 */
const DARK_SURFACE =
  /\b(?:hover|focus|active|group-hover):(?:text-(?:ink-(?:50|100|200)|white)|bg-white\/)/
const ICON_TAG = /(?:^|[-.])icon$|^u?icon$/i
const TEXT_PROPS = new Set(['placeholder', 'label'])

/** Every attribute value on the node, static or bound, as one searchable string. */
function classText(node) {
  const parts = []
  for (const prop of node.props ?? []) {
    if (prop.type === 6 && prop.name === 'class') parts.push(prop.value?.content ?? '')
    if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'class') {
      parts.push(prop.exp?.content ?? '')
    }
    // `:ui="{ base: 'text-ink-400' }"` and friends still paint text.
    if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'ui') {
      parts.push(prop.exp?.content ?? '')
    }
  }
  return parts.join(' ')
}

function hasProp(node, name) {
  return (node.props ?? []).some(
    (p) => (p.type === 6 && p.name === name) || (p.type === 7 && p.arg?.content === name),
  )
}

/** Does this element itself render something a user reads? */
function rendersText(node) {
  for (const prop of node.props ?? []) {
    const name = prop.type === 6 ? prop.name : prop.arg?.content
    if (name && TEXT_PROPS.has(name)) return true
  }
  for (const child of node.children ?? []) {
    if (child.type === 2 && child.content.trim()) return true // literal text
    if (child.type === 5) return true // {{ interpolation }}
  }
  return false
}

/**
 * Does this element carry an accessible name of its own?
 *
 * Not `title` or `alt` — see the note at the top. `aria-label` and
 * `role="img"` are different in kind: they declare that this element is
 * content a user has to perceive, which is exactly the condition WCAG 1.4.11
 * attaches its 3:1 to.
 */
function isNamedGraphic(node) {
  if (hasProp(node, 'aria-label')) return true

  return (node.props ?? []).some(
    (p) => p.type === 6 && p.name === 'role' && p.value?.content === 'img',
  )
}

function walk(node, file, out) {
  if (node.type === 1) {
    const classes = classText(node)
    if (classes.includes(BAD_CLASS)) {
      const hidden = hasProp(node, 'aria-hidden')
      const conditional = READABLE_TONE.test(classes)
      const onDark = DARK_SURFACE.test(classes)
      const named = isNamedGraphic(node)
      // The icon exemption only holds for an icon nobody has to identify. Give
      // it a name and it stops being ornament.
      const readable = named || (!ICON_TAG.test(node.tag) && rendersText(node))

      if (!hidden && !conditional && !onDark && readable) {
        out.push({ file, line: node.loc.start.line, tag: node.tag })
      }
    }
  }
  for (const child of node.children ?? []) walk(child, file, out)
}

/**
 * Every violation in one component's source.
 *
 * Exported so the classification can be tested against synthetic templates.
 * The rules it encodes — what counts as readable, which surface a class list
 * implies — are the part worth pinning, and asserting them by scanning the
 * real tree only ever proves the tree is currently clean.
 */
export function findViolations(source, filename = 'anonymous.vue') {
  let descriptor
  try {
    descriptor = parse(source, { filename }).descriptor
  } catch {
    return [] // a file that does not parse is the compiler's problem, not ours
  }

  const out = []
  if (descriptor.template?.ast) walk(descriptor.template.ast, filename, out)
  walkStyles(descriptor, filename, out)
  return out
}

/**
 * The same rule, in scoped CSS.
 *
 * Scanning only the template left half the surface unguarded: a component can
 * paint the identical paragraph by naming the token in its `<style>` block, and
 * that shipped the same disclaimer string twice — fixed in the component that
 * used the utility class, re-introduced in the one that used CSS.
 *
 * Here the structural question the template answers with its children is
 * answered by the declaration block itself: a rule that sets `font-size` is
 * sizing glyphs, so its `color` is the colour of text. A rule that sets only
 * `height`/`width` is painting an icon, which is what the tone is for. That
 * separates every current use in the tree, and it is the distinction the token
 * comment already draws.
 */
const CSS_RULE = /([^{}]+)\{([^{}]*)\}/g
const TEXT_SIZED = /(^|[;{\s])font-size\s*:/
const INK_400_COLOR = /(^|[;{\s])color\s*:\s*[^;]*--color-ink-400[^;]*/

function walkStyles(descriptor, file, out) {
  for (const block of descriptor.styles ?? []) {
    const content = block.content ?? ''
    CSS_RULE.lastIndex = 0
    let rule
    while ((rule = CSS_RULE.exec(content)) !== null) {
      const body = rule[2]
      if (!TEXT_SIZED.test(body) || !INK_400_COLOR.test(body)) continue

      const declaration = body.match(INK_400_COLOR)[0]
      const offset = rule.index + rule[0].indexOf(declaration)
      const line = block.loc.start.line + content.slice(0, offset).split('\n').length - 1
      out.push({ file, line, tag: rule[1].trim().replace(/\s+/g, ' ') })
    }
  }
}

function main() {
  const files = globSync('**/*.vue', {
    cwd: CLIENT_ROOT,
    exclude: (name) => name === 'node_modules' || name === '.nuxt' || name === 'dist',
  })

  const violations = []
  for (const rel of files) {
    const abs = join(CLIENT_ROOT, rel)
    violations.push(
      ...findViolations(readFileSync(abs, 'utf8'), relative(CLIENT_ROOT, abs)),
    )
  }

  violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(violations, null, 2))
    return
  }

  if (!violations.length) {
    console.log(`OK: no ${BAD_CLASS} on text or named graphics.`)
    return
  }

  console.error(
    `\n${BAD_CLASS} on content a user has to perceive — ${violations.length} violation(s).\n` +
      `${BAD_CLASS} is 2.7:1 on white: it fails WCAG AA for text (4.5:1) and\n` +
      `1.4.11 for meaningful icons (3:1). Use text-ink-500 (5.4:1).\n\n` +
      `ink-400 stays right for borders, disabled controls, aria-hidden ornament,\n` +
      `and anything on a dark surface — it is 6.8:1 on ink-900, where ink-500\n` +
      `would be 3.3:1. See client/css/tokens.css.\n`,
  )
  for (const v of violations) console.error(`  ${v.file}:${v.line}  <${v.tag}>`)
  console.error('')
  process.exit(1)
}

// Importing this module for its rules must not scan the tree or exit.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
