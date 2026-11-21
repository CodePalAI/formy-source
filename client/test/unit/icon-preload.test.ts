import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ICON_PRELOAD_COLLECTIONS, ICON_PRELOAD_WAIT_MS, startIconPreload } from '../../server/utils/iconPreload.js'

const root = resolve(import.meta.dirname, '../..')
const iconSet = (prefix: string) => ({ prefix, icons: { dot: { body: '<circle cx="1" cy="1" r="1"/>' } } })
const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })
const prefixes = (sets: Array<{ prefix: string }>) => sets.map(set => set.prefix)
// A collection whose import is still running; `finish(set)` completes it.
const importing = () => {
  let finish: (set: unknown) => void = () => {}
  const loading = new Promise((resolveSet) => { finish = resolveSet })
  return { loading, finish }
}
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.doUnmock('#nuxt-icon-server-bundle')
  vi.doUnmock('@iconify/vue')
  vi.resetModules()
  for (const name of ['defineNitroPlugin', 'defineNuxtPlugin', 'useRequestEvent']) delete (globalThis as any)[name]
})

describe('startIconPreload', () => {
  it('loads every listed collection and is ready before the wait ends', async () => {
    vi.useFakeTimers()
    const log = logger()
    const times = [1000, 1040]
    const preload = startIconPreload(
      { a: () => iconSet('a'), b: async () => iconSet('b') },
      { names: ['a', 'b'], logger: log, now: () => times.shift() as number },
    )

    await expect(preload.ready).resolves.toBe(true)
    expect(prefixes(preload.sets)).toEqual(['a', 'b'])
    expect(log.info).toHaveBeenCalledWith('[icon-preload] a, b ready in 40 ms')
    expect(log.warn).not.toHaveBeenCalled()
    expect(log.error).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves out a collection that is missing or fails to load, and never rejects', async () => {
    const log = logger()
    const preload = startIconPreload(
      { a: () => { throw new Error('unreadable') }, c: () => iconSet('c'), d: async () => null },
      { names: ['a', 'b', 'c', 'd'], logger: log },
    )

    await expect(preload.ready).resolves.toBe(true)
    expect(prefixes(preload.sets)).toEqual(['c'])
    expect(log.error.mock.calls.map(call => call[0])).toEqual([
      '[icon-preload] a did not load; its icons load on demand',
      '[icon-preload] b did not load; its icons load on demand',
      '[icon-preload] d did not load; its icons load on demand',
    ])
    expect(log.info.mock.calls[0][0]).toMatch(/^\[icon-preload\] c ready in \d+ ms$/)
  })

  it('stops waiting after waitMs, names what is still loading, and keeps what loads later', async () => {
    vi.useFakeTimers()
    const log = logger()
    const slow = importing()
    const preload = startIconPreload(
      { a: () => iconSet('a'), b: () => slow.loading },
      { names: ['a', 'b'], waitMs: 2000, logger: log },
    )
    let done: boolean | undefined
    preload.ready.then((value) => { done = value })

    await vi.advanceTimersByTimeAsync(1999)
    expect(done).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(false)
    expect(log.warn).toHaveBeenCalledWith('[icon-preload] b still loading after 2000 ms; requests go on without them until they load')
    expect(prefixes(preload.sets)).toEqual(['a'])
    expect(log.info).not.toHaveBeenCalled()

    slow.finish(iconSet('b'))
    await settle()
    expect(prefixes(preload.sets)).toEqual(['a', 'b'])
    expect(log.info.mock.calls[0][0]).toMatch(/^\[icon-preload\] a, b ready in \d+ ms$/)
  })

  it('waits two seconds at most', () => {
    expect(ICON_PRELOAD_WAIT_MS).toBeGreaterThan(0)
    expect(ICON_PRELOAD_WAIT_MS).toBeLessThanOrEqual(2000)
  })
})

describe('server/plugins/icon-preload.js', () => {
  const startPlugin = async (slow: Promise<unknown>) => {
    const collections = Object.fromEntries(
      ICON_PRELOAD_COLLECTIONS.map(name => [name, () => (name === 'lucide' ? slow : iconSet(name))]),
    )
    vi.doMock('#nuxt-icon-server-bundle', () => ({ collections }))
    const hooks: Record<string, (event: any) => Promise<void>> = {}
    ;(globalThis as any).defineNitroPlugin = (setup: (app: any) => void) =>
      setup({ hooks: { hook: (name: string, handler: (event: any) => Promise<void>) => { hooks[name] = handler } } })
    await import('../../server/plugins/icon-preload.js')
    return hooks
  }

  it('holds a request while the collections load, then hands them on', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const slow = importing()
    const hooks = await startPlugin(slow.loading)

    const event = { context: {} as Record<string, any> }
    let passed = false
    const request = hooks.request(event).then(() => { passed = true })
    await vi.advanceTimersByTimeAsync(ICON_PRELOAD_WAIT_MS - 1)
    expect(passed).toBe(false)

    slow.finish(iconSet('lucide'))
    await request
    expect(prefixes(event.context.formyIconSets).sort()).toEqual([...ICON_PRELOAD_COLLECTIONS].sort())
  })

  it('lets requests go on after ICON_PRELOAD_WAIT_MS, and hands a collection that loads later to the next request', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const slow = importing()
    const hooks = await startPlugin(slow.loading)

    const first = { context: {} as Record<string, any> }
    const request = hooks.request(first)
    await vi.advanceTimersByTimeAsync(ICON_PRELOAD_WAIT_MS)
    await request
    expect(prefixes(first.context.formyIconSets)).not.toContain('lucide')
    expect(first.context.formyIconSets).toHaveLength(ICON_PRELOAD_COLLECTIONS.length - 1)
    expect(warn).toHaveBeenCalledWith(`[icon-preload] lucide still loading after ${ICON_PRELOAD_WAIT_MS} ms; requests go on without them until they load`)

    slow.finish(iconSet('lucide'))
    await settle()
    const next = { context: {} as Record<string, any> }
    await hooks.request(next)
    expect(prefixes(next.context.formyIconSets).sort()).toEqual([...ICON_PRELOAD_COLLECTIONS].sort())
  })
})

describe('plugins/icon-preload.server.js', () => {
  it('writes to the one copy of @iconify/vue that Nuxt Icon reads from', () => {
    expect(existsSync(resolve(root, 'node_modules/@iconify/vue/package.json'))).toBe(true)
    expect(existsSync(resolve(root, 'node_modules/@nuxt/icon/node_modules/@iconify/vue'))).toBe(false)
  })

  it('adds each loaded set to Iconify once per server process, and a set that loads later on the next request', async () => {
    const addCollection = vi.fn()
    vi.doMock('@iconify/vue', () => ({ addCollection }))
    let event: any = null
    ;(globalThis as any).defineNuxtPlugin = (plugin: unknown) => plugin
    ;(globalThis as any).useRequestEvent = () => event

    const plugin = (await import('../../plugins/icon-preload.server.js')).default as any
    expect(plugin.enforce).toBe('pre')

    plugin.setup()
    event = { context: {} }
    plugin.setup()
    expect(addCollection).not.toHaveBeenCalled()

    const sets = [iconSet('lucide'), iconSet('heroicons')]
    event = { context: { formyIconSets: sets } }
    plugin.setup()
    plugin.setup()
    expect(addCollection.mock.calls).toEqual([[sets[0]], [sets[1]]])

    sets.push(iconSet('cib'))
    plugin.setup()
    expect(addCollection.mock.calls).toEqual([[sets[0]], [sets[1]], [sets[2]]])
  })
})

// Nuxt Icon puts every icon its client-bundle scan finds (icon.clientBundle.scan in nuxt.config.ts), and every icon in
// icon.clientBundle.icons, into the browser bundle, and the server render reads that bundle too. Any other icon a
// server-rendered page shows comes from the /_nuxt_icon endpoint under the 1.5 s timeout, unless its collection is
// preloaded.
describe('the preload list', () => {
  const config = readFileSync(resolve(root, 'nuxt.config.ts'), 'utf8')
  const clientBundle = config.match(/clientBundle:\s*\{[\s\S]*?\n {8}\},/)?.[0] ?? ''
  const globExclude = clientBundle.match(/globExclude:\s*\[([\s\S]*?)\]/)?.[1] ?? ''
  const excluded = [...globExclude.matchAll(/'([^']+)\/\*\*'/g)].map(match => match[1])
  const marketingTrees = excluded.filter(dir => /^(pages|components)\//.test(dir))
  const listed = [...(clientBundle.match(/\n\s*icons:\s*\[([\s\S]*?)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)]
    .map(match => match[1].replace(/^i[-:]/, ''))
  const notAppCode = new Set(['node_modules', '.nuxt', '.output', 'dist', 'test', 'scripts', 'server', 'public', 'coverage'])

  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  const installed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter(name => name.startsWith('@iconify-json/'))
    .map(name => name.slice('@iconify-json/'.length))
  const prefixes = [...installed].sort((a, b) => b.length - a.length).join('|')
  const iconName = new RegExp(`(?<![a-z0-9-])(?:i-(${prefixes})[-:]([a-z0-9$][a-z0-9-]*)|(${prefixes}):([a-z0-9$][a-z0-9-]*))`, 'g')

  const within = (file: string, dirs: string[]) => dirs.some(dir => file === dir || file.startsWith(`${dir}/`))
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (dir === root && entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) files.push(relative(root, path))
    }
  }
  walk(root)

  const iconsIn = (file: string) => [...readFileSync(resolve(root, file), 'utf8').matchAll(iconName)]
    .map(match => `${match[1] || match[3]}:${match[2] || match[4]}`)
  const bundled = new Set([
    ...files.filter(file => /\.(vue|json)$/.test(file) && !within(file, excluded)).flatMap(iconsIn),
    ...listed,
  ])
  const serverOnly = files.filter(file =>
    (/\.(vue|json)$/.test(file) && within(file, marketingTrees))
    || (/\.(js|ts|mjs)$/.test(file) && !file.endsWith('.d.ts') && !notAppCode.has(file.split('/')[0])))
  const unbundled = serverOnly.flatMap(file => iconsIn(file)
    .filter(icon => !bundled.has(icon))
    .map(icon => ({ icon, file, collection: icon.split(':')[0] })))

  it('reads the client bundle scan and icons list from nuxt.config.ts', () => {
    expect(marketingTrees).toEqual(expect.arrayContaining(['pages/templates', 'pages/tools', 'components/landing']))
    expect(listed).toEqual(expect.arrayContaining(['cib:zapier', 'tabler:brand-google']))
    expect(bundled.size).toBeGreaterThan(100)
    expect(serverOnly.length).toBeGreaterThan(100)
  })

  it('lists in icon.clientBundle.icons only icons that exist', () => {
    const missing = listed.filter((icon) => {
      const [prefix, name] = icon.split(':')
      const file = resolve(root, `node_modules/@iconify-json/${prefix}/icons.json`)
      if (!existsSync(file)) return true
      const set = JSON.parse(readFileSync(file, 'utf8'))
      return !set.icons?.[name] && !set.aliases?.[name]
    })
    expect(missing).toEqual([])
  })

  it('preloads the collection of every icon a server-rendered page takes from outside the client bundle', () => {
    const missing = unbundled
      .filter(({ collection }) => !ICON_PRELOAD_COLLECTIONS.includes(collection))
      .map(({ icon, file }) => `${icon} (${file})`)
    expect(missing, 'Add these collections to ICON_PRELOAD_COLLECTIONS in server/utils/iconPreload.js, or, for a few icons from a big collection, add the icons to icon.clientBundle.icons in nuxt.config.ts').toEqual([])
  })

  it('preloads only collections such an icon uses, and only installed ones', () => {
    const used = new Set(unbundled.map(({ collection }) => collection))
    expect([...ICON_PRELOAD_COLLECTIONS].filter(collection => !used.has(collection))).toEqual([])
    expect([...ICON_PRELOAD_COLLECTIONS].filter(collection => !installed.includes(collection))).toEqual([])
  })
})
