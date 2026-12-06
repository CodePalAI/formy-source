/**
 * The lastmod snapshots of the capability lists (LM-CAP,
 * docs/seo/decision-log/2026-11-22-lastmod-capability-lists.md).
 *
 * A /features page that renders CapabilityTemplates lists the gallery
 * templates whose own form uses the capability. The list is built from the
 * template content files at build time, which the sitemap lastmod generator
 * never reads for a /features URL. So each such page has a committed snapshot
 * of the set of templates it renders, data/seo/capability-lists/<route>.json,
 * and the snapshot is one of the page's lastmod sources
 * (STATIC_MARKETING_PAGE_DATA_SOURCES in lib/seo/indexability-contract.js):
 * a commit that changes the set moves the page's lastmod. Order and card text
 * are left out on purpose; only a template joining or leaving counts.
 *
 * CAPABILITY_LIST_PAGES mirrors each page's CapabilityTemplates props.
 * test/unit/capability-list-snapshots.test.ts checks it against the pages
 * themselves and the snapshots against the current templates;
 * scripts/seo/write-capability-list-snapshots.mjs rewrites the snapshots.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { babelParse, parse as parseSfc } from '@vue/compiler-sfc'
import { capabilityTemplatesListed, CAPABILITY_TEMPLATES_LIMIT } from '../../lib/templates/capability-template-lists.js'
import { readTemplateContentFiles, readTemplateCoverFiles } from '../../lib/templates/template-content-files.mjs'
import { buildTemplateCapabilityIndexModule } from '../templates/template-catalog-vite-plugin.mjs'
import { TEMPLATE_ITEMS as BARCODE_TEMPLATE_ITEMS } from '../../data/seo/barcode-scanner-field.js'
import { USE_CASE_TEMPLATES } from '../../data/seo/google-drive-integration.js'
import { CALCULATED_TEMPLATES_EXCLUDED } from '../../data/seo/quote-acceptance.js'

export const CLIENT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** Relative to client/. */
export const CAPABILITY_LIST_SNAPSHOT_DIR = 'data/seo/capability-lists'

export const CAPABILITY_LIST_SNAPSHOT_SCRIPT = 'client/scripts/seo/write-capability-list-snapshots.mjs'

const routeSlug = (route) => String(route).replace(/^\/+|\/+$/g, '').replaceAll('/', '-')

/** The snapshot of a route, relative to client/. */
export const capabilityListSnapshotFile = (route) => `${CAPABILITY_LIST_SNAPSHOT_DIR}/${routeSlug(route)}.json`

/** The same file, relative to the repository root, as lastmod sources are. */
export const capabilityListSnapshotSource = (route) => `client/${capabilityListSnapshotFile(route)}`

/** The page SFC of a route, relative to client/. */
export const capabilityListPageFile = (route) => `pages/${String(route).replace(/^\/+|\/+$/g, '')}.vue`

function scriptSetupSource(pageFile) {
  const { descriptor } = parseSfc(readFileSync(join(CLIENT_DIR, pageFile), 'utf8'), { filename: pageFile })
  const source = descriptor.scriptSetup?.content || ''
  return { source, program: babelParse(source, { sourceType: 'module' }).program }
}

const scriptSetupAst = (pageFile) => scriptSetupSource(pageFile).program

/**
 * The string `field` of every item of the array literal `const name = [...]`
 * in a page's <script setup>. An item whose field is an object (a route
 * location) is skipped, as it never names a template; any other expression
 * throws, so a list this module cannot read statically fails the test rather
 * than being guessed at.
 */
export function pageArrayField(pageFile, name, field = 'to') {
  for (const statement of scriptSetupAst(pageFile).body) {
    if (statement.type !== 'VariableDeclaration') continue
    for (const declarator of statement.declarations) {
      if (declarator.id?.name !== name) continue
      if (declarator.init?.type !== 'ArrayExpression') throw new Error(`${pageFile}: ${name} is not an array literal`)
      return declarator.init.elements.flatMap((element) => {
        const property = element?.type === 'ObjectExpression'
          ? element.properties.find((candidate) => (candidate.key?.name ?? candidate.key?.value) === field)
          : null
        if (!property) throw new Error(`${pageFile}: an item of ${name} has no ${field}`)
        if (property.value.type === 'StringLiteral') return [property.value.value]
        if (property.value.type === 'ObjectExpression') return []
        throw new Error(`${pageFile}: ${name}[].${field} is not a string literal`)
      })
    }
  }
  throw new Error(`${pageFile}: no const ${name}`)
}

/** The item count of the array literal `const name = [...]` in a page's <script setup>. */
export function pageArrayLength(pageFile, name) {
  for (const statement of scriptSetupAst(pageFile).body) {
    if (statement.type !== 'VariableDeclaration') continue
    const declarator = statement.declarations.find((candidate) => candidate.id?.name === name)
    if (declarator?.init?.type !== 'ArrayExpression') continue
    if (declarator.init.elements.some((element) => element?.type !== 'ObjectExpression')) {
      throw new Error(`${pageFile}: an item of ${name} is not an object literal`)
    }
    return declarator.init.elements.length
  }
  throw new Error(`${pageFile}: no array literal ${name}`)
}

/** Globals a list expression may use without a binding of the page. */
const EXPRESSION_GLOBALS = new Set(['String'])

const NODE_META_KEYS = new Set(['type', 'start', 'end', 'loc', 'range', 'extra', 'leadingComments', 'trailingComments', 'innerComments'])

/** The names an expression reads from its enclosing scope, in first use order. */
function freeIdentifiers(node) {
  const bound = new Set()
  const found = []
  const bindPattern = (pattern) => {
    if (!pattern) return
    if (pattern.type === 'Identifier') bound.add(pattern.name)
    else if (pattern.type === 'AssignmentPattern') bindPattern(pattern.left)
    else if (pattern.type === 'RestElement') bindPattern(pattern.argument)
    else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(bindPattern)
    else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((property) => bindPattern(property.value ?? property.argument))
  }
  const visit = (current) => {
    if (!current || typeof current.type !== 'string') return
    if (current.type === 'Identifier') {
      if (!bound.has(current.name) && !found.includes(current.name)) found.push(current.name)
      return
    }
    if (['ArrowFunctionExpression', 'FunctionExpression'].includes(current.type)) current.params.forEach(bindPattern)
    for (const [key, value] of Object.entries(current)) {
      if (NODE_META_KEYS.has(key)) continue
      if (key === 'params' && ['ArrowFunctionExpression', 'FunctionExpression'].includes(current.type)) continue
      if (key === 'property' && current.type.endsWith('MemberExpression') && !current.computed) continue
      if (key === 'key' && ['ObjectProperty', 'ObjectMethod'].includes(current.type) && !current.computed) continue
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(node)
  return found
}

/**
 * Where each name a CapabilityTemplates prop expression reads is declared in
 * the page's <script setup>, followed through `const` aliases: a page's own
 * list of object literals (read by pageArrayField and pageArrayLength) shows
 * as `const name = [object literals]`, any other declarator as its source, an
 * import as `import { imported } from 'source'`. A name the page does not
 * declare shows as `unbound name`, unless it is a known global. The registry
 * repeats this map, so a page that rebinds a name to other data fails the
 * test rather than leaving its snapshot computed from the wrong module.
 */
export function pageExpressionBindings(pageFile, expression) {
  const { source, program } = scriptSetupSource(pageFile)
  const declared = new Map()
  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      for (const specifier of statement.specifiers) {
        const imported = specifier.type === 'ImportSpecifier'
          ? `{ ${specifier.imported.name ?? specifier.imported.value} }`
          : specifier.type === 'ImportDefaultSpecifier' ? 'default' : '* as'
        declared.set(specifier.local.name, { text: `import ${imported} from '${statement.source.value}'` })
      }
    }
    else if (statement.type === 'VariableDeclaration') {
      for (const declarator of statement.declarations) {
        if (declarator.id?.type !== 'Identifier') continue
        const init = declarator.init
        const literalList = init?.type === 'ArrayExpression' && init.elements.length > 0
          && init.elements.every((element) => element?.type === 'ObjectExpression')
        const initText = !init ? '' : literalList ? '[object literals]' : source.slice(init.start, init.end)
        declared.set(declarator.id.name, {
          text: `${statement.kind} ${declarator.id.name}${init ? ` = ${initText}` : ''}`,
          follow: init && !literalList ? init : null,
        })
      }
    }
    else if (statement.type === 'FunctionDeclaration' && statement.id) {
      declared.set(statement.id.name, { text: `function ${statement.id.name}` })
    }
  }
  const bindings = {}
  const resolveNames = (names) => {
    for (const name of names) {
      if (name in bindings) continue
      const declaration = declared.get(name)
      if (!declaration) {
        if (!EXPRESSION_GLOBALS.has(name)) bindings[name] = `unbound ${name}`
        continue
      }
      bindings[name] = declaration.text
      if (declaration.follow) resolveNames(freeIdentifiers(declaration.follow))
    }
  }
  const parsed = babelParse(`(${expression})`, { sourceType: 'module' }).program.body[0]
  resolveNames(freeIdentifiers(parsed.expression))
  return bindings
}

const templateSlugsOf = (paths) => paths.map((path) => String(path).replace(/^\/templates\//, ''))

/**
 * Every page that renders CapabilityTemplates, and per list the props that
 * decide which templates it renders: `capability`, and `exclude` and `limit`
 * as the page's own expression (checked against the page), the value it
 * evaluates to, and the `bindings` of the names it reads
 * (pageExpressionBindings, checked against the page too). A list without
 * `exclude` or `limit` means the page does not set the prop.
 */
export const CAPABILITY_LIST_PAGES = Object.freeze([
  {
    route: '/features/anti-spam-captcha',
    lists: [{
      capability: 'bot-protection',
      exclude: {
        expression: 'protectedTemplates.map((item) => String(item.to).replace(/^\\/templates\\//, \'\'))',
        value: (page) => templateSlugsOf(pageArrayField(page, 'protectedTemplates')),
        bindings: { protectedTemplates: 'const protectedTemplates = [object literals]' },
      },
    }],
  },
  {
    route: '/features/barcode-scanner-field',
    lists: [{
      capability: 'barcode-scanner',
      exclude: {
        expression: 'templateItems.map((item) => item.slug)',
        value: () => BARCODE_TEMPLATE_ITEMS.map((item) => item.slug),
        bindings: {
          templateItems: 'const templateItems = TEMPLATE_ITEMS',
          TEMPLATE_ITEMS: 'import { TEMPLATE_ITEMS } from \'~/data/seo/barcode-scanner-field.js\'',
        },
      },
    }],
  },
  {
    route: '/features/conditional-logic',
    lists: [{
      capability: 'conditional-logic',
      exclude: {
        expression: 'logicTemplates.map((item) => String(item.to).replace(/^\\/templates\\//, \'\'))',
        value: (page) => templateSlugsOf(pageArrayField(page, 'logicTemplates')),
        bindings: { logicTemplates: 'const logicTemplates = [object literals]' },
      },
    }],
  },
  {
    route: '/features/digital-signature',
    lists: [{
      capability: 'signature-field',
      limit: {
        expression: '9 - signatureLeadItems.length',
        value: (page) => 9 - pageArrayLength(page, 'signatureLeadItems'),
        bindings: { signatureLeadItems: 'const signatureLeadItems = [object literals]' },
      },
    }],
  },
  {
    route: '/features/file-upload',
    lists: [{
      capability: 'file-upload',
      exclude: {
        expression: 'uploadTemplates.map((item) => String(item.to).replace(/^\\/templates\\//, \'\'))',
        value: (page) => templateSlugsOf(pageArrayField(page, 'uploadTemplates')),
        bindings: { uploadTemplates: 'const uploadTemplates = [object literals]' },
      },
    }],
  },
  {
    route: '/features/google-drive-integration',
    lists: [{
      capability: 'file-upload',
      exclude: {
        expression: 'useCaseTemplates',
        value: () => [...USE_CASE_TEMPLATES],
        bindings: {
          useCaseTemplates: 'const useCaseTemplates = [...USE_CASE_TEMPLATES]',
          USE_CASE_TEMPLATES: 'import { USE_CASE_TEMPLATES } from \'~/data/seo/google-drive-integration.js\'',
        },
      },
    }],
  },
  {
    route: '/features/multi-step-forms',
    lists: [{
      capability: 'form-styles-and-pages',
      exclude: {
        expression: 'stepTemplates.map((item) => String(item.to).replace(/^\\/templates\\//, \'\'))',
        value: (page) => templateSlugsOf(pageArrayField(page, 'stepTemplates')),
        bindings: { stepTemplates: 'const stepTemplates = [object literals]' },
      },
    }],
  },
  {
    route: '/features/pdf-export',
    lists: [{
      capability: 'response-pdf',
      exclude: {
        expression: 'relatedLinks.filter((item) => typeof item.to === \'string\').map((item) => String(item.to).replace(/^\\/templates\\//, \'\'))',
        value: (page) => templateSlugsOf(pageArrayField(page, 'relatedLinks')),
        bindings: { relatedLinks: 'const relatedLinks = [object literals]' },
      },
    }],
  },
  {
    route: '/features/prefilled-links',
    lists: [{ capability: 'read-only-prefill' }],
  },
  {
    route: '/features/quiz-builder',
    lists: [{ capability: 'option-scores' }],
  },
  {
    route: '/features/quote-acceptance',
    lists: [{
      capability: 'calculated-fields',
      exclude: {
        expression: 'calculatedTemplatesExcluded',
        value: () => [...CALCULATED_TEMPLATES_EXCLUDED],
        bindings: {
          calculatedTemplatesExcluded: 'const calculatedTemplatesExcluded = CALCULATED_TEMPLATES_EXCLUDED',
          CALCULATED_TEMPLATES_EXCLUDED: 'import { CALCULATED_TEMPLATES_EXCLUDED } from \'~/data/seo/quote-acceptance.js\'',
        },
      },
    }],
  },
])

/** The capability index the pages render from, as the build makes it. */
export function readCapabilityIndex() {
  return buildTemplateCapabilityIndexModule(readTemplateContentFiles(), { covers: readTemplateCoverFiles() })
}

/** The snapshot a page should have: the sorted slugs of each list it renders. */
export function capabilityListSnapshot(page, index = readCapabilityIndex()) {
  const pageFile = capabilityListPageFile(page.route)
  const lists = page.lists.map((list) => ({
    capability: list.capability,
    templates: capabilityTemplatesListed(index, list.capability, {
      exclude: list.exclude ? list.exclude.value(pageFile) : [],
      limit: list.limit ? list.limit.value(pageFile) : CAPABILITY_TEMPLATES_LIMIT,
    }).map((template) => template.slug).sort(),
  }))
  return lists.length === 1
    ? { route: page.route, capability: lists[0].capability, templates: lists[0].templates }
    : { route: page.route, lists: [...lists].sort((a, b) => a.capability.localeCompare(b.capability)) }
}

/** Stable file text of a snapshot. */
export const serializeCapabilityListSnapshot = (snapshot) => `${JSON.stringify(snapshot, null, 2)}\n`
