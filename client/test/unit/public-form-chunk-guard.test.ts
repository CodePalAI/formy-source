/*
  The /forms/ file-count guard (scripts/public-form-chunk-guard.mjs).

  FORMY-PHP-35: one gov network dropped a different module of the public form's
  93 on almost every visit, and each drop left the respondent without a form.
  The bundling keeps the count low; the guard fails the production client build
  when it creeps back up. These tests pin what it counts and when it fails:
  what the form needs before a respondent can use it, the files hydration
  fetches for its layout and its inputs included.
*/
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  PUBLIC_FORM_HYDRATION_PARTS,
  isPublicFormHydrationPart,
  publicFormChunkGuard,
  publicFormFiles,
} from '../../scripts/public-form-chunk-guard.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PAGE = '/app/client/pages/forms/[slug]/index.vue'
const LAYOUT = '/app/client/layouts/empty.vue'
const CHECKBOX = '/app/client/components/forms/core/CheckboxInput.vue'
const VCHECKBOX = '/app/client/components/forms/core/components/VCheckbox.vue'

function chunk(fileName, { imports = [], dynamicImports = [], isEntry = false, facadeModuleId = null, moduleIds = [] } = {}) {
  return {
    type: 'chunk',
    fileName,
    imports,
    dynamicImports,
    isEntry,
    facadeModuleId,
    moduleIds: facadeModuleId && !moduleIds.length ? [facadeModuleId] : moduleIds,
  }
}

function bundleOf(...chunks) {
  return Object.fromEntries([
    ...chunks.map((output) => [output.fileName, output]),
    ['_nuxt/entry.css', { type: 'asset', fileName: '_nuxt/entry.css' }],
  ])
}

const sample = bundleOf(
  chunk('_nuxt/entry.js', {
    isEntry: true,
    imports: ['_nuxt/vendor.js'],
    dynamicImports: ['_nuxt/form.js', '_nuxt/edit.js', '_nuxt/empty.js', '_nuxt/checkbox.js'],
  }),
  chunk('_nuxt/vendor.js'),
  chunk('_nuxt/empty.js', { facadeModuleId: LAYOUT, imports: ['_nuxt/vendor.js'] }),
  chunk('_nuxt/checkbox.js', { facadeModuleId: CHECKBOX, moduleIds: [CHECKBOX, VCHECKBOX], imports: ['_nuxt/checkbox-dep.js'] }),
  chunk('_nuxt/checkbox-dep.js'),
  chunk('_nuxt/form.js', { facadeModuleId: PAGE, imports: ['_nuxt/inputs.js', '_nuxt/vendor.js'], dynamicImports: ['_nuxt/lazy.js'] }),
  chunk('_nuxt/inputs.js', { imports: ['_nuxt/shared.js'] }),
  chunk('_nuxt/shared.js', { imports: ['_nuxt/inputs.js'] }),
  chunk('_nuxt/lazy.js', { imports: ['_nuxt/lazy-dep.js'] }),
  chunk('_nuxt/lazy-dep.js'),
  chunk('_nuxt/edit.js', { facadeModuleId: '/app/client/pages/forms/[slug]/edit.vue', imports: ['_nuxt/editor.js'] }),
  chunk('_nuxt/editor.js'),
)

function run(guard, bundle, { ssr = false } = {}) {
  const context = {
    error: vi.fn((message) => { throw new Error(message) }),
    info: vi.fn(),
  }
  guard.configResolved({ build: { ssr } })
  guard.generateBundle.call(context, {}, bundle)
  return context
}

describe('publicFormFiles', () => {
  it('counts the entry, the page closure and the layout and inputs hydration fetches, each file once', () => {
    expect(publicFormFiles(sample).files.sort()).toEqual([
      '_nuxt/checkbox-dep.js',
      '_nuxt/checkbox.js',
      '_nuxt/empty.js',
      '_nuxt/entry.js',
      '_nuxt/form.js',
      '_nuxt/inputs.js',
      '_nuxt/shared.js',
      '_nuxt/vendor.js',
    ])
  })

  it('does not count the lazy parts the page imports itself', () => {
    expect(publicFormFiles(sample).files).not.toContain('_nuxt/lazy.js')
    expect(publicFormFiles(sample).files).not.toContain('_nuxt/lazy-dep.js')
  })

  it('counts an input once it is bundled into another file, through that file', () => {
    const bundled = bundleOf(
      chunk('_nuxt/entry.js', { isEntry: true, dynamicImports: ['_nuxt/form.js'] }),
      chunk('_nuxt/form.js', { facadeModuleId: PAGE, imports: ['_nuxt/public-form-0.js'] }),
      chunk('_nuxt/public-form-0.js', { moduleIds: ['/app/client/components/open/forms/OpenForm.vue', CHECKBOX, LAYOUT] }),
    )
    expect(publicFormFiles(bundled).files.sort()).toEqual(['_nuxt/entry.js', '_nuxt/form.js', '_nuxt/public-form-0.js'])
    expect(publicFormFiles(bundled).missingParts).toEqual([])
  })

  it('names a part it cannot find, so a stale pattern cannot shrink the count unnoticed', () => {
    const { ['_nuxt/empty.js']: _layout, ...withoutLayout } = sample
    expect(publicFormFiles(withoutLayout).missingParts).toEqual([PUBLIC_FORM_HYDRATION_PARTS[0]])
  })

  it('returns null when the public form page has no chunk of its own', () => {
    const { ['_nuxt/form.js']: _page, ...withoutPage } = sample
    expect(publicFormFiles(withoutPage)).toBeNull()
  })

  it('does not take the form editor or another page under /forms for the public form', () => {
    expect(publicFormFiles(sample).files).not.toContain('_nuxt/edit.js')
  })
})

describe('the parts of the public form hydration fetches', () => {
  const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

  it('include the layout the public form page asks for', () => {
    const layout = read('pages/forms/[slug]/index.vue').match(/definePageMeta\(\{[\s\S]*?layout: '([\w-]+)'/)?.[1]
    expect(layout).toBeTruthy()
    expect(isPublicFormHydrationPart(`/app/client/layouts/${layout}.vue`)).toBe(true)
  })

  it('include the inputs, which are registered globally and so loaded one lazy file each', () => {
    const nuxtConfig = read('nuxt.config.ts')
    expect(nuxtConfig).toMatch(/path: '~\/components\/forms\/core',\s*pathPrefix: false,\s*global: true/)
    expect(isPublicFormHydrationPart(CHECKBOX)).toBe(true)
    expect(isPublicFormHydrationPart(VCHECKBOX)).toBe(true)
    expect(isPublicFormHydrationPart('/app/client/components/forms/core/validation/HasError.vue')).toBe(true)
  })

  it('include every input BlockRenderer picks by name rather than loading lazily itself', () => {
    const renderer = read('components/open/forms/BlockRenderer.vue')
    const registry = read('composables/components/useComponentRegistry.js')
    const named = new Set(renderer.match(/'[A-Z]\w+Input'/g)?.map((name) => name.slice(1, -1)))
    const lazy = new Set(registry.match(/\['([A-Z]\w+)', /g)?.map((entry) => entry.slice(2, -3)))
    const byName = [...named].filter((name) => !lazy.has(name))
    expect(byName.length).toBeGreaterThan(5)
    for (const name of byName) {
      expect(isPublicFormHydrationPart(`/app/client/components/forms/core/${name}.vue`), name).toBe(true)
      expect(() => read(`components/forms/core/${name}.vue`), name).not.toThrow()
    }
  })

  it('leave out the page itself, other layouts and the heavy inputs, which load on demand', () => {
    expect(isPublicFormHydrationPart(PAGE)).toBe(false)
    expect(isPublicFormHydrationPart('/app/client/layouts/dashboard.vue')).toBe(false)
    expect(isPublicFormHydrationPart('/app/client/components/forms/heavy/DateInput.vue')).toBe(false)
    expect(isPublicFormHydrationPart('/app/client/components/forms/core/TextInput.vue?vue&type=style&index=0&lang.css')).toBe(false)
  })
})

describe('publicFormChunkGuard', () => {
  it('passes at the cap and reports the count', () => {
    const context = run(publicFormChunkGuard({ maxFiles: 8 }), sample)
    expect(context.error).not.toHaveBeenCalled()
    expect(context.info).toHaveBeenCalledWith(expect.stringContaining('8 JavaScript files'))
  })

  it('fails the build one file over the cap', () => {
    expect(() => run(publicFormChunkGuard({ maxFiles: 7 }), sample))
      .toThrow(/needs 8 JavaScript files .* the cap is 7/)
  })

  it('fails the build rather than undercount when a part of the form went missing', () => {
    const { ['_nuxt/checkbox.js']: _input, ...withoutInputs } = sample
    expect(() => run(publicFormChunkGuard({ maxFiles: 50 }), withoutInputs)).toThrow(/PUBLIC_FORM_HYDRATION_PARTS/)
  })

  it('fails the build rather than passing when it cannot find the page', () => {
    const { ['_nuxt/form.js']: _page, ...withoutPage } = sample
    expect(() => run(publicFormChunkGuard({ maxFiles: 50 }), withoutPage)).toThrow(/no chunk for pages\/forms/)
  })

  it('leaves the server build alone', () => {
    const context = run(publicFormChunkGuard({ maxFiles: 1 }), sample, { ssr: true })
    expect(context.error).not.toHaveBeenCalled()
    expect(context.info).not.toHaveBeenCalled()
  })

  it('is wired into the production client build', () => {
    const nuxtConfig = readFileSync(resolve(clientRoot, 'nuxt.config.ts'), 'utf8')
    expect(nuxtConfig).toMatch(/publicFormChunkGuard\(\{maxFiles: PUBLIC_FORM_MAX_FILES\}\)/)
  })
})
