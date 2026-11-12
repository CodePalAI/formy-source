import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'

/**
 * `nuxt.config.ts` enables `pageTransition: { mode: 'out-in' }`. Vue's
 * <Transition> can only animate a single root ELEMENT: when a page renders a
 * fragment (several roots, or a leading comment/text node) the leave callback
 * never fires, the incoming route is never mounted, and the user is stuck on a
 * blank screen until they hard-refresh.
 *
 * That is exactly the bug that made the admin backoffice tabs stop loading
 * (`pages/admin/users.vue` rendered `<BackofficeListShell>` + `<UModal>` side
 * by side), so this guard keeps every page single-rooted.
 */

const PAGES_DIR = resolve(__dirname, '../../pages')
const LAYOUTS_DIR = resolve(__dirname, '../../layouts')

const NODE_TYPE = {
  ELEMENT: 1,
  TEXT: 2,
  COMMENT: 3,
  IF: 9,
  FOR: 11,
}

function collectVueFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectVueFiles(full, files)
    else if (entry.name.endsWith('.vue')) files.push(full)
  }
  return files
}

/**
 * Root nodes that survive compilation. Whitespace-only text is dropped by the
 * compiler; comments are NOT (they become real DOM nodes and turn the root into
 * a fragment). `v-if`/`v-else` chains are collapsed into one branch node by the
 * compiler, so they count once.
 */
function significantRootNodes(children: any[]): any[] {
  return children.filter((node) => {
    if (node.type === NODE_TYPE.TEXT) return node.content.trim().length > 0
    return true
  })
}

function describeNode(node: any): string {
  if (node.type === NODE_TYPE.COMMENT) return '<!-- comment -->'
  if (node.type === NODE_TYPE.TEXT) return `text("${String(node.content).trim().slice(0, 20)}")`
  if (node.type === NODE_TYPE.IF) return 'v-if branch'
  if (node.type === NODE_TYPE.FOR) return 'v-for'
  return `<${node.tag ?? 'unknown'}>`
}

function findMultiRootFiles(dir: string): string[] {
  return collectVueFiles(dir)
    .map((file) => {
      const { descriptor, errors } = parse(readFileSync(file, 'utf8'), { filename: file })
      if (errors.length || !descriptor.template?.ast) return null

      const roots = significantRootNodes(descriptor.template.ast.children as any[])
      if (roots.length <= 1) return null

      return `${relative(resolve(__dirname, '../..'), file)} → ${roots.map(describeNode).join(' + ')}`
    })
    .filter((entry): entry is string => entry !== null)
}

describe('page components render a single root node', () => {
  it('has no multi-root page under pages/', () => {
    expect(findMultiRootFiles(PAGES_DIR)).toEqual([])
  })

  it('has no multi-root layout under layouts/', () => {
    expect(findMultiRootFiles(LAYOUTS_DIR)).toEqual([])
  })

  it('detects a fragment root introduced by a leading comment', () => {
    const { descriptor } = parse('<template>\n  <!-- hi -->\n  <div />\n</template>\n', {
      filename: 'fixture.vue',
    })

    expect(significantRootNodes(descriptor.template!.ast!.children as any[])).toHaveLength(2)
  })
})
