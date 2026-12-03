import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { babelParse, parse as parseSfc } from '@vue/compiler-sfc'
import { INDEXABLE_STATIC_MARKETING_PATHS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import {
  CAPABILITY_LIST_PAGES,
  CAPABILITY_LIST_SNAPSHOT_DIR,
  CAPABILITY_LIST_SNAPSHOT_SCRIPT,
  CLIENT_DIR,
  capabilityListPageFile,
  capabilityListSnapshot,
  capabilityListSnapshotFile,
  capabilityListSnapshotSource,
  pageExpressionBindings,
  readCapabilityIndex,
  serializeCapabilityListSnapshot,
} from '../../scripts/seo/capability-list-snapshots.mjs'

/*
 * LM-CAP (docs/seo/decision-log/2026-11-22-lastmod-capability-lists.md): every
 * page that renders CapabilityTemplates has a committed snapshot of the set of
 * templates its list renders, and the snapshot dates the page in the sitemap.
 * A template joining or leaving a list fails here until the snapshot is
 * rewritten and committed, which moves the page's lastmod.
 */

const RUN = `run \`node ${CAPABILITY_LIST_SNAPSHOT_SCRIPT.replace(/^client\//, '')}\` in client/ and commit the result in its own commit without the Lastmod-Neutral trailer`

type Prop = { type: number, name: string, rawName?: string, value?: { content: string }, arg?: { content: string, isStatic?: boolean }, exp?: { content: string } }
type Node = { type: number, tag?: string, props?: Prop[], children?: Node[] }
type Tag = { props: Record<string, string>, problems: string[] }

/** The props that decide which templates a list renders. */
const LIST_PROPS = ['capability', 'exclude', 'limit']

const camelize = (name: string) => name.replace(/-(\w)/g, (_match, letter: string) => letter.toUpperCase())

/** A component tag as Nuxt resolves it: kebab or Pascal case, with or without the Lazy prefix. */
const isCapabilityTemplatesTag = (tag = '') => {
  const pascal = camelize(tag).replace(/^\w/, (letter) => letter.toUpperCase())
  return pascal.replace(/^Lazy(?=[A-Z])/, '') === 'CapabilityTemplates'
}

function sfcFiles(dir: string): string[] {
  return readdirSync(join(CLIENT_DIR, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) return sfcFiles(path)
    return entry.name.endsWith('.vue') ? [path] : []
  })
}

/**
 * Each <CapabilityTemplates> in an SFC's template, in order: its `capability`
 * attribute and its `:exclude` and `:limit` expressions, and the bindings this
 * test cannot read: `capability` bound to an expression, `exclude` or `limit`
 * written as a static attribute, an arg-less v-bind, or a dynamic argument.
 */
function capabilityTemplateTags(file: string): Tag[] {
  const { descriptor } = parseSfc(readFileSync(join(CLIENT_DIR, file), 'utf8'), { filename: file })
  const tags: Tag[] = []
  const walk = (node: Node) => {
    if (node.type === 1 && isCapabilityTemplatesTag(node.tag)) {
      const tag: Tag = { props: {}, problems: [] }
      for (const prop of node.props || []) {
        if (prop.type === 6) {
          const name = camelize(prop.name)
          if (name === 'capability') tag.props.capability = prop.value?.content ?? ''
          else if (LIST_PROPS.includes(name)) tag.problems.push(`static ${prop.name}="${prop.value?.content ?? ''}"`)
          continue
        }
        if (prop.type !== 7 || prop.name !== 'bind') continue
        if (!prop.arg) tag.problems.push(`arg-less ${prop.rawName ?? 'v-bind'}="${prop.exp?.content ?? ''}"`)
        else if (prop.arg.isStatic === false) tag.problems.push(`dynamic argument ${prop.rawName ?? `:[${prop.arg.content}]`}`)
        else {
          const name = camelize(prop.arg.content)
          if (name === 'capability') tag.problems.push(`bound ${prop.rawName ?? ':capability'}="${prop.exp?.content ?? ''}"`)
          else if (LIST_PROPS.includes(name)) tag.props[`:${name}`] = prop.exp?.content ?? ''
        }
      }
      tags.push(tag)
    }
    for (const child of node.children || []) walk(child)
  }
  if (descriptor.template?.ast) walk(descriptor.template.ast as unknown as Node)
  return tags
}

/** Whether an SFC imports CapabilityTemplates.vue, under any local name. */
function importsCapabilityTemplates(file: string) {
  const { descriptor } = parseSfc(readFileSync(join(CLIENT_DIR, file), 'utf8'), { filename: file })
  const code = `${descriptor.script?.content ?? ''}\n${descriptor.scriptSetup?.content ?? ''}`
  return /\bfrom\s+['"][^'"]*\/CapabilityTemplates(\.vue)?['"]|\bimport\(\s*['"][^'"]*\/CapabilityTemplates(\.vue)?['"]/.test(code)
}

/** The local names an SFC gives an import of CapabilityTemplates.vue. */
function capabilityTemplatesImportNames(file: string) {
  const { descriptor } = parseSfc(readFileSync(join(CLIENT_DIR, file), 'utf8'), { filename: file })
  const code = `${descriptor.script?.content ?? ''}\n${descriptor.scriptSetup?.content ?? ''}`
  return [...code.matchAll(/\bimport\s+(\w+)\s+from\s+['"][^'"]*\/CapabilityTemplates(?:\.vue)?['"]/g)].map((match) => match[1])
}

const index = readCapabilityIndex()

const COMPONENT_FILE = 'components/pages/templates/CapabilityTemplates.vue'
const LISTS_MODULE = '~/lib/templates/capability-template-lists.js'

/** The component's <script setup>: its source, AST and imported names. */
function componentScript() {
  const { descriptor } = parseSfc(readFileSync(join(CLIENT_DIR, COMPONENT_FILE), 'utf8'), { filename: COMPONENT_FILE })
  const source = descriptor.scriptSetup?.content || ''
  const program = babelParse(source, { sourceType: 'module' }).program
  const imports = new Map<string, string>()
  for (const statement of program.body as any[]) {
    if (statement.type !== 'ImportDeclaration') continue
    for (const specifier of statement.specifiers) imports.set(specifier.local.name, `${specifier.imported?.name ?? 'default'} from ${statement.source.value}`)
  }
  return { source, program, imports }
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

describe('capability list snapshots (LM-CAP)', () => {
  it('covers every page and component that renders or imports CapabilityTemplates', () => {
    const files = [...sfcFiles('pages'), ...sfcFiles('components'), ...sfcFiles('layouts'), ...['app.vue', 'error.vue'].filter((file) => existsSync(join(CLIENT_DIR, file)))]
      .filter((file) => !file.endsWith('/CapabilityTemplates.vue'))
    const registered = CAPABILITY_LIST_PAGES.map((page) => capabilityListPageFile(page.route)).sort()
    const rendering = files.filter((file) => capabilityTemplateTags(file).length).sort()
    expect(rendering, 'a page that renders CapabilityTemplates needs an entry in CAPABILITY_LIST_PAGES (client/scripts/seo/capability-list-snapshots.mjs)')
      .toEqual(registered)
    const importing = files.filter(importsCapabilityTemplates).sort()
    expect(importing, 'a file that imports CapabilityTemplates.vue must render it as <CapabilityTemplates> from a page in CAPABILITY_LIST_PAGES')
      .toEqual(registered)
    for (const file of importing) {
      expect(capabilityTemplatesImportNames(file), `${file} must import CapabilityTemplates.vue as CapabilityTemplates, so its tag is checked here`)
        .toEqual(['CapabilityTemplates'])
    }
  }, 30_000)

  it.each(CAPABILITY_LIST_PAGES.map((page) => [page.route, page]))('mirrors the CapabilityTemplates props of %s', (_route, page) => {
    const pageFile = capabilityListPageFile(page.route)
    const tags = capabilityTemplateTags(pageFile)
    expect(tags.flatMap((tag) => tag.problems), `${pageFile}: write capability as a static attribute and exclude and limit as :exclude and :limit, so CAPABILITY_LIST_PAGES can repeat them`)
      .toEqual([])
    expect(tags.map(({ props }) => ({
      capability: props.capability ?? null,
      exclude: props[':exclude'] ?? null,
      limit: props[':limit'] ?? null,
    })), 'CAPABILITY_LIST_PAGES must repeat the page\'s capability, :exclude and :limit (client/scripts/seo/capability-list-snapshots.mjs)')
      .toEqual(page.lists.map((list) => ({
        capability: list.capability,
        exclude: list.exclude?.expression ?? null,
        limit: list.limit?.expression ?? null,
      })))
    expect(tags.map(({ props }) => ({
      exclude: props[':exclude'] ? pageExpressionBindings(pageFile, props[':exclude']) : null,
      limit: props[':limit'] ? pageExpressionBindings(pageFile, props[':limit']) : null,
    })), `CAPABILITY_LIST_PAGES must repeat where ${pageFile} declares each name its :exclude and :limit read (client/scripts/seo/capability-list-snapshots.mjs)`)
      .toEqual(page.lists.map((list) => ({
        exclude: list.exclude ? list.exclude.bindings : null,
        limit: list.limit ? list.limit.bindings : null,
      })))
  })

  it.each(CAPABILITY_LIST_PAGES.map((page) => [page.route, page]))('has a current snapshot of %s', (route, page) => {
    const file = join(CLIENT_DIR, capabilityListSnapshotFile(route))
    const expected = serializeCapabilityListSnapshot(capabilityListSnapshot(page, index))
    expect(existsSync(file), `client/${capabilityListSnapshotFile(route)} is missing: ${RUN}`).toBe(true)
    const message = `client/${capabilityListSnapshotFile(route)} no longer matches the templates ${route} renders: ${RUN}`
    const text = readFileSync(file, 'utf8')
    expect(JSON.parse(text), message).toEqual(JSON.parse(expected))
    expect(text, message).toBe(expected)
  })

  it('keeps no snapshot of a page that renders no list', () => {
    const expected = CAPABILITY_LIST_PAGES.map((page) => capabilityListSnapshotFile(page.route)).sort()
    const present = readdirSync(join(CLIENT_DIR, CAPABILITY_LIST_SNAPSHOT_DIR))
      .map((name) => relative(CLIENT_DIR, join(CLIENT_DIR, CAPABILITY_LIST_SNAPSHOT_DIR, name)))
      .sort()
    expect(present, RUN).toEqual(expected)
  })

  it.each(CAPABILITY_LIST_PAGES.map((page) => [page.route]))('dates %s by its snapshot', (route) => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(route)
    expect(staticMarketingPageSources(route)).toContain(capabilityListSnapshotSource(route))
  })

  it('computes each snapshot as CapabilityTemplates.vue selects its list', () => {
    const { source, program, imports } = componentScript()
    const body = program.body as any[]
    const defineProps = body.flatMap((statement) => statement.type === 'VariableDeclaration' ? statement.declarations : [])
      .find((declarator) => declarator.init?.callee?.name === 'defineProps')?.init?.arguments?.[0]
    const propSource = (name: string) => {
      const prop = defineProps?.properties?.find((property: any) => property.key?.name === name)
      const fallback = prop?.value?.properties?.find((property: any) => property.key?.name === 'default')
      return fallback ? source.slice(fallback.value.start, fallback.value.end) : null
    }
    // The snapshot passes CAPABILITY_TEMPLATES_LIMIT and [] for a page that sets no limit or exclude.
    expect(propSource('limit'), `${COMPONENT_FILE}: limit must default to CAPABILITY_TEMPLATES_LIMIT, as the snapshots assume`).toBe('CAPABILITY_TEMPLATES_LIMIT')
    expect(imports.get('CAPABILITY_TEMPLATES_LIMIT')).toBe(`CAPABILITY_TEMPLATES_LIMIT from ${LISTS_MODULE}`)
    expect(propSource('exclude'), `${COMPONENT_FILE}: exclude must default to no slugs, as the snapshots assume`).toBe('() => []')
    expect(imports.get('capabilityTemplatesListed')).toBe(`capabilityTemplatesListed from ${LISTS_MODULE}`)
    // The list it renders: the selection the snapshots compute, with nothing added before or after it.
    const statement = (match: (node: any) => boolean) => {
      const node = body.find(match)
      return node ? squash(source.slice(node.start, node.end)) : null
    }
    const message = `${COMPONENT_FILE} changed how it selects its list: change capabilityListSnapshot() (client/scripts/seo/capability-list-snapshots.mjs) to match, then update this test`
    expect(statement((node) => node.type === 'VariableDeclaration' && node.declarations[0]?.id?.name === 'templates'), message)
      .toBe(squash(`const templates = computed(() => (Array.isArray(listed.value) ? listed.value : [])
        .map((template) => ({ ...template, line: capabilityTemplateEvidence(props.capability, template.evidence) })))`))
    expect(statement((node) => node.type === 'IfStatement' && source.slice(node.test.start, node.test.end) === '!Array.isArray(listed.value)'), message)
      .toBe(squash(`if (!Array.isArray(listed.value)) {
        listed.value = await loadTemplateCapabilityIndex()
          .then((index) => capabilityTemplatesListed(index, props.capability, { exclude: props.exclude, limit: props.limit }))
          .catch((error) => {
            console.error('[capability-templates]', error)
            return []
          })
      }`))
  })

  it('records the sorted slugs, so order alone never changes a snapshot', () => {
    for (const page of CAPABILITY_LIST_PAGES) {
      const { templates } = capabilityListSnapshot(page, index)
      expect(templates).toEqual([...templates].sort())
      expect(templates.length).toBeLessThanOrEqual(9)
    }
  })
})
