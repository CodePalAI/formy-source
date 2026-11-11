/*
  The public-form chunk planner (scripts/public-form-chunks.mjs).

  FORMY-PHP-35: a respondent fetched 82 files for the form page alone, and one
  gov network dropped a different one on almost every visit. The planner merges
  the page's closure into few files under three rules: no other page or lazy
  part loads more than the budget of JavaScript it did not load before, none
  loads CSS it did not load before, and no merge creates a cycle between
  chunks. A second pass takes merged chunks apart again where their groups
  fit elsewhere, under the same rules. The hand-made graphs pin each rule; the
  random graphs check all of them, recomputed from the plan alone, on shapes
  nobody thought to write.
*/
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  ENTRY_CHUNK,
  estimateBrotliBytes,
  planPublicFormChunks,
  publicFormManualChunks,
  runsOnLoad,
} from '../../scripts/public-form-chunks.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PAGE = '/c/pages/forms/[slug]/index.vue'
const EDIT = '/c/pages/forms/[slug]/edit.vue'
const OTHER = '/c/pages/other.vue'
const LAYOUT = '/c/layouts/empty.vue'
const INPUT = '/c/components/forms/core/CheckboxInput.vue'
const isPart = (id: string) => id === LAYOUT || id.startsWith('/c/components/forms/core/')

type Node = { imports?: string[], lazy?: string[], entry?: boolean, size?: number }

function graph(nodes: Record<string, Node>) {
  const info = (id: string) => nodes[id]
    ? {
        importedIds: nodes[id].imports ?? [],
        dynamicallyImportedIds: nodes[id].lazy ?? [],
        isEntry: !!nodes[id].entry,
        isExternal: false,
      }
    : null
  return {
    ids: Object.keys(nodes),
    info,
    sizeOf: (id: string) => nodes[id]?.size ?? 0,
  }
}

const groupsOf = (plan: ReturnType<typeof planPublicFormChunks>) =>
  plan.groups.map((group) => [...group.modules].sort()).sort((a, b) => a[0].localeCompare(b[0]))

describe('planPublicFormChunks', () => {
  it('plans only the form page closure: not the entry, not the page module, not other pages', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, imports: ['vue'], lazy: [PAGE, EDIT] },
        vue: {},
        [PAGE]: { imports: ['vue', 'input'] },
        input: { imports: ['vue'], size: 100 },
        [EDIT]: { imports: ['editor'] },
        editor: { size: 100 },
      }),
      budget: 1000,
    })
    expect(plan.groups.map((group) => group.modules)).toEqual([['input']])
    expect([...plan.assignment.keys()].filter((id) => plan.assignment.get(id) !== ENTRY_CHUNK)).toEqual(['input'])
    expect(plan.pageId).toBe(PAGE)
  })

  // Rollup treats each manual chunk as an entry with nothing loaded before it:
  // left to Rollup, vue (imported by the entry and by the group) would move
  // out of the entry chunk into a file of its own.
  it('keeps the whole app entry closure in the one entry chunk', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, imports: ['vue', 'router'], lazy: [PAGE] },
        router: { imports: ['vue'] },
        vue: {},
        [PAGE]: { imports: ['vue', 'input'] },
        input: { imports: ['vue'], size: 100 },
      }),
      budget: 1000,
    })
    expect(Object.fromEntries(plan.assignment)).toEqual({
      entry: ENTRY_CHUNK,
      router: ENTRY_CHUNK,
      vue: ENTRY_CHUNK,
      input: 'public-form-0',
    })
  })

  it('merges chunks when no other page loads more than the budget extra', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE, EDIT] },
        [PAGE]: { imports: ['shared', 'formOnly'] },
        [EDIT]: { imports: ['shared'] },
        shared: { size: 5000 },
        formOnly: { size: 800 },
      }),
      budget: 1000,
    })
    expect(groupsOf(plan)).toEqual([['formOnly', 'shared']])
    expect(plan.worstAddedBytes).toBe(800)
  })

  it('keeps chunks apart when merging would push another page over the budget', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE, EDIT] },
        [PAGE]: { imports: ['shared', 'formOnly'] },
        [EDIT]: { imports: ['shared'] },
        shared: { size: 5000 },
        formOnly: { size: 1200 },
      }),
      budget: 1000,
    })
    expect(groupsOf(plan)).toEqual([['formOnly'], ['shared']])
    expect(plan.worstAddedBytes).toBe(0)
  })

  it('counts the budget per page across merges, not per merge', () => {
    // Merging shared with x, then with y, adds 600 bytes to the editor each
    // time: allowed once, refused the second time.
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE, EDIT] },
        [PAGE]: { imports: ['shared', 'x', 'y'], lazy: ['lazyX', 'lazyY'] },
        [EDIT]: { imports: ['shared'] },
        lazyX: { imports: ['x'] },
        lazyY: { imports: ['y'] },
        shared: { size: 100 },
        x: { size: 600 },
        y: { size: 600 },
      }),
      budget: 1000,
    })
    expect(plan.groups).toHaveLength(2)
    expect(plan.worstAddedBytes).toBe(600)
  })

  it('never makes another page load CSS it did not load before', () => {
    const style = `${PAGE.replace('index.vue', 'Widget.vue')}?vue&type=style&index=0&scoped=1&lang.css`
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE, EDIT] },
        [PAGE]: { imports: ['shared', 'widget'] },
        [EDIT]: { imports: ['shared'] },
        shared: { size: 5000 },
        widget: { imports: [style], size: 10 },
        [style]: {},
      }),
      budget: 100_000,
    })
    expect(groupsOf(plan)).toEqual([[style, 'widget'], ['shared']])
  })

  it('never makes another page run a module that does something when it loads', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE, EDIT] },
        [PAGE]: { imports: ['shared', 'tracker'] },
        [EDIT]: { imports: ['shared'] },
        shared: { size: 5000 },
        tracker: { size: 10 },
      }),
      budget: 100_000,
      isPinned: (id: string) => id === 'tracker',
    })
    expect(groupsOf(plan)).toEqual([['shared'], ['tracker']])
  })

  it('treats lazy parts as pages of their own', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE] },
        [PAGE]: { imports: ['field', 'form'], lazy: ['picker'] },
        picker: { imports: ['field'], size: 10 },
        field: { size: 5000 },
        form: { size: 2000 },
      }),
      budget: 1000,
    })
    expect(groupsOf(plan)).toEqual([['field'], ['form']])
  })

  // Nuxt loads the page's layout and its globally registered inputs by name:
  // no import reaches them, yet the form cannot be used until they arrive.
  it('plans the parts hydration fetches with the page, though nothing imports them', () => {
    const nodes = {
      entry: { entry: true, imports: ['vue'], lazy: [PAGE, EDIT, LAYOUT, INPUT] },
      vue: {},
      [PAGE]: { imports: ['vue', 'form'] },
      form: { size: 100 },
      [LAYOUT]: { imports: ['vue'], size: 10 },
      [INPUT]: { imports: ['vcheckbox'], size: 50 },
      vcheckbox: { size: 20 },
      [EDIT]: { imports: ['editor'] },
      editor: { size: 100 },
    }
    const plan = planPublicFormChunks({ ...graph(nodes), budget: 1000, isHydrationPart: isPart })
    expect(groupsOf(plan)).toEqual([[INPUT, LAYOUT, 'form', 'vcheckbox']])
    expect(plan.hydrationParts).toBe(2)

    const unaware = planPublicFormChunks({ ...graph(nodes), budget: 1000 })
    expect(groupsOf(unaware)).toEqual([['form']])
  })

  it('bundles such a part with the page only within the budget of the pages that also load it', () => {
    const plan = planPublicFormChunks({
      ...graph({
        entry: { entry: true, lazy: [PAGE, LAYOUT, INPUT] },
        [PAGE]: { imports: ['form'] },
        form: { size: 5000 },
        [LAYOUT]: { size: 10 },
        [INPUT]: { imports: ['vcheckbox'], size: 50 },
        vcheckbox: { size: 20 },
      }),
      budget: 1000,
      isHydrationPart: isPart,
    })
    // The input renders on other pages too: there it would bring the whole form.
    expect(groupsOf(plan)).toEqual([[INPUT, LAYOUT, 'vcheckbox'], ['form']])
  })

  // The cheapest first merge puts formOnly with small (it costs the other
  // page 200 bytes). small then has nowhere left to go: with menu, the other
  // page would load 900 more; with picker, 200 + 700. Merging pairs never takes
  // a chunk apart again, so it stops at three. The second pass moves small to
  // picker and formOnly to menu, and every page stays within the budget.
  it('takes a merged chunk apart again when its groups fit elsewhere', () => {
    const nodes = {
      entry: { entry: true, lazy: [PAGE, EDIT, OTHER, '/c/pages/a.vue'] },
      [PAGE]: { imports: ['formOnly', 'small', 'menu', 'picker'] },
      [EDIT]: { imports: ['picker'] },
      [OTHER]: { imports: ['small'] },
      '/c/pages/a.vue': { imports: ['menu'] },
      formOnly: { size: 200 },
      small: { size: 100 },
      menu: { size: 900 },
      picker: { size: 700 },
    }
    const merged = planPublicFormChunks({ ...graph(nodes), budget: 800, refine: false })
    expect(groupsOf(merged)).toEqual([['formOnly', 'small'], ['menu'], ['picker']])

    const plan = checkPlan(nodes, 800)
    expect(groupsOf(plan)).toEqual([['formOnly', 'menu'], ['picker', 'small']])
    expect(plan.worstAddedBytes).toBe(700)
  })

  it('returns no plan when the page or its closure is missing', () => {
    const missing = planPublicFormChunks(graph({ entry: { entry: true, lazy: [OTHER] }, [OTHER]: {} }))
    expect(missing.assignment.size).toBe(0)
    const empty = planPublicFormChunks(graph({ entry: { entry: true, lazy: [PAGE] }, [PAGE]: {} }))
    expect(empty.assignment.size).toBe(0)
    const twoEntries = planPublicFormChunks(graph({
      entry: { entry: true, lazy: [PAGE] },
      worker: { entry: true },
      [PAGE]: { imports: ['input'] },
      input: {},
    }))
    expect(twoEntries.assignment.size).toBe(0)
  })
})

// Seeded so a failure reproduces.
function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

function randomApp(seed: number, { parts = false } = {}) {
  const next = random(seed)
  const count = 30 + Math.floor(next() * 40)
  const nodes: Record<string, Node> = {}
  const shared = Array.from({ length: count }, (_, index) => `m${index}`)
  // Edges only go to later modules, as in a real app with no import cycles.
  shared.forEach((id, index) => {
    const imports = shared.slice(index + 1).filter(() => next() < 0.08)
    if (next() < 0.15) imports.push(`${id}.vue?vue&type=style&index=0&lang.css`)
    nodes[id] = { imports, size: Math.floor(next() * 4000) }
    for (const dep of imports) if (dep.includes('type=style')) nodes[dep] = {}
  })
  const pick = (chance: number) => shared.filter(() => next() < chance)
  const pages = [PAGE, EDIT, OTHER, '/c/pages/a.vue', '/c/pages/b.vue']
  pages.forEach((page) => { nodes[page] = { imports: pick(0.12) } })
  nodes[PAGE].lazy = ['lazy1']
  nodes.lazy1 = { imports: pick(0.1) }
  nodes.entry = { entry: true, imports: pick(0.05), lazy: pages }
  if (parts) {
    // A layout and inputs only the entry's registries reach, sharing modules
    // with the pages, and one input another page imports itself.
    const inputs = [INPUT, '/c/components/forms/core/VCheckbox.vue', '/c/components/forms/core/SelectInput.vue']
    for (const id of [LAYOUT, ...inputs]) nodes[id] = { imports: pick(0.06), size: Math.floor(next() * 800) }
    nodes[INPUT].imports!.push(inputs[1])
    nodes[EDIT].imports!.push(inputs[2])
    nodes.entry.lazy!.push(LAYOUT, ...inputs)
  }
  return nodes
}

function checkPlan(nodes: Record<string, Node>, budget: number, isHydrationPart?: (id: string) => boolean) {
  const app = graph(nodes)
  const plan = planPublicFormChunks({ ...app, budget, isHydrationPart })
  const deps = (id: string) => nodes[id]?.imports ?? []
  const closure = (roots: string[], stop = new Set<string>()) => {
    const seen = new Set<string>()
    const pending = [...roots]
    while (pending.length) {
      const id = pending.pop()!
      if (seen.has(id) || stop.has(id) || !nodes[id]) continue
      seen.add(id)
      pending.push(...deps(id))
    }
    return seen
  }
  const entry = closure(['entry'])
  const parts = isHydrationPart ? Object.keys(nodes).filter((id) => isHydrationPart(id) && !entry.has(id)) : []
  const form = closure([...deps(PAGE), ...parts], entry)
  form.delete(PAGE)

  // Exactly the form closure is grouped, and the entry closure is one chunk
  // (with nothing to group, nothing is assigned at all).
  const grouped = [...plan.assignment].filter(([, chunk]) => chunk !== ENTRY_CHUNK).map(([id]) => id)
  expect(new Set(grouped)).toEqual(form)
  const inEntry = [...plan.assignment].filter(([, chunk]) => chunk === ENTRY_CHUNK).map(([id]) => id)
  expect(new Set(inEntry)).toEqual(form.size ? entry : new Set())

  // No cycle between chunks.
  const chunkOf = (id: string) => plan.assignment.get(id)
  const edges = new Map<string, Set<string>>()
  for (const id of form) {
    for (const dep of deps(id)) {
      const from = chunkOf(id)!
      const to = chunkOf(dep)
      if (to && to !== from) edges.set(from, (edges.get(from) ?? new Set()).add(to))
    }
  }
  const state = new Map<string, number>()
  const acyclic = (chunk: string): boolean => {
    if (state.get(chunk) === 1) return false
    if (state.get(chunk) === 2) return true
    state.set(chunk, 1)
    for (const next of edges.get(chunk) ?? []) if (!acyclic(next)) return false
    state.set(chunk, 2)
    return true
  }
  for (const chunk of new Set(plan.assignment.values())) expect(acyclic(chunk)).toBe(true)

  // Every page and lazy part: no new CSS, extra bytes within budget.
  const membersOf = new Map<string, string[]>()
  for (const [id, chunk] of plan.assignment) membersOf.set(chunk, [...(membersOf.get(chunk) ?? []), id])
  const loadable = new Set(Object.values(nodes).flatMap((node) => node.lazy ?? []))
  let worst = 0
  for (const id of loadable) {
    if (entry.has(id)) continue
    const roots = id === PAGE ? [id, ...parts] : [id]
    const needs = new Set([...closure(roots, entry)].filter((module) => form.has(module)))
    const chunks = new Set([...needs].map(chunkOf))
    for (const chunk of chunks) for (const next of closureOfChunk(chunk!, edges)) chunks.add(next)
    // Every page loads the entry chunk already.
    const loaded = [...chunks].filter((chunk) => chunk !== ENTRY_CHUNK).flatMap((chunk) => membersOf.get(chunk!) ?? [])
    const extra = loaded.filter((module) => !needs.has(module))
    expect(extra.filter((module) => module.includes('type=style'))).toEqual([])
    const bytes = extra.reduce((total, module) => total + app.sizeOf(module), 0)
    expect(bytes).toBeLessThanOrEqual(budget)
    worst = Math.max(worst, bytes)
  }
  expect(plan.worstAddedBytes).toBe(worst)
  return plan
}

function closureOfChunk(chunk: string, edges: Map<string, Set<string>>) {
  const seen = new Set<string>()
  const pending = [chunk]
  while (pending.length) {
    const next = pending.pop()!
    if (seen.has(next)) continue
    seen.add(next)
    pending.push(...(edges.get(next) ?? []))
  }
  return seen
}

describe('planPublicFormChunks on random apps', () => {
  it('keeps every rule and still merges', () => {
    let before = 0
    let after = 0
    for (let seed = 1; seed <= 60; seed++) {
      const nodes = randomApp(seed)
      const plan = checkPlan(nodes, 3000)
      const unmerged = checkPlan(nodes, 0)
      before += unmerged.groups.length
      after += plan.groups.length
    }
    expect(after).toBeLessThan(before * 0.85)
  })

  it('keeps every rule with parts only hydration reaches, and plans them with the page', () => {
    let partFiles = 0
    let partsSeen = 0
    for (let seed = 1; seed <= 60; seed++) {
      const nodes = randomApp(seed, { parts: true })
      const plan = checkPlan(nodes, 3000, isPart)
      const parts = Object.keys(nodes).filter(isPart)
      partsSeen += parts.length
      partFiles += new Set(parts.map((id) => plan.assignment.get(id)).filter(Boolean)).size
    }
    // Random modules carry CSS often enough that most parts stay apart, but
    // the rules still let some share a file with another part or the form.
    expect(partFiles).toBeLessThan(partsSeen)
  })

  it('never ends with more chunks than merging alone, and often with fewer', () => {
    let merged = 0
    let refined = 0
    for (let seed = 1; seed <= 60; seed++) {
      for (const parts of [false, true]) {
        const nodes = randomApp(seed, { parts })
        const plan = checkPlan(nodes, 3000, parts ? isPart : undefined)
        const alone = planPublicFormChunks({ ...graph(nodes), budget: 3000, isHydrationPart: parts ? isPart : undefined, refine: false })
        expect(plan.groups.length).toBeLessThanOrEqual(alone.groups.length)
        merged += alone.groups.length
        refined += plan.groups.length
      }
    }
    expect(refined).toBeLessThan(merged)
  })

  // Merging across a chain (a -> x -> b into one chunk importing x) always
  // costs at least as much as merging along it, so only a tie picks it, and
  // modules that cost nothing tie everywhere.
  it('never creates a cycle between chunks, even when every merge is free', () => {
    // a -> x -> b, each needed by more pages than the last. With nothing
    // costing anything, the first pair the planner meets is b and a: one
    // chunk that imports x, which imports it back.
    const plan = checkPlan({
      entry: { entry: true, lazy: [PAGE, EDIT, OTHER] },
      [PAGE]: { imports: ['a', 'b'] },
      [EDIT]: { imports: ['x'] },
      [OTHER]: { imports: ['b'] },
      a: { imports: ['x'], size: 0 },
      x: { imports: ['b'], size: 0 },
      b: { size: 0 },
    }, 0)
    expect(plan.groups).toHaveLength(1)
  })

  it('is deterministic', () => {
    const nodes = randomApp(7)
    const first = planPublicFormChunks({ ...graph(nodes), budget: 3000 })
    const second = planPublicFormChunks({ ...graph(nodes), budget: 3000 })
    expect([...second.assignment]).toEqual([...first.assignment])
  })

  // Rollup lists modules in the order it loaded them, which differs between
  // builds of the same code; the second pass used to land on 35 or 36 chunks
  // for the same form depending on it.
  it('gives the same chunks whatever order the modules and imports are listed in', () => {
    const shuffle = <T>(items: T[], next: () => number) => {
      const copy = [...items]
      for (let index = copy.length - 1; index > 0; index--) {
        const other = Math.floor(next() * (index + 1))
        ;[copy[index], copy[other]] = [copy[other], copy[index]]
      }
      return copy
    }
    for (let seed = 1; seed <= 30; seed++) {
      for (const parts of [false, true]) {
        const nodes = randomApp(seed, { parts })
        const next = random(seed * 31 + 7)
        // Sizes that often tie, which is where the order used to decide.
        for (const node of Object.values(nodes)) if (node.size !== undefined) node.size = next() < 0.5 ? 500 : 1000
        const reordered: Record<string, Node> = {}
        for (const id of shuffle(Object.keys(nodes), next)) {
          const node = nodes[id]
          reordered[id] = {
            ...node,
            imports: node.imports && shuffle(node.imports, next),
            lazy: node.lazy && shuffle(node.lazy, next),
          }
        }
        const options = { budget: 2000, isHydrationPart: parts ? isPart : undefined }
        const plan = planPublicFormChunks({ ...graph(nodes), ...options })
        const again = planPublicFormChunks({ ...graph(reordered), ...options })
        expect(groupsOf(again)).toEqual(groupsOf(plan))
        expect([...again.assignment].sort()).toEqual([...plan.assignment].sort())
      }
    }
  })
})

describe('publicFormManualChunks', () => {
  const api = (app: ReturnType<typeof graph>) => ({
    getModuleIds: vi.fn(() => app.ids[Symbol.iterator]()),
    getModuleInfo: (id: string) => ({ ...app.info(id), code: 'export const x = 1', ast: { body: [] } }),
    getIncludedDependencies: (id: string) => {
      const meta = app.info(id)
      return meta && { imports: meta.importedIds, dynamicImports: meta.dynamicallyImportedIds }
    },
  })

  it('plans once per build and names only the form closure', () => {
    const app = graph({
      entry: { entry: true, lazy: [PAGE] },
      [PAGE]: { imports: ['a', 'b'] },
      a: { imports: ['b'] },
      b: {},
    })
    const rollup = api(app)
    const log = vi.fn()
    const manualChunks = publicFormManualChunks({ budget: 1000, log })
    const names = app.ids.map((id) => manualChunks(id, rollup))
    expect(rollup.getModuleIds).toHaveBeenCalledTimes(1)
    expect(names).toEqual([ENTRY_CHUNK, undefined, 'public-form-0', 'public-form-0'])
    expect(log).toHaveBeenCalledWith(expect.stringContaining('2 modules of the public form (0 of its parts loaded by name) in 1 chunks'))
  })

  it('plans on the tree-shaken graph, not on every import as written', () => {
    // The entry imports a barrel that re-exports the form's heavy module.
    // As written, the entry reaches it; after tree-shaking, only the page does.
    const written = graph({
      entry: { entry: true, imports: ['barrel'], lazy: [PAGE] },
      barrel: { imports: ['used', 'heavy'] },
      used: {},
      heavy: {},
      [PAGE]: { imports: ['heavy', 'a'] },
      a: {},
    })
    const shaken = graph({
      entry: { entry: true, imports: ['used'], lazy: [PAGE] },
      barrel: {},
      used: {},
      heavy: {},
      [PAGE]: { imports: ['heavy', 'a'] },
      a: {},
    })
    const rollup = { ...api(written), getIncludedDependencies: api(shaken).getIncludedDependencies }
    const manualChunks = publicFormManualChunks({ budget: 1000, log: vi.fn() })
    const names = Object.fromEntries(written.ids.map((id) => [id, manualChunks(id, rollup)]))
    expect(names.entry).toBe(ENTRY_CHUNK)
    expect(names.used).toBe(ENTRY_CHUNK)
    expect(names.barrel).toBeUndefined()
    expect(names.heavy).toBe('public-form-0')
    expect(names.a).toBe('public-form-0')
  })

  it('refuses to plan without the Rollup patch instead of planning on the wrong graph', () => {
    const { getModuleIds, getModuleInfo } = api(graph({ entry: { entry: true } }))
    const manualChunks = publicFormManualChunks({ log: vi.fn() })
    expect(() => manualChunks('entry', { getModuleIds, getModuleInfo } as never))
      .toThrow(/getIncludedDependencies: client\/patches\/rollup\+\*\.patch did not apply/)
  })

  it('gets the tree-shaken graph from the installed, patched Rollup', async () => {
    const { rollup } = await import('rollup')
    const files: Record<string, string> = {
      '/app/entry.js': `import { used } from '/app/barrel.js'\nconsole.log(used())\nglobalThis.pages = [() => import('${PAGE}'), () => import('${OTHER}')]\n`,
      '/app/barrel.js': `export { used } from '/app/used.js'\nexport { heavy } from '/app/heavy.js'\n`,
      '/app/used.js': `export const used = () => 'USED_MARKER'\n`,
      '/app/heavy.js': `export const heavy = () => 'HEAVY_MARKER'\n`,
      '/app/shared.js': `export const shared = () => 'SHARED_MARKER'\n`,
      '/app/form-only.js': `export const formOnly = () => 'FORM_ONLY_MARKER'\n`,
      [PAGE]: `import { heavy, used } from '/app/barrel.js'\nimport { shared } from '/app/shared.js'\nimport { formOnly } from '/app/form-only.js'\nexport default () => heavy() + used() + shared() + formOnly()\n`,
      [OTHER]: `import { shared } from '/app/shared.js'\nexport default () => shared()\n`,
    }
    let seen: unknown
    const planner = publicFormManualChunks({ budget: 100_000, log: vi.fn() })
    const bundle = await rollup({
      input: '/app/entry.js',
      // As in Vite's client build.
      preserveEntrySignatures: false,
      plugins: [{
        name: 'files',
        resolveId: (id) => (id in files ? id : null),
        load: (id) => files[id] ?? null,
      }],
    })
    const { output } = await bundle.generate({
      format: 'es',
      onlyExplicitManualChunks: true,
      manualChunks(id, meta) {
        seen ??= meta.getIncludedDependencies?.('/app/entry.js')
        return planner(id, meta as never)
      },
    })
    await bundle.close()

    // Through the barrel, the entry needs only `used`.
    expect(seen).toEqual({ imports: ['/app/used.js'], dynamicImports: [PAGE, OTHER] })
    const chunks = output.filter((item) => item.type === 'chunk')
    const entry = chunks.find((chunk) => chunk.isEntry)!
    expect(entry.code).toContain('USED_MARKER')
    expect(entry.code).not.toContain('HEAVY_MARKER')
    const form = chunks.find((chunk) => chunk.facadeModuleId === PAGE)!
    // The page loads the entry, which keeps `used`, and one chunk with
    // everything else it needs: four files in all, nothing split off.
    expect(form.imports).toHaveLength(2)
    expect(form.imports).toContain(entry.fileName)
    expect(chunks).toHaveLength(4)
    const group = chunks.find((chunk) => form.imports.includes(chunk.fileName) && !chunk.isEntry)!
    expect(group.code).toContain('HEAVY_MARKER')
    expect(group.code).toContain('SHARED_MARKER')
    expect(group.code).toContain('FORM_ONLY_MARKER')
  })

  it('is wired into the client build only, with explicit chunks only', () => {
    const nuxtConfig = readFileSync(resolve(clientRoot, 'nuxt.config.ts'), 'utf8')
    expect(nuxtConfig).toMatch(/'vite:extendConfig'\(config, \{isClient\}\) \{\s*if \(!isClient\) return/)
    expect(nuxtConfig).toMatch(/manualChunks = publicFormManualChunks\(\)/)
    expect(nuxtConfig).toMatch(/onlyExplicitManualChunks = true/)
  })
})

describe('runsOnLoad', () => {
  const program = (...types: string[]) => ({ body: types.map((type) => ({ type })) })

  it('passes a module that only imports, declares and exports', () => {
    expect(runsOnLoad(program(
      'ImportDeclaration',
      'VariableDeclaration',
      'FunctionDeclaration',
      'ClassDeclaration',
      'ExportNamedDeclaration',
      'ExportDefaultDeclaration',
      'ExportAllDeclaration',
    ))).toBe(false)
    expect(runsOnLoad({ body: [{ type: 'ExpressionStatement', directive: 'use strict' }] })).toBe(false)
  })

  it('pins a module with a top-level call, block or loop, or no syntax tree', () => {
    expect(runsOnLoad(program('ImportDeclaration', 'ExpressionStatement'))).toBe(true)
    expect(runsOnLoad(program('IfStatement'))).toBe(true)
    expect(runsOnLoad(program('ForOfStatement'))).toBe(true)
    expect(runsOnLoad(null)).toBe(true)
  })
})

describe('estimateBrotliBytes', () => {
  it('measures minified, compressed code and survives code esbuild cannot parse', () => {
    const code = `export function longName(parameter) {\n  return parameter + ${'1 + '.repeat(200)}1\n}\n`
    expect(estimateBrotliBytes(code)).toBeGreaterThan(0)
    expect(estimateBrotliBytes(code)).toBeLessThan(code.length / 4)
    expect(estimateBrotliBytes('this is not { javascript')).toBeGreaterThan(0)
    expect(estimateBrotliBytes(null)).toBe(0)
  })
})
