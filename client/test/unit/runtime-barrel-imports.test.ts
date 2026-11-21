import { parse as parseScript } from '@babel/parser'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const barrels = new Set(['api', 'api/index', 'composables', 'composables/index']
  .map((path) => resolve(clientRoot, path)))
const ignoredDirectories = new Set(['node_modules', '.nuxt', '.output', '.git', 'dist'])

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return ignoredDirectories.has(entry.name) ? [] : sourceFiles(path)
    return /\.(?:[cm]?[jt]s|vue)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

function isBarrel(specifier: string, importer: string): boolean {
  const path = /^[~@]{1,2}\//.test(specifier)
    ? resolve(clientRoot, specifier.replace(/^[~@]{1,2}\//, ''))
    : specifier.startsWith('.') || isAbsolute(specifier)
      ? resolve(dirname(importer), specifier)
      : specifier
  return barrels.has(path.replace(/\.[cm]?[jt]s$/, ''))
}

function barrelImports(source: string, filename: string): string[] {
  const scripts = filename.endsWith('.vue')
    ? (() => {
        const { descriptor } = parseSfc(source, { filename })
        return [descriptor.script, descriptor.scriptSetup].flatMap((script) => script ? [script.content] : [])
      })()
    : [source]
  const imports: string[] = []

  function inspect(node: any) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(inspect)
      return
    }

    let source
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type)
      && node.importKind !== 'type' && node.exportKind !== 'type') {
      if (!node.specifiers?.length || node.specifiers.some((binding: any) => binding.importKind !== 'type')) {
        source = node.source
      }
    } else if (node.type === 'ImportExpression') {
      source = node.source
    } else if (node.type === 'CallExpression') {
      const callee = node.callee
      if (callee.type === 'Import'
        || (callee.type === 'Identifier' && callee.name === 'require')
        || (callee.type === 'MemberExpression'
          && ['vi', 'vitest'].includes(callee.object?.name)
          && ['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock'].includes(callee.property?.name))) {
        source = node.arguments[0]
      }
    }

    const specifier = source?.type === 'StringLiteral'
      ? source.value
      : source?.type === 'TemplateLiteral' && source.expressions.length === 0
        ? source.quasis[0].value.cooked
        : null
    if (specifier && isBarrel(specifier, filename)) imports.push(specifier)
    Object.values(node).forEach(inspect)
  }

  for (const script of scripts) {
    inspect(parseScript(script, {
      sourceType: 'unambiguous',
      plugins: ['typescript'],
      createImportExpressions: true,
    }))
  }
  return imports
}

describe('runtime imports avoid cyclic API and query barrels', () => {
  it.each([
    ['named alias', "import { formsApi as api } from '~/api'"],
    ['multiple APIs', "import { authApi, billingApi } from '@/api/index'"],
    ['index extension', "import { apiService } from '~/api/index.js'"],
    ['relative barrel', "import { apiService } from '../api'"],
    ['relative index', "import { formsApi } from '../api/index.js'"],
    ['query index', "import { useForms } from '~/composables/index.js'"],
    ['query directory', "import { useForms } from '@/composables'"],
    ['re-export', "export { formsApi } from '~/api'"],
    ['export all', "export * from '@/api/index.js'"],
    ['dynamic import', "const api = import('~/api')"],
    ['dynamic template literal', 'const api = import(`~/api`)'],
    ['require', "const api = require('../api/index')"],
    ['mock', "vi.mock('~/api', () => ({ formsApi: {} }))"],
    ['dynamic mock', "vi.mock(import('~/api'), () => ({ formsApi: {} }))"],
    ['query mock', "vi.mock('~/composables/index.js', () => ({}))"],
    ['actual import', "vi.importActual('@/api/index.js')"],
  ])('detects %s', (_label, source) => {
    expect(barrelImports(source, resolve(clientRoot, 'components/probe.js'))).toHaveLength(1)
  })

  it('inspects Vue script blocks without treating template copy as imports', () => {
    const source = '<template><p>~/api</p></template><script setup>import { formsApi } from "~/api"</script>'
    expect(barrelImports(source, resolve(clientRoot, 'components/probe.vue'))).toEqual(['~/api'])
  })

  it('allows leaf imports, type-only imports, and strings describing barrels', () => {
    const source = `
      import { apiService } from '~/api/base'
      import { formsApi as api } from '@/api/forms'
      import { useForms } from '~/composables/query/forms/useForms.js'
      import type { Api } from '~/api'
      import { type ApiOptions } from '~/api'
      const description = "import { formsApi } from '~/api'"
      // import { billingApi } from '~/api'
      vi.mock('~/api/billing', () => ({}))
      import('~/api/oidc')
    `
    expect(barrelImports(source, resolve(clientRoot, 'components/probe.ts'))).toEqual([])
  })

  // Reads every client source file, which under a full parallel run can take
  // longer than the 5 s unit default (5.8 s in one preflight).
  it('keeps application imports, dynamic imports, and test mocks on leaf modules', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(clientRoot)) {
      const source = readFileSync(file, 'utf8')
      // Avoid parsing files which cannot refer to either barrel. Parse candidates
      // so comments and regression fixtures are not mistaken for runtime imports.
      if (!/['"`][^'"`\n]*(?:api|composables)(?:\/index(?:\.[cm]?[jt]s)?|\/)?['"`]/.test(source)) continue
      for (const specifier of barrelImports(source, file)) {
        offenders.push(`${relative(clientRoot, file)} imports ${specifier}`)
      }
    }
    expect(offenders).toEqual([])
  }, 30_000)
})
