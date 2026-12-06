// Bundles the public form (/forms/<slug>) into a few files without making any
// other page pay for it (FORMY-PHP-35).
//
// Rollup splits code by "which pages need it": every distinct set of pages
// sharing a module becomes its own chunk. The form page shares its inputs,
// logic and layout with the editor, the dashboard and dozens of other pages in
// slightly different combinations, so a respondent fetched 82 files for the
// page alone, and one gov network dropped a different one on almost every
// visit. Each drop left the respondent without a form.
//
// This plans the chunks for what the form page needs before it can be used:
// its static import closure and the parts hydration fetches although no import
// reaches them, its layout and its globally registered inputs
// (PUBLIC_FORM_HYDRATION_PARTS in scripts/public-form-chunk-guard.mjs). Not the
// app entry, not the page module itself, and nothing else the form does not
// load. The page counts as loading every one of those parts, so they may share
// files with each other and with the page's own chunks. Each input also loads
// on its own wherever another page renders it, and the rules below keep that
// cheap, which leaves most inputs in a few files of their own: on the measured
// build a form of text fields gets 2 KB br of input code it does not use.
// It starts from Rollup's own split, then repeatedly merges the pair of chunks
// that costs the other pages the least, while
//   - no page or lazy part loads more than `budget` bytes (brotli) of
//     JavaScript it did not load before,
//   - no page or lazy part loads CSS it did not load before (several of these
//     chunks carry unscoped rules), or a module that does something when it
//     loads (a listener, an `if (window...)` block) that it did not run before,
//   - no merge creates a cycle between chunks (an import cycle between chunks
//     can run a module before the one it depends on).
// Merging pairs never takes a chunk apart again, so it can stop at a chunk
// whose groups would each fit in another chunk, and where it stops depends on
// the order of the merges before. When the /templates pages got a layout of
// their own, the form took one more file without a change to the form. A
// second pass starts again from Rollup's groups. It empties a chunk into the
// others wherever every rule above still holds: smallest chunk first, its
// groups largest first, each tried in the two cheapest places. When no chunk
// can be emptied, it moves single groups to where they cost the other pages
// less and tries again. On the measured build that took the form from 39
// chunks to 36.
// The result is assigned with Rollup's `manualChunks` and
// `onlyExplicitManualChunks`, so modules outside the closure are split exactly
// as before. Rollup treats every manual chunk as an entry of its own, loaded
// with nothing before it, so each module of the app entry that a group imports
// would leave the entry chunk for a file of its own (60 of them on the real
// build). The plan therefore also keeps the entry's whole closure in one
// `entry` chunk, which is where Rollup puts it without manual chunks.
//
// The graph has to be the one Rollup chunks by: what each module still uses
// after tree-shaking, with re-exports followed to the module that defines the
// binding. `getModuleInfo().importedIds` lists every import as written, so
// through barrel files (`@sentry/browser`, `reka-ui`) it reaches more than
// twice the modules the entry really loads, and planning on it put about
// 100 KB more on every page. Rollup knows the real graph but does not expose
// it; client/patches/rollup+*.patch adds `getIncludedDependencies` to the
// `manualChunks` API for this.
//
// scripts/public-form-chunk-guard.mjs fails the build if the file count creeps
// back up.
import { brotliCompressSync, constants as zlib } from 'node:zlib'
import { transformSync } from 'esbuild'
import { PUBLIC_FORM_PAGE, isPublicFormHydrationPart } from './public-form-chunk-guard.mjs'

export const PUBLIC_FORM_EXTRA_BYTES = 20 * 1024
export const ENTRY_CHUNK = 'entry'

const STYLE_MODULE = /\.(?:css|scss|sass|less|styl|stylus|pcss|postcss)(?:$|\?)|[?&]type=style(?:&|$)/
const DEFINITIONS = new Set([
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'ExportAllDeclaration',
  'VariableDeclaration',
  'FunctionDeclaration',
  'ClassDeclaration',
])

export const isStyleModule = (id) => STYLE_MODULE.test(id)

// Whether loading a module does more than define what it exports: any
// top-level statement besides imports, exports and declarations. Declarations
// whose value comes from a call (`defineComponent(...)`, `ref(...)`) count as
// definitions, as they do in every component. Without a syntax tree, assume it
// does.
export function runsOnLoad(ast) {
  if (!ast?.body) return true
  return ast.body.some((statement) => !DEFINITIONS.has(statement.type)
    && !(statement.type === 'ExpressionStatement' && statement.directive))
}

function minifyForSize(code) {
  try {
    return transformSync(code, { loader: 'js', minify: true, legalComments: 'none' }).code
  } catch {
    // Keep the unminified size: larger, so still within budget.
    return code
  }
}

const brotliBytes = (text) => brotliCompressSync(text, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9 } }).length

// Brotli size of minified code, the way the CDN serves it. A chunk estimated
// from its modules' code comes out about 10% above the real file (the code is
// from before tree-shaking), which keeps the budget on the safe side; summing
// per module instead overstates by up to 3.6 times, since modules compress
// better together.
export function estimateBrotliBytes(code) {
  return code ? brotliBytes(minifyForSize(code)) : 0
}

export function estimateChunkBrotliBytes(codes) {
  const minified = codes.filter(Boolean).map(minifyForSize)
  return minified.length ? brotliBytes(minified.join('\n')) : 0
}

const bit = (index) => 1n << BigInt(index)

export function planPublicFormChunks({
  ids,
  info,
  sizeOf,
  // Size of a starting group, which can be measured better than as a sum.
  groupSize = (modules) => modules.reduce((total, module) => total + sizeOf(module), 0),
  budget = PUBLIC_FORM_EXTRA_BYTES,
  page = PUBLIC_FORM_PAGE,
  // Modules a page may load only if it needs them.
  isPinned = isStyleModule,
  // Modules the page needs although it does not import them.
  isHydrationPart = () => false,
  // Whether to run the second pass (tests compare against the first alone).
  refine = true,
}) {
  // Rollup lists modules and imports in the order it happened to load them,
  // which changes from build to build, and where the second pass ends up
  // depends on that order. Sorted first, the same graph always gives the same
  // chunks.
  const moduleIds = [...ids].sort()
  const metas = new Map()
  const known = (id) => {
    if (!metas.has(id)) {
      const meta = info(id)
      metas.set(id, meta && !meta.isExternal
        ? {
            ...meta,
            importedIds: [...(meta.importedIds ?? [])].sort(),
            dynamicallyImportedIds: [...(meta.dynamicallyImportedIds ?? [])].sort(),
          }
        : null)
    }
    return metas.get(id)
  }
  const staticDeps = (id) => known(id)?.importedIds ?? []
  const closure = (roots, stopAt) => {
    const seen = new Set()
    const pending = [...roots]
    while (pending.length) {
      const id = pending.pop()
      if (seen.has(id) || stopAt?.has(id) || !known(id)) continue
      seen.add(id)
      pending.push(...staticDeps(id))
    }
    return seen
  }

  const pageId = moduleIds.find((id) => page.test(id))
  const none = { assignment: new Map(), groups: [], pageId, entryModules: 0, hydrationParts: 0, worstAddedBytes: 0 }
  if (!pageId) return none
  const entries = moduleIds.filter((id) => known(id)?.isEntry)
  // One chunk holds the whole entry closure, which is only right for one entry.
  if (entries.length !== 1) return none
  const entryModules = closure(entries)
  if (entryModules.has(pageId)) return none
  const hydrationParts = moduleIds.filter((id) => id !== pageId && isHydrationPart(id) && known(id) && !entryModules.has(id))
  const formModules = closure([...staticDeps(pageId), ...hydrationParts], entryModules)
  formModules.delete(pageId)
  if (!formModules.size) return none

  // Everything that can be loaded on its own: the pages (the router imports
  // them dynamically) and every lazy part. What each one needs from the form's
  // closure is what it loads from it today.
  const loadable = new Set([pageId])
  for (const id of moduleIds) for (const target of known(id)?.dynamicallyImportedIds ?? []) loadable.add(target)
  const consumers = []
  const budgetOf = typeof budget === 'function' ? budget : () => budget
  for (const id of loadable) {
    if (entryModules.has(id) || !known(id)) continue
    const roots = id === pageId ? [id, ...hydrationParts] : [id]
    const needs = [...closure(roots, entryModules)].filter((module) => formModules.has(module))
    if (needs.length) consumers.push({ id, needs, budget: budgetOf(id) })
  }

  // Rollup's own split: one group per set of consumers. A module's static
  // dependencies are needed by at least the same consumers, so these groups
  // import each other without cycles.
  const bySignature = new Map()
  const consumersOf = new Map([...formModules].map((module) => [module, []]))
  consumers.forEach(({ needs }, index) => needs.forEach((module) => consumersOf.get(module).push(index)))
  for (const module of formModules) {
    const key = consumersOf.get(module).join(',')
    if (!bySignature.has(key)) bySignature.set(key, [])
    bySignature.get(key).push(module)
  }
  const groups = [...bySignature.values()].map((modules) => ({
    modules,
    size: groupSize(modules),
    pinned: modules.some(isPinned),
    alive: true,
  }))
  const groupOf = new Map()
  groups.forEach((group, index) => group.modules.forEach((module) => groupOf.set(module, index)))
  const deps = groups.map((group, index) => {
    const out = new Set()
    for (const module of group.modules) {
      for (const dep of staticDeps(module)) {
        const target = groupOf.get(dep)
        if (target !== undefined && target !== index) out.add(target)
      }
    }
    return out
  })

  let below = []
  let above = []
  const relate = () => {
    below = groups.map(() => null)
    const visit = (index) => {
      if (below[index] !== null) return below[index]
      below[index] = 0n
      let bits = 0n
      for (const dep of deps[index]) bits |= bit(dep) | visit(dep)
      below[index] = bits
      return bits
    }
    groups.forEach((group, index) => group.alive && visit(index))
    above = groups.map(() => 0n)
    groups.forEach((group, index) => {
      if (!group.alive) return
      for (let bits = below[index], at = 0; bits; bits >>= 1n, at++) if (bits & 1n) above[at] |= bit(index)
    })
  }
  relate()

  const sizes = new Map()
  const sizeOfBits = (bits) => {
    if (sizes.has(bits)) return sizes.get(bits)
    let total = 0
    for (let rest = bits, at = 0; rest; rest >>= 1n, at++) if (rest & 1n) total += groups[at].size
    sizes.set(bits, total)
    return total
  }

  // Consumers that load the same groups behave the same under every merge.
  const classes = new Map()
  for (const { needs, budget: limit } of consumers) {
    let loaded = 0n
    for (const module of needs) loaded |= bit(groupOf.get(module))
    const key = `${loaded.toString(36)}/${limit}`
    if (!classes.has(key)) classes.set(key, { loaded, limit, base: sizeOfBits(loaded), added: 0, count: 0 })
    classes.get(key).count++
  }
  const loadSets = [...classes.values()]
  let pinned = 0n
  groups.forEach((group, index) => { if (group.pinned) pinned |= bit(index) })

  // The starting groups, for the second pass.
  const start = {
    sizes: groups.map((group) => group.size),
    pinned: groups.map((group) => group.pinned),
    modules: groups.map((group) => [...group.modules]),
    deps: deps.map((targets) => [...targets]),
    classes: loadSets.map(({ loaded, limit, count, base }) => ({ groups: indicesOf(loaded), limit, count, base })),
  }
  const members = groups.map((_, index) => [index])

  for (;;) {
    const alive = groups.flatMap((group, index) => (group.alive ? [index] : []))
    let best = null
    for (let x = 0; x < alive.length; x++) {
      for (let y = x + 1; y < alive.length; y++) {
        const a = alive[x]
        const b = alive[y]
        if ((below[a] & above[b]) || (below[b] & above[a])) continue
        const withA = bit(a) | below[a]
        const withB = bit(b) | below[b]
        let cost = 0
        let allowed = true
        for (const set of loadSets) {
          const hasA = (set.loaded & bit(a)) !== 0n
          if (hasA === ((set.loaded & bit(b)) !== 0n)) continue
          const added = (hasA ? withB : withA) & ~set.loaded
          if (added & pinned) { allowed = false; break }
          const bytes = sizeOfBits(added)
          if (set.added + bytes > set.limit) { allowed = false; break }
          cost += bytes * set.count
        }
        if (!allowed) continue
        const combined = groups[a].size + groups[b].size
        if (!best || cost < best.cost || (cost === best.cost && combined < best.combined)) best = { a, b, cost, combined }
      }
    }
    if (!best) break

    const { a, b } = best
    const reach = bit(a) | below[a] | bit(b) | below[b]
    for (const set of loadSets) {
      if (!(set.loaded & (bit(a) | bit(b)))) continue
      set.loaded = ((set.loaded | reach) & ~bit(b)) | bit(a)
    }
    members[a].push(...members[b])
    groups[a].modules.push(...groups[b].modules)
    groups[a].size += groups[b].size
    groups[a].pinned ||= groups[b].pinned
    groups[b].alive = false
    for (const dep of deps[b]) deps[a].add(dep)
    deps[a].delete(a)
    deps[a].delete(b)
    deps[b].clear()
    deps.forEach((targets, index) => {
      if (index !== a && targets.delete(b)) targets.add(a)
    })
    pinned = (pinned & ~bit(b)) | (groups[a].pinned ? bit(a) : 0n)
    sizes.clear()
    for (const set of loadSets) set.added = sizeOfBits(set.loaded) - set.base
    relate()
  }

  const merged = groups.flatMap((group, index) => (group.alive ? [members[index]] : []))
  const refined = refine ? refinePlan({ ...start, chunks: merged }) : null
  const kept = (refined?.chunks ?? merged).map((parts) => ({
    modules: parts.flatMap((part) => start.modules[part]),
    size: parts.reduce((total, part) => total + start.sizes[part], 0),
    pinned: parts.some((part) => start.pinned[part]),
  }))
  const assignment = new Map([...entryModules].map((module) => [module, ENTRY_CHUNK]))
  kept.forEach((group, index) => group.modules.forEach((module) => assignment.set(module, `public-form-${index}`)))
  return {
    assignment,
    groups: kept,
    pageId,
    entryModules: entryModules.size,
    hydrationParts: hydrationParts.length,
    worstAddedBytes: refined?.worst ?? Math.max(0, ...loadSets.map((set) => set.added)),
  }
}

const indicesOf = (bits) => {
  const indices = []
  for (let rest = bits, at = 0; rest; rest >>= 1n, at++) if (rest & 1n) indices.push(at)
  return indices
}

// How many places the second pass tries for each group it moves, and how many
// moves it tries before it gives up on emptying a chunk.
const REFINE_BRANCHES = 2
const REFINE_STEPS = 5000

// The second pass (see the header). A plan is a list of chunks, each a list of
// starting groups, so a chunk can be taken apart again. Returns null if the
// merged plan already breaks a rule, which would be a bug in the first pass.
function refinePlan({ sizes, pinned, deps, classes, chunks }) {
  const count = sizes.length
  const pinnedGroups = sizes.flatMap((_, group) => (pinned[group] ? [group] : []))
  const loadsGroup = classes.map((set) => {
    const marks = new Uint8Array(count)
    for (const group of set.groups) marks[group] = 1
    return marks
  })

  // What a plan costs the other pages, or null if it breaks a rule. Each set of
  // consumers loads the chunks holding the groups it needs and everything
  // those chunks import.
  const measure = (plan) => {
    const chunkOf = new Int32Array(count).fill(-1)
    const chunkSizes = plan.map((parts, chunk) => parts.reduce((total, part) => {
      chunkOf[part] = chunk
      return total + sizes[part]
    }, 0))
    const imports = plan.map((parts, chunk) => {
      const targets = new Set()
      for (const part of parts) for (const dep of deps[part]) if (chunkOf[dep] !== chunk) targets.add(chunkOf[dep])
      return targets
    })
    const state = new Uint8Array(plan.length)
    const below = new Array(plan.length)
    const visit = (chunk) => {
      if (state[chunk] === 2) return below[chunk]
      // Met again before its imports are done: a cycle.
      if (state[chunk] === 1) return null
      state[chunk] = 1
      const reach = new Set()
      for (const target of imports[chunk]) {
        const further = visit(target)
        if (!further) return null
        reach.add(target)
        for (const next of further) reach.add(next)
      }
      state[chunk] = 2
      below[chunk] = reach
      return reach
    }
    for (let chunk = 0; chunk < plan.length; chunk++) if (!visit(chunk)) return null

    const pinnedIn = plan.map(() => [])
    for (const group of pinnedGroups) pinnedIn[chunkOf[group]].push(group)
    const seenBy = new Int32Array(plan.length).fill(-1)
    let cost = 0
    let worst = 0
    for (let index = 0; index < classes.length; index++) {
      const { groups: needs, limit, count: consumers, base } = classes[index]
      const loaded = []
      for (const group of needs) {
        const chunk = chunkOf[group]
        if (seenBy[chunk] !== index) {
          seenBy[chunk] = index
          loaded.push(chunk)
        }
      }
      for (const chunk of loaded.slice()) {
        for (const next of below[chunk]) {
          if (seenBy[next] !== index) {
            seenBy[next] = index
            loaded.push(next)
          }
        }
      }
      let added = -base
      for (const chunk of loaded) {
        if (pinnedIn[chunk].some((group) => !loadsGroup[index][group])) return null
        added += chunkSizes[chunk]
      }
      if (added > limit) return null
      cost += added * consumers
      worst = Math.max(worst, added)
    }
    return { cost, worst }
  }

  const move = (plan, group, from, to) => plan.map((parts, chunk) => {
    if (chunk === from) return parts.filter((part) => part !== group)
    return chunk === to ? [...parts, group] : parts
  })

  // Empties one chunk into the others: its groups go largest first, each to
  // one of the cheapest places that keeps every rule, backtracking when a
  // later group has nowhere to go.
  const empty = (plan, victim) => {
    const pending = [...plan[victim]].sort((a, b) => sizes[b] - sizes[a])
    let steps = 0
    const place = (current, at) => {
      if (at === pending.length) return current
      if (++steps > REFINE_STEPS) return null
      const options = []
      for (let target = 0; target < current.length; target++) {
        if (target === victim) continue
        const next = move(current, pending[at], victim, target)
        const result = measure(next)
        if (result) options.push({ next, cost: result.cost })
      }
      options.sort((a, b) => a.cost - b.cost)
      for (const { next } of options.slice(0, REFINE_BRANCHES)) {
        const done = place(next, at + 1)
        if (done) return done
      }
      return null
    }
    const done = place(plan, 0)
    return done && done.filter((parts) => parts.length)
  }

  // Moves single groups to where they cost the other pages less, which can
  // make room to empty another chunk.
  const relocate = (plan) => {
    let cost = measure(plan).cost
    let changed = false
    for (let improved = true; improved;) {
      improved = false
      for (let group = 0; group < count; group++) {
        const from = plan.findIndex((parts) => parts.includes(group))
        if (from < 0 || plan[from].length === 1) continue
        for (let to = 0; to < plan.length; to++) {
          if (to === from) continue
          const next = move(plan, group, from, to)
          const result = measure(next)
          if (result && result.cost < cost) {
            plan = next
            cost = result.cost
            improved = changed = true
            break
          }
        }
      }
    }
    return changed ? plan : null
  }

  if (!measure(chunks)) return null
  let plan = chunks
  const sizeOfChunk = (parts) => parts.reduce((total, part) => total + sizes[part], 0)
  for (;;) {
    const order = plan.map((_, chunk) => chunk).sort((a, b) => sizeOfChunk(plan[a]) - sizeOfChunk(plan[b]))
    let next = null
    for (const victim of order) if ((next = empty(plan, victim))) break
    next ??= relocate(plan)
    if (!next) break
    plan = next
  }
  return { chunks: plan, worst: measure(plan).worst }
}

// Rollup `output.manualChunks`. Use it with `output.onlyExplicitManualChunks`,
// so a module assigned here does not pull its unassigned dependencies along.
export function publicFormManualChunks({ budget = PUBLIC_FORM_EXTRA_BYTES, log = console.info } = {}) {
  let assignment
  return function manualChunks(id, { getModuleIds, getModuleInfo, getIncludedDependencies }) {
    if (!assignment) {
      if (typeof getIncludedDependencies !== 'function') {
        throw new TypeError(
          '[public-form-chunks] Rollup has no getIncludedDependencies: client/patches/rollup+*.patch did not apply '
          + 'to the installed Rollup. Planning on the untreeshaken graph would add the form\'s code to every page; '
          + 'port the patch to this Rollup version.',
        )
      }
      const graph = new Map()
      const info = (module) => {
        if (!graph.has(module)) {
          const dependencies = getIncludedDependencies(module)
          graph.set(module, dependencies && {
            isEntry: getModuleInfo(module)?.isEntry ?? false,
            importedIds: dependencies.imports,
            dynamicallyImportedIds: dependencies.dynamicImports,
          })
        }
        return graph.get(module)
      }
      const plan = planPublicFormChunks({
        ids: getModuleIds(),
        info,
        sizeOf: (module) => estimateBrotliBytes(getModuleInfo(module)?.code),
        groupSize: (modules) => estimateChunkBrotliBytes(modules.map((module) => getModuleInfo(module)?.code)),
        isPinned: (module) => isStyleModule(module) || runsOnLoad(getModuleInfo(module)?.ast),
        isHydrationPart: (module) => isPublicFormHydrationPart(module),
        budget,
      })
      assignment = plan.assignment
      log(
        `[public-form-chunks] ${plan.assignment.size - plan.entryModules} modules of the public form `
        + `(${plan.hydrationParts} of its parts loaded by name) in ${plan.groups.length} chunks; `
        + `no other page loads more than ${(plan.worstAddedBytes / 1024).toFixed(1)} KB (br, estimated) extra`,
      )
    }
    return assignment.get(id)
  }
}
